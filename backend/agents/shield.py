"""Shield Agent — checkout scrape, site-level scam intel, dark-pattern RAG + Grok.

Critical principle: Shield NEVER blocks checkout flow.
If anything fails, it degrades gracefully to shield_clean.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Protocol

from firecrawl.v1.client import V1ScrollAction
from services.firecrawl_pool import FirecrawlPool
from services.grok_pool import GrokPool
from services.dark_patterns_rag import retrieve_patterns, format_patterns_context
from services.shield_site_store import (
    normalize_ecommerce_domain,
    get_site_verdict,
    upsert_site_verdict,
    load_scam_keywords,
    add_scam_keywords,
)
logger = logging.getLogger("shield")


class _ShieldSettings(Protocol):
    SHIELD_SCAM_MARKDOWN_MAX: int
    SHIELD_SCAM_HTML_MAX_CHARS: int
    SHIELD_SCAM_RAW_HTML_MAX_CHARS: int
    SHIELD_SCAM_KEYWORD_PROMPT_LIMIT: int
    SHIELD_MAX_PAGE_CHARS: int
    SHIELD_RAG_TOP_K: int
    GROK_MODEL_FAST: str
    GROK_MODEL_REASONING: str


@dataclass
class PageSnapshot:
    markdown: str
    html: str
    raw_html: str


# ── Step 3: Firecrawl scrapes checkout page ──────────────────────────


async def scrape_checkout_page(url: str, pool: FirecrawlPool) -> PageSnapshot | None:
    """Scrape markdown + HTML + raw HTML for dark-pattern text + scam / JS analysis."""
    try:
        result = await pool.scrape_url_async(
            url,
            formats=["markdown", "html", "rawHtml"],
            wait_for=2000,
            actions=[V1ScrollAction(type="scroll", direction="down")],
            operation="shield.checkout",
        )
        return PageSnapshot(
            markdown=result.markdown or "",
            html=result.html or "",
            raw_html=(result.rawHtml or ""),
        )
    except Exception as exc:
        logger.warning("Firecrawl checkout scrape failed: %s", exc)
        return None


def build_intel_blob(snapshot: PageSnapshot, settings: _ShieldSettings) -> str:
    """Combined document for Grok site-level scam analysis."""
    parts: list[str] = []
    md = snapshot.markdown
    if md:
        n = settings.SHIELD_SCAM_MARKDOWN_MAX
        parts.append(f"=== MARKDOWN (product/checkout text) ===\n{md[:n]}")
    if snapshot.html:
        n = settings.SHIELD_SCAM_HTML_MAX_CHARS
        parts.append(f"=== HTML ===\n{snapshot.html[:n]}")
    if snapshot.raw_html and snapshot.raw_html != snapshot.html:
        n = settings.SHIELD_SCAM_RAW_HTML_MAX_CHARS
        parts.append(f"=== RAW HTML (includes structure / scripts context) ===\n{snapshot.raw_html[:n]}")
    return "\n\n".join(parts) if parts else ""


# ── Grok JSON helpers ───────────────────────────────────────────────


def _parse_grok_json_array_or_obj(content: str) -> Any:
    content = content.strip()
    content = content.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    return json.loads(content)


async def _grok_json(
    prompt: str,
    pool: GrokPool,
    model: str,
    *,
    operation: str = "shield.grok",
    max_attempts: int = 2,
) -> Any | None:
    for attempt in range(max_attempts):
        try:
            response = await pool.chat_completion(
                operation=f"{operation}.a{attempt + 1}",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.1,
            )
            text = response.choices[0].message.content.strip()
            return _parse_grok_json_array_or_obj(text)
        except (json.JSONDecodeError, Exception) as exc:
            logger.warning("Grok JSON parse attempt %d: %s", attempt + 1, exc)
    return None


# ── Site-level scam intelligence (first visit vs return) ───────────


def _build_first_visit_scam_prompt(intel_blob: str, domain: str) -> str:
    return f"""You are an e-commerce fraud analyst. This is a FIRST-TIME review of store domain "{domain}".

