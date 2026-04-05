"""Rex Agent — Steps 1 through 19 orchestration + Batch Voice Intelligence Gathering.

Phase 1 (History Scan, steps 1-9):
  Browser Use navigates order history → Firecrawl scrapes current prices →
  Grok evaluates eligibility → broadcast scan_complete → War Room cards.

Phase 2 (Negotiation, steps 10-19):
  Channel selection (chat/voice) → Browser Use live chat OR Vapi voice →
  rex_progress streaming → Grok parses outcome → rex_done broadcast.
"""

import asyncio
import base64
import io
import json
import logging
import re
import secrets
import uuid
from datetime import datetime, timezone
from urllib.parse import quote_plus

# ── Confirmation event registry ──────────────────────────────────────
# Maps order_id → asyncio.Event; set when the user clicks the confirm link.
_confirm_events: dict[int, asyncio.Event] = {}


def fire_confirm_event(order_id: int) -> bool:
    """Called by the confirm endpoint to unblock the waiting checkout coroutine.
    Returns True if there was a waiting event, False otherwise."""
    event = _confirm_events.get(order_id)
    if event:
        event.set()
        return True
    return False

from browser_use.llm.openai.chat import ChatOpenAI as BrowserUseChatOpenAI

from services.firecrawl_pool import FirecrawlPool
from services.grok_pool import GrokPool
from services.browser_session_manager import BrowserSessionManager
from services.vapi_client import VapiClient, TERMINAL_STATUSES, extract_call_transcript, classify_ended_reason


def _compress_screenshot_bytes(raw_bytes: bytes, quality: int = 40, max_width: int = 640) -> str | None:
    """Compress raw PNG/JPEG bytes → smaller JPEG data URI for WebSocket streaming."""
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        if img.width > max_width:
            ratio = max_width / img.width
            img = img.resize((max_width, int(img.height * ratio)), Image.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=quality, optimize=True)
        compressed_b64 = base64.b64encode(out.getvalue()).decode()
        return f"data:image/jpeg;base64,{compressed_b64}"
    except Exception as exc:
        logger.debug("Screenshot bytes compression failed: %s", exc)
        return None


def _compress_screenshot(b64_png: str, quality: int = 40, max_width: int = 640) -> str | None:
    """Compress a base64 PNG → smaller JPEG data URI for WebSocket streaming.

    Typical result: ~20–50 KB per frame vs 300–800 KB raw PNG.
    Falls back gracefully if Pillow is not installed.
    """
    try:
        from PIL import Image  # type: ignore

        img_bytes = base64.b64decode(b64_png)
        img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
        if img.width > max_width:
            ratio = max_width / img.width
            img = img.resize((max_width, int(img.height * ratio)), Image.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=quality, optimize=True)
        compressed_b64 = base64.b64encode(out.getvalue()).decode()
        return f"data:image/jpeg;base64,{compressed_b64}"
    except Exception as exc:
        logger.debug("Screenshot compression failed: %s", exc)
        return None


def _extract_action(agent_output) -> str:
    """Best-effort extraction of what the agent is about to do next."""
    try:
        # AgentOutput has next_goal, memory directly (browser_use 0.12.x)
        goal = getattr(agent_output, "next_goal", None) or getattr(agent_output, "memory", None)
        if goal:
            return str(goal)[:120]
        # Older fallback: current_state wrapper
        cs = getattr(agent_output, "current_state", None)
        if cs:
            goal = getattr(cs, "next_goal", None) or getattr(cs, "memory", None) or ""
            return str(goal)[:120]
    except Exception:
        pass
    return ""


def _make_browser_llm(grok: GrokPool, model: str) -> BrowserUseChatOpenAI:
    """Build browser-use's OpenAI-compatible LLM (Grok/xAI) for Agent.

    browser-use defaults frequency_penalty=0.3 which Grok doesn't support.
    """
    client = grok.clients[0]
    return BrowserUseChatOpenAI(
        model=model,
        api_key=client.api_key,
        base_url=str(client.base_url),
        temperature=0,
        frequency_penalty=None,   # Grok rejects this param even at 0.0; None skips it entirely
    )

logger = logging.getLogger("rex")

CHAT_TIMEOUT_SECONDS = 30
MAX_NEGOTIATION_ATTEMPTS = 3


# ═══════════════════════════════════════════════════════════════════
# PHASE 1: ORDER HISTORY SCAN (Steps 1–9)
# ═══════════════════════════════════════════════════════════════════


# ── Step 2: Browser Use navigates order history ──────────────────

def _profile_dir(retailer: str) -> str:
    """Persistent browser profile directory per retailer — stores login session."""
    from pathlib import Path
    base = Path(__file__).parent.parent / "data" / "browser_profiles"
    safe = retailer.replace(".", "_").replace("/", "_")
    profile = base / safe
    profile.mkdir(parents=True, exist_ok=True)
    return str(profile)


async def _find_chrome_cdp() -> str | None:
    """Try to discover a running Chrome instance with --remote-debugging-port.

    Returns the CDP WebSocket URL if found, else None.
    """
    import httpx
    for port in (9222, 9223, 9224):
        try:
            async with httpx.AsyncClient(timeout=1.5) as client:
                resp = await client.get(f"http://127.0.0.1:{port}/json/version")
                if resp.status_code == 200:
                    ws_url = resp.json().get("webSocketDebuggerUrl")
                    if ws_url:
                        logger.info("Found running Chrome CDP on port %d", port)
                        return ws_url
        except Exception:
            continue
    return None


def _parse_orders_result(raw) -> list[dict]:
    """Robustly extract a JSON array from browser-use's final_result().

    browser-use sometimes appends an 'Attachments: orders.json: [...]' block
    after the main JSON — or wraps it in markdown fences.  This function:
      1. Returns raw directly if it's already a list.
      2. Strips markdown fences and leading/trailing whitespace.
      3. Truncates everything after the first top-level ']' to drop the trailer.
      4. Falls back to a regex scan for the first [...] block in the string.
    Orders with fabricated '???' in order_url are filtered out (judge-flagged hallucinations).
    """
    if isinstance(raw, list):
        return _filter_valid_orders(raw)

    if not isinstance(raw, str) or not raw.strip():
        return []

    text = raw.strip()

    # Strip markdown fences
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
        text = text.strip()

    # Strip known trailers: "Attachments:\n\norders.json:\n..."
    for marker in ("\n\nAttachments:", "\nAttachments:", "Attachments:"):
        idx = text.find(marker)
        if idx != -1:
            text = text[:idx].strip()

    # Try a direct parse
    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            return _filter_valid_orders(parsed)
    except (json.JSONDecodeError, ValueError):
        pass

    # Fallback: find the first '[' ... matching ']' in the string
    start = text.find("[")
    if start != -1:
        depth = 0
        for i, ch in enumerate(text[start:], start):
            if ch == "[":
                depth += 1
            elif ch == "]":
                depth -= 1
                if depth == 0:
                    candidate = text[start : i + 1]
                    try:
                        parsed = json.loads(candidate)
                        if isinstance(parsed, list):
                            logger.info("Extracted JSON array via bracket scan (%d items)", len(parsed))
                            return _filter_valid_orders(parsed)
                    except (json.JSONDecodeError, ValueError):
                        break

    logger.warning("Could not parse Browser Use order data: %s", text[:200])
    return []


def _filter_valid_orders(orders: list) -> list[dict]:
    """Drop hallucinated orders (order_url contains '???') and non-dict entries."""
    valid = []
    for o in orders:
        if not isinstance(o, dict):
            continue
        url = o.get("order_url") or ""
        if "???" in str(url):
            continue
        valid.append(o)
    if len(valid) < len(orders):
        dropped = len(orders) - len(valid)
        logger.warning("Filtered out %d hallucinated order(s) with '???' order_url", dropped)
    return valid


def _is_costco(retailer: str) -> bool:
    """Check if retailer string refers to Costco."""
    return "costco" in retailer.lower().replace(" ", "")


def _costco_receipt_task(order_url: str, cutoff_date_str: str, today_str: str) -> str:
    """Build the browser-use task string for Costco receipt-based scanning.

    Key design decisions:
    - The date boundary is stated three times (intro, rule, reminder) so the LLM
      cannot miss it even with large context.
    - The agent is told to call done() receipt-by-receipt as a running list, NOT to
      accumulate everything in memory and dump at the very end (which overflows the
      LLM context when there are 50+ products).
    - The cutoff is stated as a hard STOP rule, not a soft suggestion.
    """
    return (
        f"Today is {today_str}. The Costco 30-day price-adjustment window means ONLY receipts "
        f"dated on or after {cutoff_date_str} are eligible. "
        f"Any receipt older than {cutoff_date_str} is COMPLETELY OUT OF SCOPE — "
        f"do NOT open it, do NOT click View Receipt on it.\n\n"
        f"Navigate to {order_url}. "
        f"If you land on a login page, wait for the user to complete login — do NOT fill credentials yourself.\n\n"
        f"=== HARD DATE RULE ===\n"
        f"ONLY process receipts/orders with date >= {cutoff_date_str}.\n"
        f"If a receipt row shows a date BEFORE {cutoff_date_str}, SKIP IT immediately — do not click it.\n\n"
        f"=== STEPS ===\n"
        f"1. Click the 'Warehouse' tab.\n"
        f"2. For each Warehouse receipt row dated >= {cutoff_date_str}:\n"
        f"   a. Click 'View Receipt'.\n"
        f"   b. Extract EVERY individual product line item (not subtotals/tax/totals).\n"
        f"   c. Close the receipt modal.\n"
        f"   d. Call done() immediately with the JSON array of ALL products extracted SO FAR "
        f"(including all previous receipts). This prevents context overflow.\n"
        f"3. After ALL qualifying Warehouse receipts are done, switch to the 'Online' tab.\n"
        f"4. For each Online order dated >= {cutoff_date_str}, open the order details and extract products.\n"
        f"5. Call done() one final time with the COMPLETE JSON array.\n\n"
        f"=== REMINDER: SKIP ALL DATES BEFORE {cutoff_date_str} ===\n\n"
        f"For each product return a JSON object with exactly:\n"
        f"  product_name (string), price_paid (number), order_date (YYYY-MM-DD),\n"
        f"  order_url (null), product_url (null), source ('warehouse' or 'online').\n\n"
        f"Call done() with ONLY the raw JSON array — no markdown, no explanation. "
        f"The text must start with '[' and end with ']'."
    )


def _recover_products_from_history(result) -> list[dict]:
    """Recover extracted products from browser-use agent step history.

    When the agent crashes before calling done() (e.g. LLM output truncation from
    a very large context), final_result() returns None/empty. However, every
    individual 'extract' action result is stored in the step history. This function
    walks that history and collects all JSON arrays that were returned by extract
    actions, deduplicating by (product_name, order_date).
    """
    products = []
    seen_keys: set = set()

    try:
        history = getattr(result, "history", None) or []
        for step in history:
            action_results = getattr(step, "result", None) or []
            for ar in action_results:
                content = getattr(ar, "extracted_content", None)
                if not content or not isinstance(content, str):
                    continue
                text = content.strip()
                # Only consider strings that look like JSON arrays
                start = text.find("[")
                if start == -1:
                    continue
                # Bracket-balanced extraction
                depth = 0
                end = -1
                for i, ch in enumerate(text[start:], start):
                    if ch == "[":
                        depth += 1
                    elif ch == "]":
                        depth -= 1
                        if depth == 0:
                            end = i
                            break
                if end == -1:
                    continue
                candidate = text[start : end + 1]
                try:
                    parsed = json.loads(candidate)
                except (json.JSONDecodeError, ValueError):
                    continue
                if not isinstance(parsed, list):
                    continue
                for item in parsed:
                    if not isinstance(item, dict):
                        continue
                    name = item.get("product_name") or ""
                    date = item.get("order_date") or ""
                    if not name:
                        continue
                    key = (name.lower().strip(), date)
                    if key not in seen_keys:
                        seen_keys.add(key)
                        products.append(item)
    except Exception as exc:
        logger.warning("History recovery scan failed: %s", exc)

    if products:
        logger.info("Recovered %d product(s) from agent step history", len(products))
    return products


async def browse_order_history(
    order_urls: list[str],
    retailer: str,
    session_mgr: BrowserSessionManager,
    grok: GrokPool,
    model: str,
    ws_manager=None,
    policy: dict | None = None,
) -> list[dict]:
    """Launch Browser Use to extract order history.

    Connection strategy:
    1. If the user has Chrome open with --remote-debugging-port=9222, connect via CDP
       — reuses all existing logins, no new window opened.
    2. Otherwise launch a new Chromium with a persistent per-retailer profile
       stored in backend/data/browser_profiles/<retailer>/
       — first run may require manual login; subsequent runs reuse the saved session.

    For Costco specifically, the agent navigates to the Warehouse receipts tab,
    opens each receipt within the 30-day window, and extracts individual product
    line items from those receipts (not just top-level order summaries).
    """
    await session_mgr.acquire()
    agent = None
    cdp_url = None
    try:
        from browser_use import Agent
        from browser_use.browser.profile import BrowserProfile

        order_url = order_urls[0] if order_urls else ""

        # Build in-store instruction from policy
        p = policy or {}
        has_instore = p.get("has_instore_orders", False)
        instore_hint = p.get("instore_order_tab_hint", "")
        instore_instruction = ""
        if has_instore and instore_hint:
            instore_instruction = (
                f" IMPORTANT: This retailer separates Online and In-Store orders. "
                f"{instore_hint} "
                f"Collect orders from BOTH tabs and merge them into a single list."
            )

        # Try CDP first to reuse existing Chrome session (logins preserved)
        cdp_url = await _find_chrome_cdp()

        if cdp_url:
            logger.info("Connecting to existing Chrome via CDP for %s | %s", retailer, cdp_url[:60])
            browser_profile = BrowserProfile(
                headless=False,
                cdp_url=cdp_url,
            )
        else:
            logger.info("Launching persistent-profile browser for %s | profile: %s", retailer, _profile_dir(retailer))
            browser_profile = BrowserProfile(
                headless=False,
                user_data_dir=_profile_dir(retailer),
            )

        # Costco-specific: receipt-based scanning within 30-day window
        if _is_costco(retailer):
            from datetime import timedelta
            today = datetime.now()
            cutoff = today - timedelta(days=30)
            cutoff_str = cutoff.strftime("%Y-%m-%d")
            today_str = today.strftime("%B %d, %Y")  # e.g. "April 05, 2026"
            task = _costco_receipt_task(
                order_url or "https://www.costco.com/OrderStatusCmd",
                cutoff_str,
                today_str,
            )
        else:
            task = (
                f"Navigate to {order_url}. "
                f"If you land on a login page, wait for the user to complete login — do NOT try to fill credentials yourself. "
                f"Once on the orders page, extract ALL visible orders — including those in any 'Online', 'In-Store', "
                f"'Store Purchases', or similar tabs."
                f"{instore_instruction} "
                f"For each order return a JSON object with exactly these fields: "
                f"product_name (string), price_paid (number, no $ symbol), "
                f"order_date (YYYY-MM-DD), order_url (string or null), product_url (string or null). "
                f"IMPORTANT: Call done() with ONLY the raw JSON array as the text — no markdown fences, "
                f"no explanation, no attachments, no file writes. "
                f"The text field of done() must start with '[' and end with ']'."
            )

        async def on_step(state_summary, agent_output, step_num):
            if ws_manager:
                try:
                    url = getattr(state_summary, "url", "") or ""
                    short = url.split("//")[-1][:60] if url else "navigating..."
                    action_text = _extract_action(agent_output)
                    await ws_manager.broadcast({
                        "type": "rex_scan_progress",
                        "step": "navigate_orders",
                        "message": f"Step {step_num}: {action_text or short}",
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    })
                    raw_shot = getattr(state_summary, "screenshot", None)
                    if raw_shot:
                        compressed = _compress_screenshot(raw_shot)
                        if compressed:
                            await ws_manager.broadcast({
                                "type": "rex_browser_frame",
                                "step": step_num,
                                "url": url,
                                "action": action_text,
                                "screenshot": compressed,
                                "timestamp": datetime.now(timezone.utc).isoformat(),
                            })
                except Exception:
                    pass

        agent = Agent(
            task=task,
            llm=_make_browser_llm(grok, model),
            browser_profile=browser_profile,
            register_new_step_callback=on_step,
            max_failures=3,
        )
        result = await agent.run()

        raw = result.final_result() if hasattr(result, "final_result") else str(result)
        orders = _parse_orders_result(raw)

        # Primary parse gave nothing — recover from step history (handles crashes/truncation)
        if not orders:
            recovered = _recover_products_from_history(result)
            if recovered:
                logger.info("Using %d product(s) recovered from agent history (agent crashed before done())", len(recovered))
                orders = _filter_valid_orders(recovered)

        # For Costco, enforce the 30-day window as a hard post-filter
        if _is_costco(retailer):
            orders = _filter_costco_30day(orders)

        if not cdp_url:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass
        return orders
    except Exception as exc:
        logger.error("Browser Use order history failed: %s", exc)
        return []
    finally:
        if agent and not cdp_url:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass
        session_mgr.release()