Analyze the page content below (markdown plus HTML / raw HTML excerpts from the live page, including any script-heavy or obfuscated structure you can infer from the HTML).

Look for scam or high-risk shop indicators, for example: impersonation of known brands, impossible pricing, missing or fake contact details, checkout-only templates, suspicious payment flows, cryptocurrency-only pressure, excessive urgency, copied legal text, mismatched domains in forms, or patterns typical of fraudulent shops.

Return ONLY valid JSON (no markdown fences):
{{
  "is_scam": true or false,
  "confidence": <number from 0 to 1>,
  "summary": "<one short paragraph>",
  "scam_keywords": ["<specific phrases or UI strings future scans should watch for>", "..."]
}}

Rules for scam_keywords:
- Short, concrete phrases (2-8 words) seen or strongly implied by THIS page.
- Include payment, policy, or urgency wording that signals risk.
- Lowercase is fine. Deduplicate. Max 25 items.

=== PAGE CONTENT ===
{intel_blob}
"""


def _build_return_visit_scam_prompt(
    intel_blob: str,
    domain: str,
    prior: dict,
    global_keywords: list[str],
    limit: int,
) -> str:
    kw_block = "\n".join(f"- {k}" for k in global_keywords[:limit])
    if not kw_block:
        kw_block = "(none yet — rely on the page and your prior verdict.)"
    prev_scam = prior.get("is_scam")
    prev_sum = prior.get("summary") or ""
    return f"""You are an e-commerce fraud analyst. Store "{domain}" was scanned before.

PRIOR VERDICT: is_scam={prev_scam}
PRIOR SUMMARY: {prev_sum}

GLOBAL SCAM KEYWORD WATCHLIST (from earlier Shield scans across sites — use as signals, not automatic proof):
{kw_block}

Re-analyze the NEW page content below. Update is_scam if evidence warrants. Return ONLY valid JSON (no markdown fences):
{{
  "is_scam": true or false,
  "confidence": <number from 0 to 1>,
  "summary": "<one short paragraph>",
  "scam_keywords": ["<only NEW phrases not already covered by the watchlist, max 15>", "..."]
}}

=== PAGE CONTENT ===
{intel_blob}
"""


async def run_site_scam_intel(
    *,
    domain: str,
    intel_blob: str,
    db,
    grok_pool: GrokPool,
    model_reasoning: str,
    settings: _ShieldSettings,
) -> dict[str, Any]:
    """Load/store verdicts + global keywords. Returns site_metadata for WebSocket."""
    prior = await get_site_verdict(db, domain)
    first_visit = prior is None
    global_kw = await load_scam_keywords(db)

    if first_visit:
        prompt = _build_first_visit_scam_prompt(intel_blob, domain)
    else:
        skw = sorted(set(global_kw))
        skw = skw[: settings.SHIELD_SCAM_KEYWORD_PROMPT_LIMIT]
        prompt = _build_return_visit_scam_prompt(
            intel_blob, domain, prior, skw, settings.SHIELD_SCAM_KEYWORD_PROMPT_LIMIT
        )

    parsed = await _grok_json(
        prompt, grok_pool, model_reasoning, operation="shield.site_scam"
    )
    if not isinstance(parsed, dict):
        logger.warning("Site scam intel: invalid Grok response for %s", domain)
        fallback_meta = {
            "domain": domain,
            "is_scam": bool(prior["is_scam"]) if prior else False,
            "confidence": None,
            "summary": (prior or {}).get("summary") if prior else "",
            "first_visit": first_visit,
            "intel_failed": True,
        }
        return fallback_meta

    is_scam = bool(parsed.get("is_scam", False))
    confidence = parsed.get("confidence")
    try:
        confidence = float(confidence) if confidence is not None else None
    except (TypeError, ValueError):
        confidence = None
    summary = str(parsed.get("summary") or "").strip()
    raw_keywords = parsed.get("scam_keywords") or []
    if isinstance(raw_keywords, str):
        raw_keywords = [raw_keywords]
    elif not isinstance(raw_keywords, list):
        raw_keywords = []

    await upsert_site_verdict(db, domain, is_scam, summary)
    await add_scam_keywords(db, [str(x) for x in raw_keywords], domain)
    await db.commit()

    return {
        "domain": domain,
        "is_scam": is_scam,
        "confidence": confidence,
        "summary": summary,
        "first_visit": first_visit,
        "intel_failed": False,
        "new_keyword_count": len(raw_keywords),
    }


# ── Dark pattern prompt (existing) ───────────────────────────────────


def build_shield_prompt(
    page_markdown: str,
    patterns: list[dict],
    site_metadata: dict | None,
    max_chars: int,
) -> str:
    patterns_text = format_patterns_context(patterns)
    site_block = ""
    if site_metadata and not site_metadata.get("intel_failed"):
        site_block = (
            f"\n=== STORE RISK CONTEXT ===\n"
            f"Domain: {site_metadata.get('domain')}\n"
            f"Shield site model flagged is_scam={site_metadata.get('is_scam')} "
            f"(confidence={site_metadata.get('confidence')}).\n"
            f"Summary: {site_metadata.get('summary')}\n"
        )
    return f"""You are a dark pattern detector for checkout pages. Analyze this checkout page
and check for each pattern listed below. Only flag a pattern if there is EXPLICIT evidence
in the page text.{site_block}
For each finding return structured JSON.

Return ONLY valid JSON array (empty array if nothing found):
[
  {{
    "pattern_name": "<name_from_pattern>",
    "severity": "<critical/high/medium/low>",
    "evidence": "<exact quoted text from the page that matches>",
    "explanation": "<why it matches the KB definition>",
    "cost": <dollar_amount_or_0>,
    "removable": <true/false>,
    "action": "<uncheck/flag/warn>"
  }}
]

=== PATTERNS TO CHECK ===
{patterns_text}

=== CHECKOUT PAGE CONTENT ===
{page_markdown[:max_chars]}"""


async def detect_patterns(prompt: str, pool: GrokPool, model: str) -> list[dict]:
    """Call Grok non-reasoning to classify dark patterns."""
    parsed = await _grok_json(
        prompt, pool, model, operation="shield.dark_patterns"
    )
    if isinstance(parsed, list):
        return parsed
    if isinstance(parsed, dict) and "patterns" in parsed:
        p = parsed["patterns"]
        return p if isinstance(p, list) else []
    return []


# ── Shield events ───────────────────────────────────────────────────


def build_shield_event(
    checkout_url: str,
    patterns_found: list[dict],
    site_metadata: dict | None = None,
) -> dict:
    now = datetime.now(timezone.utc).isoformat()

    if patterns_found:
        total_saved = sum(
            p.get("cost", 0) for p in patterns_found if p.get("removable", False)
        )
        return {
            "type": "shield_results",
            "checkout_url": checkout_url,
            "patterns": patterns_found,
            "total_saved": round(total_saved, 2),
            "timestamp": now,
            "site_metadata": site_metadata,
        }

    return {
        "type": "shield_clean",
        "checkout_url": checkout_url,
        "timestamp": now,
        "site_metadata": site_metadata,
    }


# ── Main orchestrator ───────────────────────────────────────────────


async def run_shield(
    checkout_url: str,
    firecrawl_pool: FirecrawlPool,
    grok_pool: GrokPool,
    kb: list[dict],
    db,
    ws_manager,
    settings: _ShieldSettings,
):
    """Scrape → site scam intel → RAG dark patterns → Grok → broadcast → persist."""

    t_run = time.perf_counter()
    now = datetime.now(timezone.utc).isoformat()
    domain = normalize_ecommerce_domain(checkout_url)
    logger.info("=" * 60)
    logger.info("SHIELD START | domain: %s | url: %s", domain, checkout_url[:100])
    logger.info("-" * 60)

    t0 = time.perf_counter()
    snapshot = await scrape_checkout_page(checkout_url, firecrawl_pool)
    logger.info(
        "Scrape done | md: %d chars | html: %d chars | %dms",
        len(snapshot.markdown) if snapshot else 0,
        len(snapshot.html) if snapshot else 0,
        int((time.perf_counter() - t0) * 1000),
    )
    if not snapshot or not (snapshot.markdown or snapshot.html or snapshot.raw_html):
        event = {
            "type": "shield_clean",
            "checkout_url": checkout_url,
            "note": "scan_failed",
            "timestamp": now,
            "site_metadata": {"domain": domain, "is_scam": None, "summary": "", "first_visit": True},
        }
        await ws_manager.broadcast(event)
        await _persist(db, checkout_url, 0, 0.0, [])
        return event

    page_markdown = snapshot.markdown
    intel_blob = build_intel_blob(snapshot, settings)

    site_metadata: dict | None = None
    if intel_blob.strip():
        try:
            t0 = time.perf_counter()
            site_metadata = await run_site_scam_intel(
                domain=domain,
                intel_blob=intel_blob,
                db=db,
                grok_pool=grok_pool,
                model_reasoning=settings.GROK_MODEL_REASONING,
                settings=settings,
            )
            is_scam = site_metadata.get("is_scam")
            conf = site_metadata.get("confidence")
            logger.info(
                "Scam intel | domain: %s | is_scam: %s | confidence: %s | %dms",
                domain, is_scam, conf, int((time.perf_counter() - t0) * 1000),
            )
        except Exception as exc:
            logger.exception("Site scam intel failed: %s", exc)
            site_metadata = {
                "domain": domain,
                "is_scam": None,
                "summary": "",
                "first_visit": True,
                "intel_failed": True,
                "error": str(exc),
            }
    else:
        site_metadata = {
            "domain": domain,
            "is_scam": None,
            "summary": "",
            "first_visit": False,
            "intel_failed": True,
        }

    matched_patterns = retrieve_patterns(
        page_markdown,
        kb,
        top_k=settings.SHIELD_RAG_TOP_K,
    )
    risk_flag = bool(site_metadata and site_metadata.get("is_scam") is True)
    if not matched_patterns and risk_flag and kb:
        matched_patterns = kb[: min(6, len(kb))]

    if not matched_patterns:
        event = {
            "type": "shield_clean",
            "checkout_url": checkout_url,
            "timestamp": now,
            "site_metadata": site_metadata,
        }
        await ws_manager.broadcast(event)
        await _persist(db, checkout_url, 0, 0.0, [])
        logger.info(
            "SHIELD CLEAN | domain: %s | no dark patterns | %dms",
            domain, int((time.perf_counter() - t_run) * 1000),
        )
        logger.info("=" * 60)
        return event

    prompt = build_shield_prompt(
        page_markdown,
        matched_patterns,
        site_metadata,
        settings.SHIELD_MAX_PAGE_CHARS,
    )
    t0 = time.perf_counter()
    patterns_found = await detect_patterns(
        prompt, grok_pool, settings.GROK_MODEL_FAST
    )
    logger.info(
        "Dark patterns | findings: %d | %dms",
        len(patterns_found), int((time.perf_counter() - t0) * 1000),
    )

    event = build_shield_event(checkout_url, patterns_found, site_metadata)
    await ws_manager.broadcast(event)

    total_saved = event.get("total_saved", 0.0)
    await _persist(
        db,
        checkout_url,
        len(patterns_found),
        total_saved,
        patterns_found,
    )

    total_ms = int((time.perf_counter() - t_run) * 1000)
    logger.info("-" * 60)
    logger.info(
        "SHIELD DONE | domain: %s | patterns: %d | saved: $%.2f | %dms",
        domain, len(patterns_found), total_saved, total_ms,
    )
    logger.info("=" * 60)
    return event


async def _persist(
    db,
    checkout_url: str,
    pattern_count: int,
    total_saved: float,
    patterns: list[dict],
):
    """Write shield scan result to SQLite."""
    try:
        await db.execute(
            "INSERT INTO shield_scans "
            "(checkout_url, pattern_count, total_saved, patterns_json) "
            "VALUES (?, ?, ?, ?)",
            (checkout_url, pattern_count, total_saved, json.dumps(patterns)),
        )
        await db.commit()
    except Exception as exc:
        logger.error("Failed to persist shield scan: %s", exc)