def _filter_costco_30day(orders: list[dict]) -> list[dict]:
    """Keep only orders within 30 days of today. Safety filter for Costco receipts."""
    from datetime import timedelta
    cutoff = datetime.now() - timedelta(days=30)
    filtered = []
    for o in orders:
        date_str = o.get("order_date", "")
        try:
            order_date = datetime.strptime(date_str, "%Y-%m-%d")
            if order_date >= cutoff:
                filtered.append(o)
            else:
                logger.debug("Costco order filtered (outside 30d): %s on %s", o.get("product_name"), date_str)
        except (ValueError, TypeError):
            filtered.append(o)
    logger.info("Costco 30-day filter: %d/%d orders retained", len(filtered), len(orders))
    return filtered


# ── Step 3: Parallel data fetches (Firecrawl + Policy DB) ────────

async def scrape_current_price(
    product_name: str,
    retailer: str,
    pool: FirecrawlPool,
) -> float | None:
    """Scrape current price for a product at the same retailer.

    Uses scrape_url_async so the sync HTTP request runs in a thread pool
    and never blocks the asyncio event loop.  Costco gets a 2.5s waitFor
    so JavaScript-rendered prices have time to appear before extraction.
    """
    try:
        domain = retailer.replace(".com", "")
        # Costco: use /s?keyword= (the live search URL) instead of the old
        # CatalogSearch redirect.  The old URL returns a thin redirect page
        # that contains no price data even with JS rendering.
        search_urls = {
            "amazon":  f"https://www.amazon.com/s?k={quote_plus(product_name)}",
            "bestbuy": f"https://www.bestbuy.com/site/searchpage.jsp?st={quote_plus(product_name)}",
            "target":  f"https://www.target.com/s?searchTerm={quote_plus(product_name)}",
            "newegg":  f"https://www.newegg.com/p/pl?d={quote_plus(product_name)}",
            "walmart": f"https://www.walmart.com/search?q={quote_plus(product_name)}",
            "costco":  f"https://www.costco.com/s?keyword={quote_plus(product_name)}",
        }
        url = search_urls.get(domain)
        if not url:
            return None

        # Costco uses heavy JS rendering; give it extra time to load prices.
        scrape_kwargs: dict = {"formats": ["markdown"]}
        if domain == "costco":
            scrape_kwargs["wait_for"] = 2500

        result = await pool.scrape_url_async(url, operation="rex.current_price", **scrape_kwargs)
        markdown = result.markdown or ""

        # Costco's Incapsula bot protection returns an "Access Denied" page or
        # a near-empty "Skip to Results" shell when it blocks the scraper.
        # Bail out early instead of wasting time on a zero-data response.
        if domain == "costco":
            if "access denied" in markdown.lower() or len(markdown) < 300:
                logger.warning(
                    "rex.current_price | %-30s | Costco blocked/empty (len=%d) — skipping",
                    product_name, len(markdown),
                )
                return None

        import re
        prices = re.findall(r"\$(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)", markdown)
        if prices:
            extracted = float(prices[0].replace(",", ""))
            logger.info(
                "rex.current_price | %-30s | extracted: $%-8.2f | candidates: %s",
                product_name, extracted, [f"${p}" for p in prices[:5]],
            )
            return extracted
        logger.warning(
            "rex.current_price | %-30s | no price found | markdown (%d chars): %.120s",
            product_name, len(markdown), markdown,
        )
        return None
    except Exception as exc:
        logger.warning("rex.current_price | %-30s | FAILED: %s", product_name, exc)
        return None


def _lookup_policy(retailer: str, policy_db: dict) -> dict:
    """Resolve policy with slug fallbacks: 'bestbuy.com' → 'bestbuy' → 'best_buy'."""
    slug = retailer.lower().replace(".com", "").replace("_", "").replace(" ", "")
    return (
        policy_db.get(retailer)
        or policy_db.get(slug)
        or policy_db.get(f"{slug}.com")
        or {}
    )


async def fetch_comparison_data(
    order: dict,
    retailer: str,
    pool: FirecrawlPool,
    policy_db: dict,
) -> dict:
    """Fetch current price + policy data for a single order."""
    product_name = order.get("product_name", "")
    price_paid = float(order.get("price_paid", 0))

    current_price = await scrape_current_price(product_name, retailer, pool)

    if current_price is not None:
        diff = current_price - price_paid
        direction = "▼" if diff < 0 else ("▲" if diff > 0 else "—")
        logger.info(
            "rex.price_compare  | %-30s | paid: $%-8.2f | current: $%-8.2f | %s $%.2f",
            product_name, price_paid, current_price, direction, abs(diff),
        )
    else:
        logger.warning(
            "rex.price_compare  | %-30s | paid: $%-8.2f | current: N/A (no price scraped)",
            product_name, price_paid,
        )

    policy = _lookup_policy(retailer, policy_db)
    window_days = policy.get("post_purchase_window_days", policy.get("window_days", 0))

    order_date_str = order.get("order_date", "")
    try:
        order_date = datetime.strptime(order_date_str, "%Y-%m-%d")
        days_since = (datetime.now() - order_date).days
    except (ValueError, TypeError):
        days_since = 999

    days_remaining = max(0, window_days - days_since)

    return {
        **order,
        "price_paid": price_paid,
        "current_price": current_price,
        "window_days": window_days,
        "days_since_purchase": days_since,
        "days_remaining": days_remaining,
        "retailer_method": policy.get("method", "chat"),
        "negotiation_tactic": policy.get("negotiation_tactic", ""),
        "policy_statement": policy.get("statement", ""),
        "policy_status": policy.get("status", ""),
        "policy_citation": policy.get("citation", ""),
        "within_window": days_remaining > 0,
    }


# ── Steps 4-5: Grok evaluates eligibility ────────────────────────

ELIGIBILITY_PROMPT = """You are a price adjustment eligibility evaluator. For each order,
determine if the customer qualifies for a retroactive price adjustment.

Consider: retailer return window policy, days since purchase,
price difference, product qualification.

Return ONLY valid JSON array:
[
  {{
    "product_id": <id>,
    "eligible": <true/false>,
    "savings": <dollar_amount>,
    "days_remaining": <number>,
    "reason": "<1 sentence explanation>"
  }}
]

Orders:
{orders_json}"""


async def evaluate_eligibility(
    orders_with_data: list[dict],
    grok: GrokPool,
    model: str,
) -> list[dict]:
    """Grok reasoning evaluates eligibility for all orders in a single call."""
    enriched = []
    for i, o in enumerate(orders_with_data):
        enriched.append({
            "product_id": i + 1,
            "product_name": o.get("product_name", ""),
            "price_paid": o.get("price_paid", 0),
            "current_price": o.get("current_price"),
            "days_since_purchase": o.get("days_since_purchase", 999),
            "window_days": o.get("window_days", 0),
            "days_remaining": o.get("days_remaining", 0),
        })

    prompt = ELIGIBILITY_PROMPT.format(orders_json=json.dumps(enriched, indent=2))

    for attempt in range(2):
        try:
            resp = await grok.chat_completion(
                operation="rex.eligibility",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
            )
            raw = resp.choices[0].message.content.strip()
            raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            return json.loads(raw)
        except (json.JSONDecodeError, Exception) as exc:
            logger.warning("Grok eligibility attempt %d: %s", attempt + 1, exc)

    return [
        {"product_id": i + 1, "eligible": False, "savings": 0, "days_remaining": 0,
         "reason": "Could not evaluate eligibility"}
        for i in range(len(orders_with_data))
    ]


# ── Steps 6-7: Persist + broadcast scan_complete ─────────────────

def _resolve_claim_method(retailer: str, source: str) -> str:
    """Determine how to claim a Costco price adjustment based on purchase source."""
    if not _is_costco(retailer):
        return ""
    if source == "online":
        return "online_form"
    return "warehouse_counter"


async def persist_scan_results(
    db,
    products: list[dict],
    retailer: str,
) -> list[dict]:
    """Write to rex_history table and return products with DB IDs."""
    result = []
    for p in products:
        price_paid = float(p.get("price_paid") or 0)
        current_price = p.get("current_price")
        current_price = float(current_price) if current_price is not None else 0.0
        savings = float(p.get("savings") or 0)
        days_rem = int(p.get("days_remaining") or 0)
        source = p.get("source", "") or ""
        claim_method = _resolve_claim_method(retailer, source)

        cursor = await db.execute(
            "INSERT INTO rex_history "
            "(product_name, retailer, price_paid, current_price, savings, "
            "status, days_remaining, reason, order_url, source, claim_method) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                p.get("product_name", "") or "",
                retailer,
                price_paid,
                current_price,
                savings,
                "ELIGIBLE" if p.get("eligible") else "NOT_ELIGIBLE",
                days_rem,
                p.get("reason", "") or "",
                p.get("order_url", "") or "",
                source,
                claim_method,
            ),
        )
        db_id = cursor.lastrowid
        result.append({
            "product_id": db_id,
            "product_name": p.get("product_name", "") or "",
            "retailer": retailer,
            "price_paid": price_paid,
            "current_price": current_price,
            "savings": savings,
            "status": "ELIGIBLE" if p.get("eligible") else "NOT_ELIGIBLE",
            "days_remaining": days_rem,
            "reason": p.get("reason", "") or "",
            "source": source,
            "claim_method": claim_method,
        })
    await db.commit()
    return result


# ── Main Phase 1 orchestrator ────────────────────────────────────

async def run_history_scan(
    retailer: str,
    order_urls: list[str],
    session_cookie: str,
    firecrawl_pool: FirecrawlPool,
    grok_pool: GrokPool,
    model_reasoning: str,
    model_fast: str,
    policy_db: dict,
    session_mgr: BrowserSessionManager,
    db,
    ws_manager,
):
    """Full Phase 1 pipeline: browse → scrape → evaluate → persist → broadcast."""
    now = datetime.now(timezone.utc).isoformat()

    async def scan_progress(step: str, message: str):
        await ws_manager.broadcast({
            "type": "rex_scan_progress",
            "step": step,
            "message": message,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })

    # Step 2: Browser Use launches
    retailer_policy = _lookup_policy(retailer, policy_db)
    is_costco = _is_costco(retailer)
    has_instore = retailer_policy.get("has_instore_orders", False)
    if is_costco:
        await scan_progress("navigate_orders", f"Browser Use launching — scanning Costco Warehouse receipts & Online orders (30-day window)...")
    else:
        instore_note = " (online + in-store tabs)" if has_instore else ""
        await scan_progress("navigate_orders", f"Browser Use launching — navigating to {retailer} order history{instore_note}...")
    orders = await browse_order_history(
        order_urls, retailer, session_mgr, grok_pool, model_fast, ws_manager,
        policy=retailer_policy,
    )
    if is_costco:
        wh_count = sum(1 for o in orders if o.get("source") == "warehouse")
        on_count = sum(1 for o in orders if o.get("source") == "online")
        await scan_progress("extract_orders", f"Extracted {len(orders)} product{'s' if len(orders) != 1 else ''} from Costco receipts ({wh_count} warehouse, {on_count} online) within 30 days.")
    else:
        await scan_progress("extract_orders", f"Extracted {len(orders)} order{'s' if len(orders) != 1 else ''} from {retailer}.")

    if not orders:
        event = {
            "type": "scan_complete",
            "products": [],
            "error": "Could not retrieve order history",
            "timestamp": now,
        }
        await ws_manager.broadcast(event)
        return event

    # Step 3: parallel data fetches
    # For Costco, only check prices for the 20 most expensive line items — those
    # are the only ones worth claiming.  Everything else is de-prioritised to
    # save Firecrawl quota and reduce total latency.
    if is_costco and len(orders) > 20:
        orders_for_price_check = sorted(
            orders,
            key=lambda o: float(o.get("price_paid") or 0),
            reverse=True,
        )[:20]
        skipped_cheap = [o for o in orders if o not in orders_for_price_check]
        logger.info(
            "Costco top-20 slice: checking %d items, skipping %d cheaper ones",
            len(orders_for_price_check), len(skipped_cheap),
        )
        await scan_progress(
            "scrape_prices",
            f"Checking prices for top 20 most expensive items (of {len(orders)} total) via Firecrawl...",
        )
    else:
        orders_for_price_check = orders
        skipped_cheap = []
        await scan_progress(
            "scrape_prices",
            f"Firecrawl scraping current prices for {len(orders)} product{'s' if len(orders) != 1 else ''} in parallel...",
        )

    # Semaphore caps concurrent Firecrawl threads so we don't hammer the
    # pool with dozens of simultaneous requests.
    _fc_sema = asyncio.Semaphore(8)

    async def _bounded_fetch(order):
        async with _fc_sema:
            return await fetch_comparison_data(order, retailer, firecrawl_pool, policy_db)

    comparison_tasks = [_bounded_fetch(order) for order in orders_for_price_check]
    orders_with_data = await asyncio.gather(*comparison_tasks, return_exceptions=True)
    orders_with_data = [o for o in orders_with_data if isinstance(o, dict)]

    await scan_progress("check_policy", f"Checking {retailer} price adjustment policy windows...")

    # Filter out orders where current price couldn't be fetched
    valid_orders = []
    skipped = []
    for o in orders_with_data:
        if o.get("current_price") is not None:
            valid_orders.append(o)
        else:
            skipped.append({
                **o,
                "eligible": False,
                "savings": 0,
                "reason": "Could not verify current price",
            })

    # Steps 4-5: Grok eligibility
    if valid_orders:
        await scan_progress("evaluate_eligibility", f"Grok reasoning evaluating eligibility for {len(valid_orders)} product{'s' if len(valid_orders) != 1 else ''}...")
        eligibility = await evaluate_eligibility(valid_orders, grok_pool, model_reasoning)
        for order, elig in zip(valid_orders, eligibility):
            order["eligible"] = elig.get("eligible", False)
            order["savings"] = elig.get("savings", 0)
            order["days_remaining"] = elig.get("days_remaining", 0)
            order["reason"] = elig.get("reason", "")

    all_products = valid_orders + skipped

    # Step 6: persist
    await scan_progress("persist_results", "Saving results to database...")
    products = await persist_scan_results(db, all_products, retailer)

    eligible_count = sum(1 for p in products if p.get("status") == "ELIGIBLE")
    await scan_progress("scan_complete", f"Scan complete — {len(products)} product{'s' if len(products) != 1 else ''} found, {eligible_count} eligible for price adjustment.")

    # Step 7: broadcast scan_complete
    event = {
        "type": "scan_complete",
        "products": products,
        "timestamp": now,
    }
    await ws_manager.broadcast(event)
    return event


# ═══════════════════════════════════════════════════════════════════
# COSTCO PRICE ADJUSTMENT CLAIM (via online form or warehouse info)
# ═══════════════════════════════════════════════════════════════════

COSTCO_CLAIM_FORM_URL = "https://www.costco.com/PriceAdjustmentView"

COSTCO_CLAIM_ONLINE_TASK = """You are Rex, a price adjustment claim agent for Costco.

Navigate to {form_url}. If you need to log in, wait for the user — do NOT fill credentials.

Once on the Price Adjustment form page:
1. Find the order that contains "{product_name}" (purchased on {order_date} for ${price_paid:.2f}).
2. Select that order / product for a price adjustment.
3. The current lower price is ${current_price:.2f} — a drop of ${savings:.2f}.
4. Complete and submit the price adjustment request form.
5. If the form requires selecting specific items, select the matching product.
6. If there is a confirmation page, capture the confirmation details.

IMPORTANT:
- Do NOT fabricate or guess any information.
- If the form asks for information you don't have, stop and report what's needed.
- When done, call done() with a JSON object: {{"success": true/false, "message": "<what happened>", "confirmation": "<any confirmation number or text>"}}
"""

COSTCO_CLAIM_WAREHOUSE_TASK = """You are Rex, a price adjustment claim agent for Costco warehouse purchases.

The customer bought "{product_name}" on {order_date} at a Costco warehouse for ${price_paid:.2f}.
The current Costco price is now ${verified_price:.2f} — a drop of ${savings:.2f}.

=== YOUR MISSION ===
Navigate to https://customerservice.costco.com and request a price adjustment via the
customer service virtual chat or online contact form.

=== STEP 1: Navigate to Costco Customer Service ===
Go to https://customerservice.costco.com
Look for "Price Adjustment" or "Contact Us" or "Chat" options.
If there is a search, type "price adjustment warehouse purchase".

=== STEP 2: Start a Chat or Open Contact Form ===
- If a "Chat" or "Virtual Chat" button is available, click it to start a live chat session.
- If chat is not available, look for "Email Us" or a contact form.
- If you land on a login page, wait for the user — do NOT fill credentials yourself.

=== STEP 3: Request the Price Adjustment ===
In the chat or form, provide this information:
- "I would like to request a price adjustment for a warehouse purchase."
- Product: "{product_name}"
- Purchase date: {order_date}
- Original price paid: ${price_paid:.2f}
- Current advertised price: ${verified_price:.2f}
- Requested adjustment: ${savings:.2f}
- "This is within Costco's 30-day price adjustment policy."

=== STEP 4: Complete the Request ===
- Follow any prompts from the chat agent or form.
- If asked for membership number, inform the user to provide it.
- Capture any confirmation number or reference ID.

IMPORTANT:
- Do NOT fabricate information.
- If the chat asks for your membership number or info you don't have, say
  "The customer will provide their membership details" and wait.
- When done, call done() with a JSON object:
  {{"success": true/false, "message": "<what happened>", "confirmation": "<any confirmation number>"}}
"""


async def claim_costco_price_adjustment(
    product_id: int,
    product_name: str,
    price_paid: float,
    current_price: float,
    savings: float,
    order_date: str,
    order_url: str,
    source: str,
    session_mgr: BrowserSessionManager,
    grok: GrokPool,
    model: str,
    ws_manager,
    db,
    firecrawl_pool: FirecrawlPool | None = None,
) -> dict:
    """Submit a Costco price adjustment claim.

    For both warehouse AND online purchases:
    1. Re-verify the current price via Firecrawl (guards against stale scan data).
    2. Launch browser-use to submit the claim:
       - Online:    fills the form at costco.com/PriceAdjustmentView
       - Warehouse: contacts Costco customer service chat to request the adjustment
    """
    async def progress(msg: str):
        await ws_manager.broadcast({
            "type": "rex_progress",
            "product_id": product_id,
            "message": msg,
        })

    # ── Step 1: Re-verify price via Firecrawl ──────────────────────
    verified_price = current_price
    if firecrawl_pool:
        await progress(f"Re-checking current price for {product_name} on costco.com...")
        try:
            fresh_price = await scrape_current_price(product_name, "costco.com", firecrawl_pool)
            if fresh_price is not None:
                verified_price = fresh_price
                fresh_savings = price_paid - verified_price
                if fresh_savings <= 0:
                    msg = (
                        f"Price re-check: {product_name} is now ${verified_price:.2f} "
                        f"(was ${current_price:.2f} at scan time). "
                        f"No savings remain — skipping claim."
                    )
                    logger.info("Claim aborted — no savings after re-verify: %s", msg)
                    await progress(msg)
                    await db.execute(
                        "UPDATE rex_history SET status = 'NOT_ELIGIBLE', "
                        "current_price = ?, savings = 0, reason = ? WHERE id = ?",
                        (verified_price, msg, product_id),
                    )
                    await db.commit()
                    await ws_manager.broadcast({
                        "type": "rex_done",
                        "product_id": product_id,
                        "is_claim": True,
                        "success": False,
                        "savings": 0,
                        "message": msg,
                    })
                    return {"success": False, "message": msg, "claim_method": source}

                savings = fresh_savings
                await progress(
                    f"Price confirmed: ${verified_price:.2f} "
                    f"(save ${savings:.2f} vs ${price_paid:.2f} paid). Proceeding with claim..."
                )
                await db.execute(
                    "UPDATE rex_history SET current_price = ?, savings = ? WHERE id = ?",
                    (verified_price, savings, product_id),
                )
                await db.commit()
            else:
                await progress(
                    f"Could not re-verify price (Costco may be blocking). "
                    f"Proceeding with last known price ${current_price:.2f}."
                )
        except Exception as exc:
            logger.warning("Price re-verify failed for %s: %s", product_name, exc)
            await progress(f"Price re-check failed ({exc}). Using last known price ${current_price:.2f}.")

    # ── Step 2: Browser-use claim ──────────────────────────────────
    if source == "warehouse":
        await progress(f"Launching browser to request warehouse price adjustment for {product_name} via Costco customer service...")
        task = COSTCO_CLAIM_WAREHOUSE_TASK.format(
            product_name=product_name,
            order_date=order_date or "within the last 30 days",
            price_paid=price_paid,
            verified_price=verified_price,
            savings=savings,
        )
        claim_method = "warehouse_chat"
    else:
        await progress(f"Submitting Costco online price adjustment for {product_name}...")
        task = COSTCO_CLAIM_ONLINE_TASK.format(
            form_url=COSTCO_CLAIM_FORM_URL,
            product_name=product_name,
            order_date=order_date or "recently",
            price_paid=price_paid,
            current_price=verified_price,
            savings=savings,
        )
        claim_method = "online_form"

    await session_mgr.acquire()
    agent = None
    cdp_url = None
    try:
        from browser_use import Agent
        from browser_use.browser.profile import BrowserProfile

        cdp_url = await _find_chrome_cdp()
        if cdp_url:
            browser_profile = BrowserProfile(headless=False, cdp_url=cdp_url)
        else:
            browser_profile = BrowserProfile(headless=False, user_data_dir=_profile_dir("costco"))

        async def on_step(state_summary, agent_output, step_num):
            try:
                url = getattr(state_summary, "url", "") or ""
                action_text = _extract_action(agent_output)
                await progress(f"Step {step_num}: {action_text or url[:60]}")
                raw_shot = getattr(state_summary, "screenshot", None)
                if raw_shot:
                    compressed = _compress_screenshot(raw_shot)
                    if compressed:
                        await ws_manager.broadcast({
                            "type": "rex_browser_frame",
                            "step": step_num,
                            "url": url,
                            "action": action_text,
                            "screenshot": compressed,
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
            except Exception:
                pass

        agent = Agent(
            task=task,
            llm=_make_browser_llm(grok, model),
            browser_profile=browser_profile,
            register_new_step_callback=on_step,
            max_failures=3,
        )
        run_result = await asyncio.wait_for(agent.run(), timeout=180)
        raw = run_result.final_result() if hasattr(run_result, "final_result") else str(run_result)

        try:
            claim_result = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            claim_result = {"success": False, "message": raw[:500] if raw else "No result from browser agent"}

        claim_result["claim_method"] = claim_method

        new_status = "CLAIM_SUBMITTED" if claim_result.get("success") else "CLAIM_FAILED"
        await db.execute(
            "UPDATE rex_history SET status = ?, reason = ? WHERE id = ?",
            (new_status, claim_result.get("message", "")[:500], product_id),
        )
        await db.commit()

        await ws_manager.broadcast({
            "type": "rex_done",
            "product_id": product_id,
            "is_claim": True,
            "success": claim_result.get("success", False),
            "savings": savings if claim_result.get("success") else 0,
            "message": claim_result.get("message", ""),
        })

        if not cdp_url:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass

        return claim_result
    except asyncio.TimeoutError:
        logger.warning("Costco claim timed out for product %d", product_id)
        await progress("Price adjustment submission timed out.")
        return {"success": False, "message": "Timed out submitting price adjustment", "claim_method": claim_method}
    except Exception as exc:
        logger.error("Costco claim failed for product %d: %s", product_id, exc)
        await progress(f"Claim failed: {exc}")
        return {"success": False, "message": str(exc)[:500], "claim_method": claim_method}
    finally:
        if agent and not cdp_url:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass
        session_mgr.release()


# ═══════════════════════════════════════════════════════════════════
# PHASE 2: NEGOTIATION (Steps 10–19)
# ═══════════════════════════════════════════════════════════════════


# ── Step 12: Determine channel ────────────────────────────────────

def choose_channel(retailer: str, policy_db: dict) -> str:
    policy = _lookup_policy(retailer, policy_db)
    method = policy.get("method", "chat")
    if method == "chat" and policy.get("chat_url"):
        return "browser_use"
    if method == "form":
        return "form"
    return "voice"


# ── Step 13a: Rex Chat via Browser Use ────────────────────────────

NEGOTIATION_SCRIPT = """You are Rex, a customer-side price negotiation agent. \
Your goal is to secure a price adjustment of ${price_gap:.2f} for a recent purchase.

=== RETAILER POLICY ===
{policy_statement}
Policy status: {policy_status}
Tactic: {negotiation_tactic}
Citation: {citation}

=== ORDER FACTS ===
- Product    : {product_name}
- Retailer   : {retailer}
- Price paid : ${price_paid}
- Current price: ${current_price}
- Price drop : ${price_gap:.2f}
- Days since purchase: {days_since}
- Policy window: {window_days} days
- Order URL  : {order_url}

=== EXECUTION STEPS ===
1. Navigate to the retailer's live chat.
2. Greet the agent politely and identify yourself as a recent customer.
3. Explain the price drop: "I purchased {product_name} on {order_date} for \
${price_paid} and see it now listed at ${current_price}."
4. Apply the negotiation tactic above — use the exact language recommended.
5. If the first agent refuses, politely ask to escalate.
6. Accept store credit if a direct refund is refused.
7. Max {max_attempts} attempts before closing.
8. When done, return the FULL conversation transcript."""


async def negotiate_via_chat(
    product_id: int,
    retailer: str,
    price_paid: float,
    current_price: float,
    price_gap: float,
    order_url: str,
    policy_db: dict,
    session_mgr: BrowserSessionManager,
    ws_manager,
    grok: GrokPool,
    model: str,
    max_attempts: int = MAX_NEGOTIATION_ATTEMPTS,
    order_date: str = "",
    days_since: int = 0,
) -> str:
    """Browser Use opens retailer live chat and conducts negotiation."""
    await session_mgr.acquire()
    transcript = ""
    try:
        from browser_use import Agent
        from browser_use.browser.profile import BrowserProfile

        policy = _lookup_policy(retailer, policy_db)
        chat_url = policy.get("chat_url", "")

        browser_profile = BrowserProfile(headless=True)

        task = NEGOTIATION_SCRIPT.format(
            price_gap=price_gap,
            product_name=f"Product #{product_id}",
            retailer=retailer,
            price_paid=f"{price_paid:.2f}",
            current_price=f"{current_price:.2f}",
            order_url=order_url,
            max_attempts=max_attempts,
            order_date=order_date or "recently",
            days_since=days_since,
            window_days=policy.get("post_purchase_window_days", policy.get("window_days", 0)),
            policy_statement=policy.get("statement", "No formal price match policy."),
            policy_status=policy.get("status", "Unknown"),
            negotiation_tactic=policy.get("negotiation_tactic", "Be polite and firm. Ask for a price adjustment."),
            citation=policy.get("citation", ""),
        )

        await ws_manager.broadcast({
            "type": "rex_progress",
            "product_id": product_id,
            "message": f"Opening live chat with {retailer}...",
        })

        async def on_step(state_summary, agent_output, step_num):
            try:
                url = getattr(state_summary, "url", "") or ""
                action_text = _extract_action(agent_output)
                short = url.split("//")[-1][:60] if url else "navigating..."
                await ws_manager.broadcast({
                    "type": "rex_progress",
                    "product_id": product_id,
                    "message": f"Step {step_num}: {action_text or short}",
                })
                # Broadcast compressed screenshot
                raw_shot = getattr(state_summary, "screenshot", None)
                if raw_shot:
                    compressed = _compress_screenshot(raw_shot)
                    if compressed:
                        await ws_manager.broadcast({
                            "type": "rex_browser_frame",
                            "step": step_num,
                            "url": url,
                            "action": action_text,
                            "screenshot": compressed,
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
            except Exception:
                pass

        agent = Agent(
            task=f"Navigate to {chat_url} and then: {task}",
            llm=_make_browser_llm(grok, model),
            browser_profile=browser_profile,
            register_new_step_callback=on_step,
        )

        await ws_manager.broadcast({
            "type": "rex_progress",
            "product_id": product_id,
            "message": f"Presenting ${price_gap:.2f} evidence to {retailer} agent...",
        })

        result = await asyncio.wait_for(agent.run(), timeout=120)
        transcript = result.final_result() if hasattr(result, "final_result") else str(result)

        await ws_manager.broadcast({
            "type": "rex_progress",
            "product_id": product_id,
            "message": "Chat negotiation complete. Analyzing outcome...",
        })

        try:
            await agent.browser_session.stop()
        except Exception:
            pass
    except asyncio.TimeoutError:
        logger.warning("Chat negotiation timed out for product %d", product_id)
        transcript = "TIMEOUT: Chat session timed out after 120 seconds."
        await ws_manager.broadcast({
            "type": "rex_progress",
            "product_id": product_id,
            "message": "Chat timed out. May fall back to voice.",
        })
    except Exception as exc:
        logger.error("Chat negotiation failed for product %d: %s", product_id, exc)
        transcript = f"ERROR: Chat negotiation failed — {exc}"
    finally:
        session_mgr.release()

    return transcript


# ── Step 13b: Rex Voice via Vapi ──────────────────────────────────

async def negotiate_via_voice(
    product_id: int,
    retailer: str,
    price_paid: float,
    current_price: float,
    price_gap: float,
    bolna: VapiClient,
    retailer_phones: dict,
    ws_manager,
    policy_db: dict | None = None,
    order_date: str = "",
    days_since: int = 0,
    product_name: str = "",
) -> str:
    """Vapi initiates voice call and transcribes in real time."""
    phone = retailer_phones.get(retailer, "")
    if not phone:
        logger.error("No phone number for %s", retailer)
        return "ERROR: No phone number available for this retailer."
    phone = _normalize_phone(phone)
    if _is_toll_free(phone):
        logger.warning("Retailer %s has a toll-free number (%s) — Vapi cannot call toll-free numbers (SIP 403). Update RETAILER_PHONES in .env with a direct local number.", retailer, phone)
        return "ERROR: Retailer phone is a toll-free number. Vapi cannot call toll-free numbers via SIP. Update the number in RETAILER_PHONES."

    policy = _lookup_policy(retailer, policy_db or {})
    tactic = policy.get("negotiation_tactic", "")
    statement = policy.get("statement", "")
    window_days = policy.get("post_purchase_window_days", policy.get("window_days", 0))

    await ws_manager.broadcast({
        "type": "rex_progress",
        "product_id": product_id,
        "message": f"Initiating voice call to {retailer} | tactic: {policy.get('status', 'standard')}...",
    })

    call_id = await bolna.initiate_call(
        phone=phone,
        user_data={
            "product_id": product_id,
            "product_name": product_name or f"Product #{product_id}",
            "retailer": retailer,
            "price_paid": price_paid,
            "current_price": current_price,
            "price_gap": price_gap,
            "order_date": order_date,
            "days_since_purchase": days_since,
            "policy_window_days": window_days,
            "policy_statement": statement,
            "negotiation_tactic": tactic,
            "policy_status": policy.get("status", ""),
            "citation": policy.get("citation", ""),
        },
    )

    if not call_id:
        return "ERROR: Could not reach retailer by phone."

    await ws_manager.broadcast({
        "type": "rex_progress",
        "product_id": product_id,
        "message": "Voice call connected. Negotiating...",
    })

    # Poll for completion (call_id returned by Vapi)
    for _ in range(60):
        await asyncio.sleep(5)
        execution = await bolna.get_execution(call_id)
        call_status = execution.get("status", "")

        if call_status in TERMINAL_STATUSES:
            break

        transcript_chunk = extract_call_transcript(execution)
        if transcript_chunk:
            await ws_manager.broadcast({
                "type": "rex_progress",
                "product_id": product_id,
                "message": transcript_chunk[-2000:],
            })

    transcript = await bolna.get_transcript(call_id)

    await ws_manager.broadcast({
        "type": "rex_progress",
        "product_id": product_id,
        "message": "Voice call complete. Analyzing outcome...",
    })

    return transcript or "Voice call completed but no transcript available."


# ── Step 15: Grok parses outcome ─────────────────────────────────

OUTCOME_PROMPT = """You are a negotiation outcome analyzer. Read this transcript
and extract the result.

Return ONLY valid JSON:
{{
  "success": <true/false>,
  "savings": <dollar_amount_or_0>,
  "outcome_summary": "<1-2 sentence summary>",
  "next_steps": "<follow-up actions needed>"
}}

Transcript:
{transcript}"""


async def parse_outcome(
    transcript: str,
    grok: GrokPool,
    model: str,
) -> dict:
    """Grok reasoning extracts success/failure + savings from negotiation transcript."""
    prompt = OUTCOME_PROMPT.format(transcript=transcript[:8000])

    for attempt in range(2):
        try:
            resp = await grok.chat_completion(
                operation="rex.parse_outcome",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
            )
            raw = resp.choices[0].message.content.strip()
            raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            return json.loads(raw)
        except (json.JSONDecodeError, Exception) as exc:
            logger.warning("Grok outcome parsing attempt %d: %s", attempt + 1, exc)

    return {
        "success": False,
        "savings": 0,
        "outcome_summary": "Could not parse negotiation outcome",
        "next_steps": "Manual review recommended",
    }


# ── Steps 16-17: Update DB + broadcast rex_done ──────────────────

async def finalize_negotiation(
    product_id: int,
    outcome: dict,
    retailer: str,
    method: str,
    db,
    ws_manager,
):
    """Update rex_history status, write rex_outcomes, broadcast rex_done."""
    success = outcome.get("success", False)
    savings = outcome.get("savings", 0)
    summary = outcome.get("outcome_summary", "")

    # Step 16: update rex_history row
    new_status = "SUCCESS" if success else "FAILED"
    await db.execute(
        "UPDATE rex_history SET status = ?, savings = ?, reason = ? WHERE id = ?",
        (new_status, savings, summary, product_id),
    )

    # Write to rex_outcomes (feeds Scout's win probability)
    await db.execute(
        "INSERT INTO rex_outcomes (retailer, success, savings, method) VALUES (?, ?, ?, ?)",
        (retailer, success, savings, method),
    )
    await db.commit()

    # Step 17: broadcast rex_done
    await ws_manager.broadcast({
        "type": "rex_done",
        "product_id": product_id,
        "success": success,
        "savings": savings,
        "message": summary,
    })


# ── Main Phase 2 orchestrator ────────────────────────────────────

async def run_negotiation(
    product_id: int,
    retailer: str,
    price_paid: float,
    current_price: float,
    price_gap: float,
    order_url: str,
    firecrawl_pool: FirecrawlPool,
    grok_pool: GrokPool,
    model_reasoning: str,
    model_fast: str,
    policy_db: dict,
    session_mgr: BrowserSessionManager,
    bolna: VapiClient | None,
    retailer_phones: dict,
    db,
    ws_manager,
    max_attempts: int = MAX_NEGOTIATION_ATTEMPTS,
):
    """Full Phase 2 pipeline: channel select → negotiate → parse → persist → broadcast."""

    # Step 11: broadcast rex_start
    await db.execute(
        "UPDATE rex_history SET status = 'REX_ACTIVE' WHERE id = ?",
        (product_id,),
    )
    await db.commit()

    await ws_manager.broadcast({
        "type": "rex_start",
        "product_id": product_id,
    })

    # Fetch extra context from DB for richer negotiation prompts
    order_date = ""
    days_since = 0
    product_name = ""
    cursor = await db.execute(
        "SELECT product_name, timestamp FROM rex_history WHERE id = ?", (product_id,)
    )
    row = await cursor.fetchone()
    if row:
        product_name = row[0] or ""
        try:
            from datetime import datetime as _dt
            ts = _dt.fromisoformat(row[1].replace("Z", "+00:00"))
            order_date = ts.strftime("%Y-%m-%d")
            days_since = (datetime.now(timezone.utc) - ts).days
        except Exception:
            pass

    # Step 12: determine channel
    channel = choose_channel(retailer, policy_db)
    method = "chat"

    transcript = ""

    # Step 13a: try chat first
    if channel == "browser_use":
        transcript = await negotiate_via_chat(
            product_id, retailer, price_paid, current_price, price_gap,
            order_url, policy_db, session_mgr, ws_manager,
            grok_pool, model_fast, max_attempts,
            order_date=order_date, days_since=days_since,
        )
        method = "chat"

        # If chat failed/timed out, fall back to voice
        if transcript.startswith(("TIMEOUT:", "ERROR:")) and bolna and bolna.is_configured:
            await ws_manager.broadcast({
                "type": "rex_progress",
                "product_id": product_id,
                "message": "Chat unavailable. Falling back to voice call...",
            })
            transcript = await negotiate_via_voice(
                product_id, retailer, price_paid, current_price, price_gap,
                bolna, retailer_phones, ws_manager,
                policy_db=policy_db, order_date=order_date,
                days_since=days_since, product_name=product_name,
            )
            method = "voice"

    # Step 13b: voice directly
    elif channel == "voice" and bolna and bolna.is_configured:
        transcript = await negotiate_via_voice(
            product_id, retailer, price_paid, current_price, price_gap,
            bolna, retailer_phones, ws_manager,
            policy_db=policy_db, order_date=order_date,
            days_since=days_since, product_name=product_name,
        )
        method = "voice"
    else:
        transcript = "ERROR: No negotiation channel available for this retailer."

    # Handle total failure
    if transcript.startswith("ERROR:"):
        await finalize_negotiation(
            product_id,
            {"success": False, "savings": 0, "outcome_summary": transcript,
             "next_steps": "Try again later or contact retailer manually"},
            retailer, method, db, ws_manager,
        )
        return

    # Step 15: Grok parses outcome
    outcome = await parse_outcome(transcript, grok_pool, model_reasoning)

    # Steps 16-17: persist + broadcast
    await finalize_negotiation(product_id, outcome, retailer, method, db, ws_manager)


# ═══════════════════════════════════════════════════════════════════
# INTEL GATHERING — Google Maps → Browser-Use → Grok → Vapi
# ═══════════════════════════════════════════════════════════════════

INTEL_QUESTIONS_PROMPT = """You are an AI research assistant helping a user compare businesses/services.

USER QUERY: {user_query}

BUSINESS INFORMATION:
- Name: {business_name}
- Google Maps Rating: {rating}
- Phone numbers found: {all_phones}
- Email addresses found: {emails}
- Top Reviews: {reviews}
- Website Pricing: {pricing}
- Website Features: {features}
- Website Policies: {policies}
- Website Summary: {website_summary}

PHONE NUMBER SELECTION — CRITICAL:
We will call this business using a VoIP/SIP service that CANNOT reach US toll-free numbers.
US toll-free area codes are: 800, 888, 877, 866, 855, 844, 833, 822.
From the phone numbers listed above, you MUST select the best callable number:
1. PREFER a local/geographic number (area codes like 415, 212, 310, etc.) over toll-free.
2. If ONLY toll-free numbers are available, return the toll-free number anyway — the system will handle it.
3. Return the selected number in "best_phone".

Generate exactly 5 questions tailored to THIS specific business that the user should ask over the phone.
Base the questions on the user's query, the reviews sentiment, and the website info above.
The questions must cover these EXACT 5 categories (use these as JSON keys):
1. "price" — Ask about specific pricing directly relevant to the user's query
2. "availability" — Ask about current availability, open slots, move-in dates, timelines
3. "features" — Ask about specific features, amenities, or services most relevant to the user's goal
4. "policy" — Ask about cancellation, lease terms, refund policies, or guarantees
5. "contact" — Ask about scheduling a visit, tour, demo, or concrete next steps

Also generate a brief, polite "script_context" opening sentence the caller should use.
It should mention the business name, reference something positive (the rating or a specific review detail), and state the user's intent clearly.

Return ONLY valid JSON:
{{
  "business_name": "<confirmed business name>",
  "best_phone": "<the best callable phone number — prefer local over toll-free>",
  "questions": {{
    "price": "<tailored pricing question>",
    "availability": "<tailored availability question>",
    "features": "<tailored features question>",
    "policy": "<tailored policy question>",
    "contact": "<tailored contact/next-steps question>"
  }},
  "script_context": "<opening line for the phone call>"
}}"""

INTEL_CATEGORY_LABELS = {
    "price": "Pricing",
    "availability": "Availability",
    "features": "Features & Amenities",
    "policy": "Policies & Terms",
    "contact": "Next Steps",
}


def _clean_maps_url(maps_url: str) -> str:
    """Remove Google Maps data parameters that force the reviews tab (!9m1!1b1).

    When a URL contains !9m1!1b1 in the data= segment, Maps opens directly
    on the Reviews tab, hiding the phone/website from the left sidebar.
    Removing that segment opens the Overview tab instead.
    """
    import re as _re
    # Remove the reviews-tab segment from the data string
    cleaned = _re.sub(r"!9m1!1b1", "", maps_url)
    # Also strip any dangling empty segments (e.g. !16s...  after removal)
    cleaned = cleaned.rstrip("!")
    return cleaned


def _extract_emails_from_text(text: str) -> list[str]:
    """Regex-extract all distinct email addresses from any raw text string."""
    if not text:
        return []
    found = re.findall(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", text)
    seen: set = set()
    unique = []
    for e in found:
        e_low = e.lower()
        if e_low not in seen:
            seen.add(e_low)
            unique.append(e)
    return unique


def _recover_intel_from_history(agent) -> dict:
    """Recover business data from the agent's step history when final_result is empty.

    browser-use stores every extract/navigate action result in the step history,
    and the agent's memory field contains a running summary. This function mines
    both sources to reconstruct as much data as possible.
    """
    data: dict = {
        "business_name": "", "phone": "", "all_phones": [], "emails": [],
        "rating": "", "website_url": "", "reviews": [],
        "pricing": "", "features": "", "policies": "", "website_summary": "",
    }

    try:
        result = getattr(agent, "_result", None) or getattr(agent, "result", None)
        history = []
        if result:
            history = getattr(result, "history", None) or []
        if not history:
            history = getattr(agent, "history", None) or []
        if not history:
            return data

        memory_texts = []
        extract_texts = []
        for step in history:
            memory = getattr(step, "memory", None) or ""
            if memory:
                memory_texts.append(memory)
            action_results = getattr(step, "result", None) or []
            for ar in action_results:
                content = getattr(ar, "extracted_content", None)
                if content and isinstance(content, str):
                    extract_texts.append(content)

        all_texts = memory_texts + extract_texts
        if not all_texts:
            return data

        combined = "\n".join(all_texts)
        extract_combined = "\n".join(extract_texts)

        # --- Try JSON objects in extract results first ---
        for text_block in extract_texts:
            parsed = _parse_json_result(text_block, {})
            if parsed.get("business_name") and not data["business_name"]:
                for k in data:
                    if parsed.get(k) and not data.get(k):
                        data[k] = parsed[k]

        # --- Business name ---
        if not data["business_name"]:
            # Extract results: "**BUSINESS NAME**: L Seven" or "**Business Name:** Galvin"
            m = re.search(r"\*\*(?:BUSINESS\s*NAME|Business\s*Name)\*\*\s*[:=]\s*(.+?)(?:\n|$)", extract_combined)
            if m:
                data["business_name"] = m.group(1).strip().strip("*")
        if not data["business_name"]:
            # Memory: "name 'L Seven'" or "business_name='L Seven'"
            m = re.search(r"(?:business_?name|name)\s*[=:]\s*['\"]?([A-Z0-9][A-Za-z0-9 &'\-\.]+?)['\"]?\s*(?:[,;]|$|\s+rating|\s+Maps)", combined)
            if m:
                data["business_name"] = m.group(1).strip()

        # --- Rating ---
        if not data["rating"]:
            m = re.search(r"\*\*STAR\s*RATING\*\*\s*[:=]\s*(\d+\.?\d*)", extract_combined, re.I)
            if m:
                data["rating"] = m.group(1)
        if not data["rating"]:
            m = re.search(r"rating\s*[=:'\s]+(\d+\.\d+)", combined, re.I)
            if m:
                data["rating"] = m.group(1)

        # --- Website URL ---
        if not data["website_url"]:
            m = re.search(r"\*\*WEBSITE\s*URL\*\*\s*[:=]\s*(https?://[^\s,]+)", extract_combined, re.I)
            if not m:
                m = re.search(r"\*\*WEBSITE\s*URL\*\*\s*[:=]\s*(\S+\.(?:com|org|net|io)\S*)", extract_combined, re.I)
            if m:
                data["website_url"] = m.group(1).rstrip(".,)")
        if not data["website_url"]:
            m = re.search(r"website\s*[=:'\s]+(https?://[^\s,'\"]+|[a-z0-9]+\.(?:com|org|net|io)\S*)", combined, re.I)
            if m:
                url_candidate = m.group(1).rstrip(".,)'\"")
                if not url_candidate.startswith("http"):
                    url_candidate = "https://" + url_candidate
                data["website_url"] = url_candidate

        # --- Phone numbers (from everywhere) ---
        raw_phones = re.findall(r'(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}', combined)
        seen_phones: set = set()
        for rp in raw_phones:
            norm = _normalize_phone(rp.strip())
            if norm and norm not in seen_phones:
                data["all_phones"].append(rp.strip())
                seen_phones.add(norm)
        if data["all_phones"] and not data["phone"]:
            data["phone"] = data["all_phones"][0]

        # --- Emails ---
        data["emails"] = _extract_emails_from_text(combined)

        # --- Reviews (numbered blocks from extract results) ---
        review_pattern = re.findall(
            r'\d+\.\s+\*\*(.+?)\*\*.*?\n(.+?)(?=\n\d+\.\s+\*\*|\nNote:|\Z)',
            extract_combined, re.S,
        )
        if review_pattern:
            data["reviews"] = [
                f"{name.strip()}: {text.strip()}" for name, text in review_pattern[:10]
            ]

        # --- Pricing/features/policies/summary from markdown extracts ---
        # Pattern 1: "### Section" or "## Section" headers
        for field, patterns in [
            ("pricing", [
                r"(?:##?\s*Pricing|Pricing/Rates).*?\n(.*?)(?=\n##?|\Z)",
                r"\*\*Pricing[^*]*\*\*\s*[:=]?\s*(.+?)(?=\n\*\*|\n##|\Z)",
                r"(?:2B/?2B|2\s*bed|2\s*bedroom).*?(?:\$[\d,]+[^\n]*)",
            ]),
            ("features", [
                r"(?:##?\s*(?:Key\s+)?Features|Features/Amenities).*?\n(.*?)(?=\n##?|\Z)",
                r"\*\*(?:Key\s+)?Features[^*]*\*\*\s*\n(.*?)(?=\n\*\*|\n##|\Z)",
            ]),
            ("policies", [
                r"(?:##?\s*(?:Cancellation|Policies)).*?\n(.*?)(?=\n##?|\Z)",
                r"\*\*(?:Cancellation|Policies)[^*]*\*\*\s*[:=]?\s*(.+?)(?=\n\*\*|\n##|\Z)",
            ]),
            ("website_summary", [
                r"(?:##?\s*(?:\d[.\-]\s*)?Summary).*?\n(.*?)(?=\n##?|\Z)",
                r"\*\*Summary[^*]*\*\*\s*\n(.*?)(?=\n\*\*|\n##|\Z)",
            ]),
        ]:
            if not data[field]:
                for pat in patterns:
                    m = re.search(pat, extract_combined, re.I | re.S)
                    if m:
                        val = m.group(1).strip() if m.lastindex else m.group(0).strip()
                        if val and len(val) > 5:
                            data[field] = val
                            break

    except Exception as exc:
        logger.warning("Intel history recovery failed: %s", exc)

    if data["business_name"] or data["all_phones"]:
        logger.info(
            "Recovered from agent history: name=%s phones=%s emails=%s reviews=%d",
            data["business_name"], data["all_phones"], data["emails"], len(data["reviews"]),
        )
    return data


async def scrape_maps_and_website(
    maps_url: str,
    session_mgr: BrowserSessionManager,
    grok: GrokPool,
    model: str,
    ws_manager,
    session_id: int,
    idx: int,
    user_query: str = "",
) -> dict:
    """Use browser-use to scrape a Google Maps listing and its linked website.

    The session has a hard 2-minute wall-clock budget for Maps + website combined.
    If the agent times out, whatever data was collected in the step history is
    recovered and returned (partial is better than nothing).

    Returns a dict with: business_name, phone, all_phones, emails, rating,
    website_url, reviews, pricing, features, policies, website_summary.
    """
    maps_url = _clean_maps_url(maps_url)

    await session_mgr.acquire()
    agent = None
    agent2 = None
    try:
        from browser_use import Agent
        from browser_use.browser.profile import BrowserProfile

        # Each intel agent gets its OWN browser profile directory to avoid
        # contention when multiple agents launch in parallel. Sharing a single
        # CDP port or profile dir causes BrowserStartEvent timeouts.
        profile_dir = _profile_dir(f"intel_{idx}")
        browser_profile = BrowserProfile(
            headless=False,
            user_data_dir=profile_dir,
        )

        # ── Phase 1: Google Maps ──────────────────────────────────────
        await ws_manager.broadcast({
            "type": "intel_scraping",
            "session_id": session_id,
            "idx": idx,
            "phase": "maps",
            "status": "running",
            "message": "Opening Google Maps listing...",
        })

        query_context = (
            f"\nCONTEXT — what the user is trying to research: {user_query}\n"
            f"Keep this goal in mind when identifying the most relevant phone numbers,\n"
            f"emails, and review snippets to extract.\n"
        ) if user_query else ""

        maps_task = f"""Navigate to this Google Maps URL: {maps_url}
{query_context}
=== YOUR ONLY JOB ===
Extract key contact + social proof data from this Maps listing and, if a website link exists, from the business website too.
You have a STRICT TIME BUDGET — move fast, do not linger on any single step.

=== STEP 1: OVERVIEW TAB ===
- After navigating, make sure you are on the Overview tab (not Reviews/Photos).
  If you land on Reviews, click "Overview" or the business name to get back.
- Use the extract tool to pull data from the left sidebar:
  1. BUSINESS NAME (large heading at top)
  2. STAR RATING (numeric, e.g. "4.2")
  3. ALL PHONE NUMBERS visible (phone icon rows). There may be multiple.
  4. WEBSITE URL (globe icon row) — copy the full URL exactly.
  5. Any EMAIL addresses visible in the sidebar.

=== STEP 2: "ABOUT" TAB ===
- Click the "About" tab if it exists.
- Extract any additional phone numbers, email addresses, or contact info shown there.
- Do NOT linger — 1 quick scan is enough.

=== STEP 3: TOP 10 REVIEWS ===
Google Maps has tab buttons at the top of the left panel: Overview | Reviews | About | Photos.
- Click the "Reviews" TAB BUTTON (the tab labeled "Reviews" next to "Overview" and "About").
- NEVER click "Write a review" — that opens a login page and is WRONG.
- The Reviews tab is a clickable TAB at the top, with role=tab and aria-label containing "Reviews".
  Look for it near the About tab you already clicked.
- After clicking the Reviews tab, use the extract tool to read the first 10 visible review texts.
- If reviews are not accessible, return an empty array — that is fine.

=== STEP 4: BUSINESS WEBSITE (if a website URL was found) ===
- Open the website URL in a NEW TAB (use navigate with new_tab: true).
- Your goal: find ALL contact info relevant to the user's research:
  a. Every PHONE NUMBER in the header, footer, Contact page, About page.
  b. Every EMAIL ADDRESS (contact@..., info@..., hello@..., etc.) in the same places.
  c. Pricing/rates relevant to: {user_query or "what this business offers"}
  d. Key features or services offered.
  e. Cancellation/refund/lease policies.
  f. A 2-3 sentence plain-English summary of the business.
- Check the Contact or About page if the homepage doesn't show contact details.
- Do NOT fill any forms. Do NOT sign up for anything.

=== OUTPUT — ABSOLUTELY CRITICAL ===
When calling done(), you MUST pass the full JSON string as the text parameter.
Do NOT call done(text: "") — that loses all your work.
Copy the complete JSON from your memory into the done() text field.

Return ONLY the JSON object below. No markdown fences, no explanation.
If a field is not found, use an empty string "" or empty array [].
"phone" = the FIRST phone found. "all_phones" = EVERY distinct phone found across Maps + website.
"emails" = EVERY distinct email found across Maps + website.
"reviews" = array of up to 10 review text strings.

{{
  "business_name": "<exact name>",
  "phone": "<primary phone or empty string>",
  "all_phones": ["<phone 1>", "<phone 2>"],
  "emails": ["<email 1>", "<email 2>"],
  "rating": "<numeric rating e.g. 4.2, or empty string>",
  "website_url": "<full URL or empty string>",
  "reviews": ["<review 1 text>", "<review 2 text>", "...up to 10"],
  "pricing": "<pricing info or 'Not found'>",
  "features": "<features/amenities or 'Not found'>",
  "policies": "<policies/terms or 'Not found'>",
  "website_summary": "<2-3 sentence summary or empty string>"
}}

REMINDER: done(text=<THE FULL JSON STRING>) — NOT done(text="")."""

        agent = Agent(
            task=maps_task,
            llm=_make_browser_llm(grok, model),
            browser_profile=browser_profile,
            max_failures=3,
        )

        # Hard 2-minute wall-clock budget for the entire Maps + website session
        maps_raw = ""
        try:
            maps_result = await asyncio.wait_for(agent.run(), timeout=120)
            raw = maps_result.final_result() if hasattr(maps_result, "final_result") else str(maps_result)
            maps_raw = raw or ""  # final_result() often returns None
        except asyncio.TimeoutError:
            logger.warning("Maps+website agent timed out at 120s for idx=%d — recovering partial data", idx)
            await ws_manager.broadcast({
                "type": "intel_scraping",
                "session_id": session_id,
                "idx": idx,
                "phase": "maps",
                "status": "running",
                "message": "2-min timeout reached — using data collected so far...",
            })
        finally:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass

        # Parse the combined JSON output (Maps + website in one agent)
        defaults = {
            "business_name": "", "phone": "", "all_phones": [], "emails": [],
            "rating": "", "website_url": "", "reviews": [],
            "pricing": "", "features": "", "policies": "", "website_summary": "",
        }
        combined_data = _parse_json_result(maps_raw, defaults)

        # Fallback: if JSON parse failed, regex-extract partial data
        if not combined_data.get("business_name") and maps_raw:
            combined_data = _rescue_maps_data(maps_raw, defaults)

        # If final_result was empty (common: agent calls done("") or times out),
        # mine the step history for everything the agent DID collect.
        if not combined_data.get("business_name") and not combined_data.get("all_phones"):
            recovered = _recover_intel_from_history(agent)
            if recovered.get("business_name") or recovered.get("all_phones"):
                for k, v in recovered.items():
                    if v and not combined_data.get(k):
                        combined_data[k] = v

        # Ensure all_phones is populated even if only "phone" was filled
        all_phones = combined_data.get("all_phones") or []
        primary = combined_data.get("phone", "")
        if primary and primary not in all_phones:
            all_phones.insert(0, primary)

        # Regex fallback: scrape phones from raw output missed by the agent
        seen_phones = set(_normalize_phone(p) for p in all_phones if _normalize_phone(p))
        for rp in re.findall(r'(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}', maps_raw):
            norm = _normalize_phone(rp.strip())
            if norm and norm not in seen_phones:
                all_phones.append(rp.strip())
                seen_phones.add(norm)

        combined_data["all_phones"] = all_phones

        # Email fallback: scrape emails from raw output missed by the agent
        emails = combined_data.get("emails") or []
        seen_emails = {e.lower() for e in emails}
        for e in _extract_emails_from_text(maps_raw):
            if e.lower() not in seen_emails:
                emails.append(e)
                seen_emails.add(e.lower())
        combined_data["emails"] = emails

        logger.info(
            "Intel idx=%d | %s | phones=%s | emails=%s | reviews=%d",
            idx,
            combined_data.get("business_name", "?"),
            all_phones,
            emails,
            len(combined_data.get("reviews") or []),
        )

        # ── If the agent did NOT scrape the website (timed out or skipped), do a
        #    fast dedicated website pass (max 60s) only if we have a URL and no
        #    pricing/features data yet.
        website_url = combined_data.get("website_url", "")
        needs_website = (
            website_url
            and not combined_data.get("pricing")
            and not combined_data.get("features")
            and not combined_data.get("website_summary")
        )

        if needs_website:
            await ws_manager.broadcast({
                "type": "intel_scraping",
                "session_id": session_id,
                "idx": idx,
                "phase": "website",
                "status": "running",
                "message": f"Scraping website: {website_url[:60]}...",
            })

            website_task = f"""Navigate to: {website_url}

The user is researching: {user_query or "this business"}

Your goal is to collect contact info and service details QUICKLY. You have at most 60 seconds.

1. Find ALL phone numbers — check header, footer, Contact page, About page.
2. Find ALL email addresses — same places (info@, contact@, hello@, support@, etc.).
3. Find pricing/rates relevant to "{user_query or "what this business offers"}".
4. Note key features or services.
5. Note cancellation/refund/lease policies.
6. Write a 2-3 sentence plain-English summary.

Do NOT fill forms. Do NOT sign up for anything.
Move fast — check Contact/About pages but do not explore every sub-page.

Return ONLY valid JSON:
{{
  "pricing": "<pricing found or 'Not found'>",
  "features": "<features found or 'Not found'>",
  "policies": "<policies found or 'Not found'>",
  "website_summary": "<2-3 sentence summary>",
  "phone_numbers": ["<phone 1>", "<phone 2>"],
  "emails": ["<email 1>", "<email 2>"]
}}"""

            try:
                website_profile = BrowserProfile(
                    headless=False,
                    user_data_dir=_profile_dir(f"intel_{idx}_web"),
                )
                agent2 = Agent(
                    task=website_task,
                    llm=_make_browser_llm(grok, model),
                    browser_profile=website_profile,
                    max_failures=2,
                )
                website_result = await asyncio.wait_for(agent2.run(), timeout=60)
                raw_web = website_result.final_result() if hasattr(website_result, "final_result") else str(website_result)
                website_raw = raw_web or ""
                website_defaults = {"pricing": "", "features": "", "policies": "", "website_summary": "", "phone_numbers": [], "emails": []}
                website_data = _parse_json_result(website_raw, website_defaults)

                # Merge website phones
                seen_phones2 = set(_normalize_phone(p) for p in combined_data["all_phones"] if _normalize_phone(p))
                for wp in (website_data.pop("phone_numbers", None) or []):
                    norm = _normalize_phone(wp)
                    if norm and norm not in seen_phones2:
                        combined_data["all_phones"].append(wp)
                        seen_phones2.add(norm)
                for rp in re.findall(r'(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}', website_raw):
                    norm = _normalize_phone(rp.strip())
                    if norm and norm not in seen_phones2:
                        combined_data["all_phones"].append(rp.strip())
                        seen_phones2.add(norm)

                # Merge website emails
                seen_emails2 = {e.lower() for e in combined_data["emails"]}
                for we in (website_data.pop("emails", None) or []):
                    if we.lower() not in seen_emails2:
                        combined_data["emails"].append(we)
                        seen_emails2.add(we.lower())
                for we in _extract_emails_from_text(website_raw):
                    if we.lower() not in seen_emails2:
                        combined_data["emails"].append(we)
                        seen_emails2.add(we.lower())

                # Merge website content fields
                for field in ("pricing", "features", "policies", "website_summary"):
                    if not combined_data.get(field) and website_data.get(field):
                        combined_data[field] = website_data[field]
            except (asyncio.TimeoutError, Exception) as exc:
                logger.warning("Website fallback scrape for idx=%d failed/timed out: %s", idx, exc)
            finally:
                if agent2:
                    try:
                        await agent2.browser_session.stop()
                    except Exception:
                        pass

            await ws_manager.broadcast({
                "type": "intel_scraping",
                "session_id": session_id,
                "idx": idx,
                "phase": "website",
                "status": "done",
                "message": f"Website data collected from {website_url[:60]}",
            })

        await ws_manager.broadcast({
            "type": "intel_scraping",
            "session_id": session_id,
            "idx": idx,
            "phase": "maps",
            "status": "done",
            "business_name": combined_data.get("business_name", ""),
            "phone": combined_data.get("phone", "") or (combined_data["all_phones"][0] if combined_data["all_phones"] else ""),
            "rating": combined_data.get("rating", ""),
            "message": (
                f"Collected {combined_data.get('business_name', 'business')} — "
                f"{len(combined_data['all_phones'])} phone(s), "
                f"{len(combined_data['emails'])} email(s), "
                f"{len(combined_data.get('reviews') or [])} reviews"
            ),
        })

        return {**combined_data, "maps_url": maps_url}

    except Exception as exc:
        logger.error("scrape_maps_and_website failed for %s: %s", maps_url, exc)
        await ws_manager.broadcast({
            "type": "intel_scraping",
            "session_id": session_id,
            "idx": idx,
            "phase": "error",
            "status": "error",
            "message": f"Scraping failed: {exc}",
        })
        return {
            "business_name": f"Business #{idx + 1}", "phone": "", "all_phones": [],
            "emails": [], "rating": "", "website_url": "", "reviews": [],
            "pricing": "", "features": "", "policies": "", "website_summary": "",
            "maps_url": maps_url,
        }
    finally:
        # Browser sessions are already stopped inside the inner try/finally
        # blocks above; this is a safety net.
        if agent:
            try:
                await agent.browser_session.stop()
            except Exception:
                pass
        if agent2:
            try:
                await agent2.browser_session.stop()
            except Exception:
                pass
        session_mgr.release()


def _parse_json_result(raw: str, defaults: dict) -> dict:
    """Robustly extract JSON from browser-use output that may contain extra text."""
    if not raw:
        return dict(defaults)
    try:
        cleaned = raw.strip()
        cleaned = cleaned.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        # Strip trailing non-JSON text (e.g. "Attachments: ...")
        brace_start = cleaned.find("{")
        if brace_start == -1:
            return dict(defaults)
        depth = 0
        end_idx = brace_start
        for i in range(brace_start, len(cleaned)):
            if cleaned[i] == "{":
                depth += 1
            elif cleaned[i] == "}":
                depth -= 1
                if depth == 0:
                    end_idx = i + 1
                    break
        return {**defaults, **json.loads(cleaned[brace_start:end_idx])}
    except Exception:
        return dict(defaults)


def _normalize_phone(phone: str) -> str:
    """Normalize any phone number string to E.164 format (+1XXXXXXXXXX for US numbers).

    Vapi requires E.164. Google Maps returns numbers like:
      "(844) 584-0624"  →  "+18445840624"
      "+1 844-584-0624" →  "+18445840624"
      "844.584.0624"    →  "+18445840624"
    Returns empty string if the number can't be normalized.
    """
    if not phone:
        return ""
    # Strip everything except digits and leading +
    digits_only = re.sub(r"[^\d+]", "", phone)
    # If it already starts with +, keep as-is but validate length
    if digits_only.startswith("+"):
        # Remove the + for length check
        num = digits_only[1:]
        if len(num) >= 10:
            return digits_only  # Already E.164
    else:
        num = digits_only
    # US/Canada 10-digit → add +1
    if len(num) == 10:
        return f"+1{num}"
    # 11-digit starting with 1 → add +
    if len(num) == 11 and num.startswith("1"):
        return f"+{num}"
    # International numbers with enough digits
    if len(num) >= 10:
        return f"+{num}"
    # Too short — can't normalize
    logger.warning("Cannot normalize phone number: %s", phone)
    return ""


# US toll-free prefixes — these numbers block VoIP/SIP outbound calls (SIP 403).
# Vapi/Twilio cannot reliably reach them; skip and surface a clear status instead.
_US_TOLLFREE_PREFIXES = frozenset({"800", "888", "877", "866", "855", "844", "833", "822"})


def _is_toll_free(e164: str) -> bool:
    """Return True if the E.164 number is a US toll-free number (+1 8XX XXXXXXX)."""
    if not e164.startswith("+1") or len(e164) != 12:
        return False
    area_code = e164[2:5]
    return area_code in _US_TOLLFREE_PREFIXES


def _rescue_maps_data(raw: str, defaults: dict) -> dict:
    """Last-resort regex extraction when browser-use returned explanatory text instead of JSON.

    Handles patterns like:
      business_name='L Seven', phone='(844) 584-0624', rating='3.7', website='https://...'
    or free-form text like:
      "for L Seven: business name ... phone (844) 584-0624 ... rating 3.7 ... website https://..."
    """
    result = dict(defaults)
    try:
        # business_name — key=value style first
        m = re.search(r"business[_\s]?name['\"]?\s*[:=]\s*['\"]([^'\"]+)['\"]", raw, re.I)
        if m:
            result["business_name"] = m.group(1).strip()
        else:
            # Free text: "for <BusinessName>:" or "listing for <Name> —" or "Name: <Name>"
            m = re.search(r"(?:listing for|for)\s+([A-Z][A-Za-z0-9 &\-'\.]+?)(?:\s*[:—]|\s+successfully|\s+business)", raw)
            if not m:
                m = re.search(r"(?:Name|Business)[:\s]+([A-Z][A-Za-z0-9 &\-'\.]+?)(?:\s*[,\n]|$)", raw, re.M)
            if m:
                result["business_name"] = m.group(1).strip()

        # phone — key=value style first, then bare phone number pattern
        m = re.search(r"phone['\"]?\s*[:=]\s*['\"]([^'\"]+)['\"]", raw, re.I)
        if m:
            result["phone"] = m.group(1).strip()
        else:
            m = re.search(r"(?:phone|tel|call)[^\d]*(\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4})", raw, re.I)
            if not m:
                m = re.search(r"\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}", raw)
            if m:
                result["phone"] = m.group(m.lastindex or 0).strip()

        # rating
        m = re.search(r"rating['\"]?\s*[:=]\s*['\"]?([\d.]+)['\"]?", raw, re.I)
        if m:
            result["rating"] = m.group(1).strip()

        # website_url — key=value style first
        m = re.search(r"website[_\s]?url['\"]?\s*[:=]\s*['\"]?(https?://[^\s'\">,]+)", raw, re.I)
        if not m:
            m = re.search(r"website['\"]?\s*[:=]\s*['\"]?(https?://[^\s'\">,]+)", raw, re.I)
        if not m:
            # Any bare https:// URL that looks like a business site (not google/maps)
            m = re.search(r"(https?://(?!(?:www\.)?(?:google|maps|goo\.gl))[^\s'\">,]+)", raw, re.I)
        if m:
            result["website_url"] = m.group(1).strip().rstrip(".,)")
    except Exception:
        pass
    return result


async def generate_intel_questions(
    business_info: dict,
    user_query: str,
    grok: GrokPool,
    model: str,
) -> dict:
    """Use Grok to generate 5 category-keyed questions and select the best callable phone."""
    # Up to 10 reviews passed to Grok for richer context
    reviews_text = "\n".join(
        f"  - {r}" for r in (business_info.get("reviews") or [])[:10]
    ) or "  (no reviews available)"

    all_phones = business_info.get("all_phones") or []
    primary = business_info.get("phone", "")
    if primary and primary not in all_phones:
        all_phones.insert(0, primary)
    phones_display = ", ".join(all_phones) if all_phones else "(none found)"

    emails = business_info.get("emails") or []
    emails_display = ", ".join(emails) if emails else "(none found)"

    prompt = INTEL_QUESTIONS_PROMPT.format(
        user_query=user_query,
        business_name=business_info.get("business_name", "Unknown"),
        rating=business_info.get("rating", "N/A"),
        all_phones=phones_display,
        emails=emails_display,
        reviews=reviews_text,
        pricing=business_info.get("pricing", "Not available"),
        features=business_info.get("features", "Not available"),
        policies=business_info.get("policies", "Not available"),
        website_summary=business_info.get("website_summary", "Not available"),
    )

    for attempt in range(2):
        try:
            resp = await grok.chat_completion(
                operation="rex.intel_questions",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
            )
            raw = resp.choices[0].message.content.strip()
            parsed = _parse_json_result(raw, {})
            questions = parsed.get("questions", {})
            for key in ("price", "availability", "features", "policy", "contact"):
                if key not in questions:
                    questions[key] = f"Could you tell me about your {key}?"

            best_phone = (parsed.get("best_phone") or "").strip()
            if not best_phone:
                best_phone = primary

            return {
                "business_name": parsed.get("business_name", business_info.get("business_name", "")),
                "best_phone": best_phone,
                "all_phones": all_phones,
                "emails": emails,
                "questions": questions,
                "script_context": parsed.get("script_context", ""),
            }
        except Exception as exc:
            logger.warning("generate_intel_questions attempt %d: %s", attempt + 1, exc)

    return {
        "business_name": business_info.get("business_name", "Unknown"),
        "best_phone": primary,
        "all_phones": all_phones,
        "emails": emails,
        "questions": {k: f"Could you tell me about your {k}?" for k in ("price", "availability", "features", "policy", "contact")},
        "script_context": "",
    }


async def _handle_intel_target(
    session_id: int,
    idx: int,
    maps_url: str,
    user_query: str,
    user_name: str,
    user_phone: str,
    session_mgr: BrowserSessionManager,
    grok: GrokPool,
    model_fast: str,
    model_reasoning: str,
    bolna: VapiClient,
    db,
    ws_manager,
    test_phone_override: str = "",
) -> dict:
    """Full pipeline for one Google Maps link: scrape → questions → call."""
    # Step 1: Browser-use scrapes Maps + website
    business_info = await scrape_maps_and_website(
        maps_url, session_mgr, grok, model_fast, ws_manager, session_id, idx,
        user_query=user_query,
    )

    # Step 2: Grok generates tailored questions + selects best callable phone
    qdata = await generate_intel_questions(business_info, user_query, grok, model_reasoning)
    business_name = qdata["business_name"] or business_info.get("business_name", f"Business #{idx + 1}")
    questions_dict = qdata["questions"]
    script_context = qdata["script_context"]

    # Use Grok's selected best phone (prefers local over toll-free)
    best_phone_raw = qdata.get("best_phone", "") or business_info.get("phone", "")
    phone = _normalize_phone(best_phone_raw)

    # If Grok's pick is still toll-free, try to find a non-toll-free from all_phones
    if _is_toll_free(phone):
        for alt in qdata.get("all_phones", []):
            alt_norm = _normalize_phone(alt)
            if alt_norm and not _is_toll_free(alt_norm):
                logger.info(
                    "Grok picked toll-free %s but local alternative %s available — switching",
                    phone, alt_norm,
                )
                phone = alt_norm
                break

    all_phones_normalized = [_normalize_phone(p) for p in qdata.get("all_phones", []) if _normalize_phone(p)]

    logger.info(
        "Phone selection for %s: grok_best=%s → normalized=%s | toll_free=%s | all_phones=%s",
        business_name, best_phone_raw, phone, _is_toll_free(phone) if phone else "N/A", all_phones_normalized,
    )

    emails = qdata.get("emails") or business_info.get("emails") or []

    await ws_manager.broadcast({
        "type": "intel_questions_ready",
        "session_id": session_id,
        "idx": idx,
        "business_name": business_name,
        "phone": phone,
        "all_phones": all_phones_normalized,
        "emails": emails,
        "questions": questions_dict,
        "script_context": script_context,
    })
    question_texts = list(questions_dict.values())

    if not phone:
        logger.warning("No phone number found for %s — skipping call", business_name)
        no_phone_answers = {q: "No phone number available" for q in question_texts}
        await ws_manager.broadcast({
            "type": "batch_call_done",
            "batch_id": session_id,
            "target_name": business_name,
            "call_id": None,
            "status": "NO_PHONE",
            "ended_reason": "no_phone",
            "fault_class": "unknown",
            "transcript": "",
            "answers": no_phone_answers,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        return {
            "target_name": business_name,
            "phone": "",
            "maps_url": maps_url,
            "business_info": business_info,
            "questions": questions_dict,
            "call_id": None,
            "status": "NO_PHONE",
            "transcript": "",
            "answers": no_phone_answers,
        }

    if _is_toll_free(phone):
        logger.warning(
            "Toll-free number detected for %s (%s) — Vapi/SIP cannot call toll-free numbers "
            "(SIP 403). Skipping call.",
            business_name, phone,
        )
        tf_answers = {q: "Toll-free number — cannot call via VoIP" for q in question_texts}
        await ws_manager.broadcast({
            "type": "batch_call_done",
            "batch_id": session_id,
            "target_name": business_name,
            "call_id": None,
            "status": "TOLL_FREE_SKIPPED",
            "ended_reason": "toll_free_number",
            "fault_class": "sip_fault",
            "transcript": "",
            "answers": tf_answers,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        return {
            "target_name": business_name,
            "phone": phone,
            "maps_url": maps_url,
            "business_info": business_info,
            "questions": questions_dict,
            "call_id": None,
            "status": "TOLL_FREE_SKIPPED",
            "transcript": "",
            "answers": tf_answers,
        }

    target = {
        "name": business_name,
        "phone": phone,
        "user_name": user_name,
        "user_phone": user_phone,
        "website": business_info.get("website_url", ""),
        "intro_context": script_context,
    }

    call_result = await _handle_single_call(
        batch_id=session_id,
        target=target,
        item=user_query,
        questions=question_texts,
        bolna=bolna,
        grok=grok,
        model=model_reasoning,
        db=db,
        ws_manager=ws_manager,
        test_phone_override=test_phone_override,
    )

    # Remap flat question answers back to category keys
    category_answers = {}
    for cat_key, q_text in questions_dict.items():
        category_answers[cat_key] = call_result.get("answers", {}).get(q_text, "No answer found")

    return {
        "target_name": business_name,
        "phone": phone,
        "all_phones": all_phones_normalized,
        "maps_url": maps_url,
        "business_info": business_info,
        "questions": questions_dict,
        "call_id": call_result.get("call_id"),
        "status": call_result.get("status", "FAILED"),
        "transcript": call_result.get("transcript", ""),
        "answers": category_answers,
    }


async def run_intel_gather(
    session_id: int,
    query: str,
    maps_links: list[str],
    user_name: str,
    user_phone: str,
    session_mgr: BrowserSessionManager,
    grok: GrokPool,
    model_fast: str,
    model_reasoning: str,
    bolna: VapiClient,
    db,
    ws_manager,
    test_phone_override: str = "",
) -> None:
    """Orchestrate the full Intel Gathering pipeline for all Maps links."""
    now = datetime.now(timezone.utc).isoformat()

    await ws_manager.broadcast({
        "type": "intel_gather_started",
        "session_id": session_id,
        "query": query,
        "total": len(maps_links),
        "maps_links": maps_links,
        "timestamp": now,
    })

    # Process targets SEQUENTIALLY — launching multiple browser-use agents in
    # parallel causes BrowserStartEvent port contention, CDP connection refused,
    # and 30s launch timeouts. Sequential processing is slower but reliable;
    # each agent gets exclusive access to a clean browser.
    clean_results = []
    for i, url in enumerate(maps_links):
        try:
            r = await _handle_intel_target(
                session_id=session_id,
                idx=i,
                maps_url=url,
                user_query=query,
                user_name=user_name,
                user_phone=user_phone,
                session_mgr=session_mgr,
                grok=grok,
                model_fast=model_fast,
                model_reasoning=model_reasoning,
                bolna=bolna,
                db=db,
                ws_manager=ws_manager,
                test_phone_override=test_phone_override,
            )
            clean_results.append(r)
        except Exception as exc:
            logger.error("Intel target %d failed: %s", i, exc, exc_info=True)
            clean_results.append({
                "target_name": f"Business #{i + 1}",
                "phone": "",
                "maps_url": url,
                "status": "FAILED",
                "transcript": "",
                "questions": {},
                "answers": {},
            })

    # Persist results
    await db.execute(
        "UPDATE intel_gather_sessions SET status = 'COMPLETE', results = ? WHERE id = ?",
        (json.dumps(clean_results, default=str), session_id),
    )
    await db.commit()

    # Build category questions map for comparison table
    category_questions = {}
    for r in clean_results:
        qs = r.get("questions", {})
        for cat_key, q_text in qs.items():
            if cat_key not in category_questions:
                category_questions[cat_key] = q_text

    await ws_manager.broadcast({
        "type": "intel_complete",
        "session_id": session_id,
        "query": query,
        "category_questions": category_questions,
        "results": clean_results,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })


# ═══════════════════════════════════════════════════════════════════
# BATCH VOICE INTELLIGENCE GATHERING (legacy — direct questions + targets)
# ═══════════════════════════════════════════════════════════════════

CALL_ANSWERS_PROMPT = """You are analyzing a phone call transcript. Extract answers to each question asked.

Questions:
{questions}

Transcript:
{transcript}

Return ONLY valid JSON where each key is the EXACT question text and the value is a concise answer string.
Use "No answer found" for any question that was not addressed in the call.

Example format:
{{
  "What is the monthly rent?": "$2,400/month",
  "Are utilities included?": "Water and trash included, tenant pays electric"
}}"""


async def parse_call_answers(
    transcript: str,
    questions: list[str],
    item: str,
    grok: GrokPool,
    model: str,
) -> dict:
    """Extract structured answers from a voice call transcript using Grok."""
    questions_str = "\n".join(f"- {q}" for q in questions)
    prompt = CALL_ANSWERS_PROMPT.format(
        questions=questions_str,
        transcript=transcript[:6000],
    )

    for attempt in range(2):
        try:
            resp = await grok.chat_completion(
                operation="rex.batch_parse",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
            )
            raw = resp.choices[0].message.content.strip()
            raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            parsed = json.loads(raw)
            # Ensure every question has an answer key
            return {q: parsed.get(q, "No answer found") for q in questions}
        except Exception as exc:
            logger.warning("parse_call_answers attempt %d: %s", attempt + 1, exc)

    return {q: "Could not parse" for q in questions}


async def _handle_single_call(
    batch_id: int,
    target: dict,
    item: str,
    questions: list[str],
    bolna: VapiClient,
    grok: GrokPool,
    model: str,
    db,
    ws_manager,
    test_phone_override: str = "",
) -> dict:
    """Handle one Vapi call end-to-end: initiate → poll → parse → broadcast."""
    target_name = target["name"]
    phone = target["phone"]
    if test_phone_override:
        logger.warning("TEST_PHONE_OVERRIDE active — dialling %s instead of %s", test_phone_override, phone)
        phone = test_phone_override
    now = datetime.now(timezone.utc).isoformat()
    questions_str = "\n".join(f"- {q}" for q in questions)

    user_data = {
        "business_name": target_name,
        "user_name": target.get("user_name", "our customer"),
        "user_phone": target.get("user_phone", ""),
        "item_name": item,
        "questions_to_ask": questions_str,
        "website_name": target.get("website", "your listing"),
        "subject": item,
    }

    call_id = await bolna.initiate_call(phone=phone, user_data=user_data)

    if not call_id:
        await ws_manager.broadcast({
            "type": "batch_call_done",
            "batch_id": batch_id,
            "target_name": target_name,
            "call_id": None,
            "status": "FAILED",
            "transcript": "",
            "answers": {q: "Call failed" for q in questions},
            "timestamp": now,
        })
        return {
            "target_name": target_name,
            "phone": phone,
            "call_id": None,
            "status": "FAILED",
            "transcript": "",
            "answers": {q: "Call failed" for q in questions},
        }

    await ws_manager.broadcast({
        "type": "batch_call_started",
        "batch_id": batch_id,
        "target_name": target_name,
        "phone": phone,
        "call_id": call_id,
        "timestamp": now,
    })

    # Poll until call completes.
    # Use 10s base interval to stay within Vapi's rate limits.
    # On 429 responses back off using Retry-After header (min 15s).
    final_status = "FAILED"
    ended_reason = ""
    poll_interval = 10  # seconds between polls
    consecutive_errors = 0
    for _ in range(60):  # max ~10 minutes (60 × 10s)
        await asyncio.sleep(poll_interval)
        execution_data = await bolna.get_execution(call_id)
        call_status = execution_data.get("status", "")

        if call_status == "rate_limited":
            retry_after = execution_data.get("retry_after", 15)
            poll_interval = max(poll_interval, retry_after + 2)
            logger.info("Rate limited — next poll in %ds", poll_interval)
            continue

        # Reset interval once we get a clean response
        if call_status not in ("", "error"):
            poll_interval = 10
            consecutive_errors = 0
        else:
            consecutive_errors += 1
            if consecutive_errors >= 5:
                logger.error("5 consecutive poll errors — aborting polling for call %s", call_id)
                break

        transcript_chunk = extract_call_transcript(execution_data)
        if transcript_chunk:
            await ws_manager.broadcast({
                "type": "batch_call_progress",
                "batch_id": batch_id,
                "target_name": target_name,
                "call_id": call_id,
                "transcript_chunk": transcript_chunk[-4000:],
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })

        if call_status in TERMINAL_STATUSES:
            ended_reason = execution_data.get("endedReason", "")
            final_status = call_status.upper().replace("-", "_")
            break

    # Wait a moment for Vapi to finalize the transcript after the call ends,
    # then retry up to 3 times with 5s gaps (transcript can lag by a few seconds).
    await asyncio.sleep(5)
    final_transcript = ""
    for attempt in range(3):
        final_transcript = await bolna.get_transcript(call_id) or ""
        if final_transcript:
            break
        if attempt < 2:
            logger.info("Transcript not ready yet for %s — retrying in 5s (attempt %d/3)", call_id[:12], attempt + 1)
            await asyncio.sleep(5)

    # Parse answers with Grok
    answers = await parse_call_answers(final_transcript, questions, item, grok, model)

    result = {
        "target_name": target_name,
        "phone": phone,
        "call_id": call_id,
        "status": final_status,
        "transcript": final_transcript,
        "answers": answers,
    }

    # Update batch_calls.results in DB (read-modify-write, safe under aiosqlite serialization)
    # batch_id may reference either batch_calls or intel_gather_sessions — guard with try/except
    try:
        cursor = await db.execute("SELECT results FROM batch_calls WHERE id = ?", (batch_id,))
        row = await cursor.fetchone()
        if row:
            current = json.loads(row[0]) if row[0] else {}
            current[target_name] = result
            await db.execute(
                "UPDATE batch_calls SET results = ? WHERE id = ?",
                (json.dumps(current), batch_id),
            )
            await db.commit()
    except Exception as exc:
        logger.debug("batch_calls DB update skipped (batch_id=%s): %s", batch_id, exc)

    fault_class = classify_ended_reason(ended_reason)
    await ws_manager.broadcast({
        "type": "batch_call_done",
        "batch_id": batch_id,
        "target_name": target_name,
        "call_id": call_id,
        "status": final_status,
        "ended_reason": ended_reason,
        "fault_class": fault_class,
        "transcript": final_transcript,
        "answers": answers,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })

    return result


async def run_batch_calls(
    batch_id: int,
    item: str,
    questions: list[str],
    targets: list[dict],
    user_name: str,
    user_phone: str,
    bolna: VapiClient,
    grok: GrokPool,
    model: str,
    db,
    ws_manager,
    test_phone_override: str = "",
) -> None:
    """Fire all Vapi calls simultaneously and stream results back to War Room."""
    now = datetime.now(timezone.utc).isoformat()

    # Inject user contact info into each target for the Vapi prompt
    enriched_targets = [
        {**t, "user_name": user_name, "user_phone": user_phone}
        for t in targets
    ]

    await ws_manager.broadcast({
        "type": "batch_started",
        "batch_id": batch_id,
        "item": item,
        "questions": questions,
        "targets": [{"name": t["name"], "phone": t["phone"]} for t in targets],
        "total": len(targets),
        "timestamp": now,
    })

    # Fire all calls simultaneously
    results = await asyncio.gather(
        *[
            _handle_single_call(
                batch_id, target, item, questions, bolna, grok, model, db, ws_manager,
                test_phone_override=test_phone_override,
            )
            for target in enriched_targets
        ],
        return_exceptions=True,
    )

    # Replace any exceptions with failed placeholders
    clean_results = []
    for i, r in enumerate(results):
        if isinstance(r, Exception):
            logger.error("Batch call %d target %d failed: %s", batch_id, i, r)
            clean_results.append({
                "target_name": targets[i]["name"],
                "phone": targets[i]["phone"],
                "call_id": None,
                "status": "FAILED",
                "transcript": "",
                "answers": {q: "Error during call" for q in questions},
            })
        else:
            clean_results.append(r)

    # Mark batch complete in DB
    await db.execute(
        "UPDATE batch_calls SET status = 'COMPLETE' WHERE id = ?",
        (batch_id,),
    )
    await db.commit()

    await ws_manager.broadcast({
        "type": "batch_complete",
        "batch_id": batch_id,
        "item": item,
        "questions": questions,
        "results": clean_results,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })


# ═══════════════════════════════════════════════════════════════════
# PHASE 3: AUTONOMOUS CHECKOUT (Voice/Text Intent → Browser Purchase)
# ═══════════════════════════════════════════════════════════════════

INTENT_PARSE_PROMPT = """Extract purchase intent from this natural language request.

Request: "{intent}"

Return ONLY valid JSON:
{{
  "product_name": "<specific product name to search for>",
  "max_budget": <number or null if not mentioned>,
  "preferred_retailer": "<retailer domain like amazon.com, bestbuy.com, or null>",
  "quantity": 1
}}"""

RETAILER_SEARCH_URLS = {
    "amazon.com":  "https://www.amazon.com/s?k={q}",
    "bestbuy.com": "https://www.bestbuy.com/site/searchpage.jsp?st={q}",
    "walmart.com": "https://www.walmart.com/search?q={q}",
    "target.com":  "https://www.target.com/s?searchTerm={q}",
    "newegg.com":  "https://www.newegg.com/p/pl?d={q}",
    "costco.com":  "https://www.costco.com/CatalogSearch?keyword={q}",
}

DEFAULT_SEARCH_RETAILERS = ["amazon.com", "bestbuy.com", "walmart.com"]


async def _parse_intent(intent: str, grok: GrokPool, model: str) -> dict:
    """Extract structured purchase intent from natural language."""
    prompt = INTENT_PARSE_PROMPT.format(intent=intent)
    try:
        resp = await grok.chat_completion(
            operation="rex.parse_intent",
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
        )
        raw = resp.choices[0].message.content.strip()
        raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        return json.loads(raw)
    except Exception as exc:
        logger.warning("Intent parse failed: %s", exc)
        return {"product_name": intent, "max_budget": None, "preferred_retailer": None, "quantity": 1}


def _build_checkout_task(product_name: str, max_budget: float | None, retailer_url: str, profile: dict) -> str:
    """Build the browser task to fill + PLACE the order (user has already confirmed via email)."""
    budget_line = f"Max Budget: ${max_budget:.2f}" if max_budget else "No budget limit set"
    return f"""You are Rex, an autonomous shopping agent. The user has CONFIRMED this purchase. Your mission:

Product to buy: {product_name}
{budget_line}
Start URL: {retailer_url}

STEPS — follow exactly:
1. Navigate to {retailer_url}
2. Search for "{product_name}"
3. Find the best matching product (closest match, best price)
4. Navigate to the product detail page and note the exact price
5. Add it to cart
6. Proceed to checkout / cart page
7. Fill in ALL checkout fields with these details:
   - Full Name: {profile.get('cardholder_name', 'Test User')}
   - Email: {profile.get('email', 'test@example.com')}
   - Phone: {profile.get('phone', '5551234567')}
   - Street Address: {profile.get('address', '123 Main St')}
   - City: {profile.get('city', 'San Francisco')}
   - State: {profile.get('state', 'CA')}
   - ZIP: {profile.get('zip_code', '94102')}
   - Card Number: {profile.get('card_number', '4242424242424242')}
   - Expiry: {profile.get('card_expiry', '12/26')}
   - CVV: 123
8. Fill every required field. Scroll to find all fields.
9. Click the final "Place Order" / "Submit Order" / "Complete Purchase" button.
10. Wait for the confirmation page and note the order confirmation number.
11. Return JSON: {{ "product_name": "...", "exact_price": 0.00, "retailer_name": "...", "order_number": "...", "checkout_status": "placed" }}

IMPORTANT: The user has confirmed — complete the purchase."""


async def _checkout_on_step(order_id, ws_manager):
    """Returns a step callback that broadcasts browser frames during checkout."""
    async def on_step(state_summary, agent_output, step_num):
        try:
            url = getattr(state_summary, "url", "") or ""
            action_text = _extract_action(agent_output)
            await ws_manager.broadcast({
                "type": "rex_checkout_update",
                "order_id": order_id,
                "status": "FILLING",
                "message": f"Step {step_num}: {action_text or url.split('//')[-1][:60] if url else 'navigating...'}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })
            raw_shot = getattr(state_summary, "screenshot", None)
            if raw_shot:
                compressed = _compress_screenshot(raw_shot)
                if compressed:
                    await ws_manager.broadcast({
                        "type": "rex_browser_frame",
                        "step": step_num,
                        "url": url,
                        "action": action_text,
                        "screenshot": compressed,
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    })
        except Exception:
            pass
    return on_step


PRICE_EXTRACT_PROMPT = """You are a shopping assistant. Look at this retailer search results page markdown and find the BEST match for "{product_name}".

Return ONLY valid JSON:
{{
  "found": true/false,
  "product_name": "<exact product name as listed>",
  "price": <number or null>,
  "product_url": "<direct product URL or null>",
  "in_stock": true/false
}}

Markdown (truncated):
{markdown}"""


async def _firecrawl_search_prices(
    product_name: str,
    retailers: list[str],
    firecrawl,
    grok: GrokPool,
    model: str,
) -> list[dict]:
    """Search multiple retailers in parallel via Firecrawl and extract prices with Grok."""
    import re

    retailer_urls = {
        "amazon.com":  f"https://www.amazon.com/s?k={quote_plus(product_name)}",
        "walmart.com": f"https://www.walmart.com/search?q={quote_plus(product_name)}",
        "bestbuy.com": f"https://www.bestbuy.com/site/searchpage.jsp?st={quote_plus(product_name)}",
        "target.com":  f"https://www.target.com/s?searchTerm={quote_plus(product_name)}",
        "newegg.com":  f"https://www.newegg.com/p/pl?d={quote_plus(product_name)}",
    }

    async def search_one(retailer: str) -> dict | None:
        url = retailer_urls.get(retailer)
        if not url:
            return None
        try:
            loop = asyncio.get_event_loop()
            result = await asyncio.wait_for(
                loop.run_in_executor(
                    None,
                    lambda: firecrawl.scrape_url(url, formats=["markdown"], operation="checkout.search"),
                ),
                timeout=20,
            )
            markdown = (result.markdown or "")[:28000]

            prompt = PRICE_EXTRACT_PROMPT.format(
                product_name=product_name,
                markdown=markdown,
            )
            resp = await grok.chat_completion(
                operation="checkout.extract_price",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
            )
            raw = resp.choices[0].message.content.strip()
            raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            data = json.loads(raw)
            if data.get("found") and data.get("price"):
                return {
                    "retailer": retailer,
                    "product_name": data.get("product_name", product_name),
                    "price": float(data["price"]),
                    "url": data.get("product_url") or url,
                    "in_stock": data.get("in_stock", True),
                }
        except Exception as exc:
            logger.warning("Search failed for %s: %s", retailer, exc)
        return None

    tasks = [search_one(r) for r in retailers]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    found = [r for r in results if isinstance(r, dict) and r is not None]
    found.sort(key=lambda x: x["price"])
    return found


async def run_voice_checkout(
    order_id: int,
    intent: str,
    payment_profile: dict,
    grok: GrokPool,
    model_fast: str,
    model_reasoning: str,
    session_mgr: BrowserSessionManager,
    db,
    ws_manager,
    firecrawl=None,
    settings=None,
):
    """Full autonomous checkout: parse intent → Firecrawl search → email confirm → place order."""
    now = lambda: datetime.now(timezone.utc).isoformat()

    async def log(message: str, status: str = None, **extra):
        """Broadcast a checkout progress log + optionally update status."""
        payload = {
            "type": "rex_checkout_update",
            "order_id": order_id,
            "status": status or "SEARCHING",
            "message": message,
            "timestamp": now(),
            **extra,
        }
        await ws_manager.broadcast(payload)
        if status:
            await db.execute(
                "UPDATE checkout_orders SET status = ? WHERE id = ?",
                (status, order_id),
            )
            await db.commit()

    try:
        # ── Step 1: Parse intent ──────────────────────────────────
        await log(f'› Parsing intent: "{intent}"...', "SEARCHING")
        parsed = await _parse_intent(intent, grok, model_reasoning)
        product_name = parsed.get("product_name", intent)
        max_budget = parsed.get("max_budget")
        preferred = parsed.get("preferred_retailer")

        budget_str = f" (budget: ${max_budget:.2f})" if max_budget else ""
        await log(f"› Target: {product_name}{budget_str}")

        await db.execute(
            "UPDATE checkout_orders SET product_name = ? WHERE id = ?",
            (product_name, order_id),
        )
        await db.commit()

        search_retailers = (
            [preferred] if preferred and preferred in RETAILER_SEARCH_URLS
            else DEFAULT_SEARCH_RETAILERS
        )

        # ── Step 2: Firecrawl price search ───────────────────────
        await log(f"› Searching {len(search_retailers)} retailers in parallel...", "SEARCHING")

        if firecrawl:
            prices = await _firecrawl_search_prices(
                product_name, search_retailers, firecrawl, grok, model_fast
            )
        else:
            # Fallback: no firecrawl — just proceed with first retailer
            prices = []

        # Broadcast price comparison results
        await ws_manager.broadcast({
            "type": "rex_checkout_prices",
            "order_id": order_id,
            "prices": prices,
            "timestamp": now(),
        })

        if prices:
            for p in prices:
                flag = " ← BEST" if p == prices[0] else ""
                await log(f"  {p['retailer']}: ${p['price']:.2f}{flag}")

            # Pick best within budget, else cheapest overall
            best = None
            if max_budget:
                within = [p for p in prices if p["price"] <= max_budget]
                best = within[0] if within else None
                if not best:
                    await log(f"⚠ Nothing found under ${max_budget:.2f} — using cheapest available")
            if not best:
                best = prices[0]

            retailer = best["retailer"]
            checkout_url = best["url"]
            found_price = best["price"]
            product_page_url = best.get("url", "")
            await log(f"› Best match: {best['product_name']} at {retailer} for ${found_price:.2f}", "FILLING")
        else:
            # No Firecrawl results — fall back to first default retailer
            retailer = search_retailers[0]
            search_url = RETAILER_SEARCH_URLS[retailer].format(q=quote_plus(product_name))
            checkout_url = search_url
            found_price = None
            product_page_url = ""
            await log(f"› No prices scraped — Rex will search {retailer} directly", "FILLING")

        # ── Step 3: Email confirmation ────────────────────────────
        # Use CONFIRM_EMAIL if set, otherwise fall back to payment profile email
        confirm_to = (
            (settings.CONFIRM_EMAIL if settings and settings.CONFIRM_EMAIL else None)
            or payment_profile.get("email", "")
        )
        token = secrets.token_urlsafe(32)

        # Persist token in DB
        await db.execute(
            "UPDATE checkout_orders SET confirm_token = ? WHERE id = ?",
            (token, order_id),
        )
        await db.commit()

        # Register asyncio.Event so confirm endpoint can wake us up
        confirm_event = asyncio.Event()
        _confirm_events[order_id] = confirm_event

        # Build confirm URL
        base_url = (settings.CHECKOUT_BASE_URL if settings else "http://localhost:8000").rstrip("/")
        confirm_url = f"{base_url}/rex/checkout/{order_id}/confirm?token={token}"

        # Send email (runs in thread pool to avoid blocking event loop)
        price_for_email = found_price or 0
        savings_for_email = round(max_budget - price_for_email, 2) if max_budget and price_for_email and price_for_email < max_budget else 0
        # Use scraped listing title when Firecrawl found a match (clearer than intent-only parse)
        email_product_name = best.get("product_name", product_name) if prices else product_name

        if settings and settings.SMTP_USER and settings.SMTP_PASS:
            import concurrent.futures
            from services.email_sender import send_checkout_confirmation_email
            loop = asyncio.get_event_loop()
            email_error = [None]

            def _send():
                try:
                    return send_checkout_confirmation_email(
                        to_email=confirm_to,
                        product_name=email_product_name,
                        retailer=retailer,
                        price=price_for_email,
                        savings=savings_for_email,
                        confirm_url=confirm_url,
                        product_url=product_page_url,
                        smtp_host=settings.SMTP_HOST,
                        smtp_port=settings.SMTP_PORT,
                        smtp_user=settings.SMTP_USER,
                        smtp_pass=settings.SMTP_PASS,
                    )
                except Exception as e:
                    email_error[0] = str(e)
                    return False

            with concurrent.futures.ThreadPoolExecutor() as pool:
                email_ok = await loop.run_in_executor(pool, _send)

            if email_ok:
                await log(
                    f"📧 Confirmation email sent to {confirm_to} — waiting for your approval...",
                    "AWAITING_CONFIRMATION",
                )
            else:
                err_detail = f": {email_error[0]}" if email_error[0] else " (check SMTP credentials)"
                await log(
                    f"⚠ Email failed{err_detail}. Confirm manually: {confirm_url}",
                    "AWAITING_CONFIRMATION",
                )
        else:
            # No SMTP configured — show confirm link directly in the log
            await log(
                f"📧 SMTP not configured. Confirm manually: {confirm_url}",
                "AWAITING_CONFIRMATION",
            )

        # Wait up to 30 minutes for user to click the confirm link
        CONFIRM_TIMEOUT = 30 * 60  # seconds
        try:
            await asyncio.wait_for(confirm_event.wait(), timeout=CONFIRM_TIMEOUT)
        except asyncio.TimeoutError:
            _confirm_events.pop(order_id, None)
            await log("✗ Order confirmation not received within 30 minutes — checkout cancelled.", "FAILED")
            await db.execute("UPDATE checkout_orders SET status = 'FAILED' WHERE id = ?", (order_id,))
            await db.commit()
            return
        finally:
            _confirm_events.pop(order_id, None)

        await log("✓ Order confirmed! Launching browser to place your order now...", "FILLING")

        # ── Step 4: Browser Use (visible) places the order ───────
        await log(f"› Opening browser — navigating to {retailer}...", "FILLING")
        await session_mgr.acquire()
        try:
            from browser_use import Agent
            from browser_use.browser.profile import BrowserProfile

            browser_profile = BrowserProfile(
                headless=False,  # visible browser — user can see Rex working
                user_data_dir=_profile_dir(retailer),
            )

            task = _build_checkout_task(product_name, max_budget, checkout_url, payment_profile)

            step_count = [0]
            agent_ref = [None]   # filled after agent is created

            async def on_step(state_summary, agent_output, step_num):
                step_count[0] = step_num
                try:
                    url = getattr(state_summary, "url", "") or ""
                    action_text = _extract_action(agent_output)
                    short_url = url.split("//")[-1][:60] if url else ""
                    msg = action_text or short_url or "navigating..."

                    # Log entry in mission log
                    await ws_manager.broadcast({
                        "type": "rex_checkout_update",
                        "order_id": order_id,
                        "status": "FILLING",
                        "message": f"[{step_num}] {msg}",
                        "timestamp": now(),
                    })

                    # Screenshot — try state_summary first, then take one via browser_session
                    raw_shot = getattr(state_summary, "screenshot", None)
                    if raw_shot and isinstance(raw_shot, (bytes, bytearray)):
                        compressed = _compress_screenshot_bytes(raw_shot, quality=55, max_width=1024)
                    elif raw_shot and isinstance(raw_shot, str):
                        compressed = _compress_screenshot(raw_shot, quality=55, max_width=1024)
                    else:
                        compressed = None

                    if not compressed:
                        try:
                            raw_bytes = await agent_ref[0].browser_session.take_screenshot()
                            compressed = _compress_screenshot_bytes(raw_bytes, quality=55, max_width=1024)
                        except Exception:
                            pass

                    if compressed:
                        await ws_manager.broadcast({
                            "type": "rex_browser_frame",
                            "step": step_num,
                            "url": url,
                            "action": action_text or msg,
                            "screenshot": compressed,
                            "timestamp": now(),
                        })
                except Exception:
                    pass

            agent = Agent(
                task=task,
                llm=_make_browser_llm(grok, model_fast),
                browser_profile=browser_profile,
                register_new_step_callback=on_step,
            )
            agent_ref[0] = agent   # now on_step can use it for screenshots

            result = await asyncio.wait_for(agent.run(), timeout=300)
            raw = result.final_result() if hasattr(result, "final_result") else str(result)

            # Parse agent result for price
            price = found_price
            retailer_name = retailer
            try:
                if isinstance(raw, str):
                    clean = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
                    parsed_result = json.loads(clean)
                    agent_price = float(parsed_result.get("exact_price") or parsed_result.get("price") or 0) or None
                    if agent_price:
                        price = agent_price
                    retailer_name = parsed_result.get("retailer_name", retailer)
                    checkout_status = parsed_result.get("checkout_status", "filled")
                    await log(f"› Checkout status: {checkout_status} ({step_count[0]} steps)")
            except Exception:
                await log(f"› Browser completed ({step_count[0]} steps)")

            # Take final screenshot
            final_shot = None
            try:
                raw_bytes = await agent.browser_session.take_screenshot()
                final_shot = _compress_screenshot_bytes(raw_bytes, quality=60, max_width=960)
            except Exception:
                pass

            try:
                await agent.browser_session.stop()
            except Exception:
                pass

            savings = round(max_budget - price, 2) if max_budget and price and price < max_budget else 0

            await db.execute(
                "UPDATE checkout_orders SET retailer=?, negotiated_price=?, savings=?, "
                "status='CONFIRMED', confirmation_screenshot=? WHERE id=?",
                (retailer_name, price, savings, final_shot, order_id),
            )
            await db.commit()

            price_str = f" — ${price:.2f}" if price else ""
            savings_str = f" (${savings:.2f} under budget)" if savings > 0 else ""
            await ws_manager.broadcast({
                "type": "rex_checkout_update",
                "order_id": order_id,
                "status": "CONFIRMED",
                "message": f"✓ Checkout filled at {retailer_name}{price_str}{savings_str}. Review and confirm.",
                "product_name": product_name,
                "retailer": retailer_name,
                "price": price,
                "savings": savings,
                "screenshot": final_shot,
                "timestamp": now(),
            })

        except asyncio.TimeoutError:
            await log("✗ Checkout timed out after 5 minutes.", "FAILED")
        except Exception as exc:
            logger.error("Browser checkout failed for order %d: %s", order_id, exc, exc_info=True)
            await log(f"✗ Browser checkout failed: {exc}", "FAILED")
        finally:
            session_mgr.release()

    except Exception as exc:
        logger.error("Checkout pipeline failed for order %d: %s", order_id, exc, exc_info=True)
        await ws_manager.broadcast({
            "type": "rex_checkout_update",
            "order_id": order_id,
            "status": "FAILED",
            "message": f"✗ Pipeline failed: {exc}",
            "timestamp": now(),
        })
        await db.execute(
            "UPDATE checkout_orders SET status = 'FAILED' WHERE id = ?", (order_id,)
        )
        await db.commit()


async def run_verify_purchase(
    order_id: int,
    grok: GrokPool,
    model_fast: str,
    session_mgr: BrowserSessionManager,
    db,
    ws_manager,
):
    """Browser Use opens Gmail, finds the order confirmation, screenshots it."""
    now = lambda: datetime.now(timezone.utc).isoformat()

    await ws_manager.broadcast({
        "type": "rex_checkout_update",
        "order_id": order_id,
        "status": "VERIFYING",
        "message": "Rex is opening Gmail to verify your order confirmation...",
        "timestamp": now(),
    })

    await session_mgr.acquire()
    try:
        from browser_use import Agent
        from browser_use.browser.profile import BrowserProfile

        browser_profile = BrowserProfile(
            headless=False,
            user_data_dir=_profile_dir("gmail"),
        )

        verify_task = """Navigate to https://mail.google.com.
Search for 'order confirmation' in the inbox search bar.
Look at the search results list — you do NOT need to open any email.
Take a screenshot of the search results page showing the list of order confirmation emails.
Return a JSON object:
{
  "found_emails": <number of order confirmation emails visible>,
  "most_recent_subject": "<subject line of the most recent one, or 'none found'>",
  "most_recent_from": "<sender, or 'none found'>",
  "most_recent_date": "<date, or 'none found'>"
}
IMPORTANT: Do NOT claim an order was placed or verified. Only report what emails exist in Gmail."""

        async def on_step(state_summary, agent_output, step_num):
            try:
                url = getattr(state_summary, "url", "") or ""
                action_text = _extract_action(agent_output)
                await ws_manager.broadcast({
                    "type": "rex_checkout_update",
                    "order_id": order_id,
                    "status": "VERIFYING",
                    "message": f"Step {step_num}: {action_text or 'checking Gmail...'}",
                    "timestamp": now(),
                })
                raw_shot = getattr(state_summary, "screenshot", None)
                if raw_shot:
                    compressed = _compress_screenshot(raw_shot)
                    if compressed:
                        await ws_manager.broadcast({
                            "type": "rex_browser_frame",
                            "step": step_num,
                            "url": url,
                            "action": action_text or "Verifying order in Gmail",
                            "screenshot": compressed,
                            "timestamp": now(),
                        })
            except Exception:
                pass

        agent = Agent(
            task=verify_task,
            llm=_make_browser_llm(grok, model_fast),
            browser_profile=browser_profile,
            register_new_step_callback=on_step,
        )

        result = await asyncio.wait_for(agent.run(), timeout=120)
        raw = result.final_result() if hasattr(result, "final_result") else str(result)

        # Final screenshot of the confirmation email
        verify_shot = None
        try:
            raw_bytes = await agent.browser_session.take_screenshot()
            verify_shot = _compress_screenshot_bytes(raw_bytes, quality=60, max_width=900)
        except Exception:
            pass

        try:
            await agent.browser_session.stop()
        except Exception:
            pass

        # Persist verification screenshot
        await db.execute(
            "UPDATE checkout_orders SET status='VERIFIED', verification_screenshot=?, "
            "order_confirmation_text=? WHERE id=?",
            (verify_shot, str(raw)[:500], order_id),
        )
        await db.commit()

        # Parse what the agent found
        gmail_summary = "Gmail checked."
        try:
            clean_raw = str(raw).strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            parsed_gmail = json.loads(clean_raw)
            found = parsed_gmail.get("found_emails", 0)
            subject = parsed_gmail.get("most_recent_subject", "none found")
            if found and found > 0 and subject != "none found":
                gmail_summary = f"Gmail: {found} order email(s) found. Most recent: \"{subject}\""
            else:
                gmail_summary = "Gmail checked — no order confirmation emails found yet."
        except Exception:
            gmail_summary = "Gmail checked. See screenshot above."

        await ws_manager.broadcast({
            "type": "rex_checkout_update",
            "order_id": order_id,
            "status": "VERIFIED",
            "message": gmail_summary,
            "screenshot": verify_shot,
            "timestamp": now(),
        })

    except Exception as exc:
        logger.error("Verify purchase failed for order %d: %s", order_id, exc)
        await ws_manager.broadcast({
            "type": "rex_checkout_update",
            "order_id": order_id,
            "status": "VERIFY_FAILED",
            "message": f"Could not verify in Gmail: {exc}",
            "timestamp": now(),
        })
    finally:
        session_mgr.release()
