"""Scout Agent — parallel price comparison across 5 retailers.

Firecrawl scrapes → Grok extraction → win probability → WebSocket broadcast → SQLite persist.
"""

import asyncio
import json
import logging
import re
import time
from datetime import datetime, timezone
from urllib.parse import quote_plus

from services.firecrawl_pool import FirecrawlPool
from services.grok_pool import GrokPool
from db.models import (
    RetailerPrice,
    ScoutCompleteEvent,
)

logger = logging.getLogger("scout")

RETAILER_SEARCH_URLS = {
    "amazon": "https://www.amazon.com/s?k={}",
    "walmart": "https://www.walmart.com/search?q={}",
    "bestbuy": "https://www.bestbuy.com/site/searchpage.jsp?st={}",
    "target": "https://www.target.com/s?searchTerm={}",
    "newegg": "https://www.newegg.com/p/pl?d={}",
}

MIN_RETAILERS_REQUIRED = 2

# Search-result pages from Firecrawl are often 100k–400k chars. The *start* of the markdown is
# almost always nav, filters, and boilerplate — not product rows — so sending markdown[:8000]
# made Grok return no_match for every retailer (including Amazon).
EXTRACTION_MARKDOWN_MAX_CHARS = 32000


def select_extraction_markdown(markdown: str, product_name: str, max_chars: int = EXTRACTION_MARKDOWN_MAX_CHARS) -> str:
    """Choose a slice of SERP markdown that includes real listings and prices.

    Large retailer search pages put hundreds of KB of navigation before the first product card.
    We anchor on (1) the first plausible product price, or (2) a distinctive query token, or
    (3) skip a fraction of the document as a last resort.
    """
    if not markdown:
        return ""
    if len(markdown) <= max_chars:
        return markdown

    lower_full = markdown.lower()
    pn = (product_name or "").lower()
    stop = {
        "the", "and", "for", "with", "from", "this", "that", "your", "our", "new",
        "face", "body", "pack", "count", "size", "spf", "oz", "ml", "fl",
    }
    raw_tokens = re.findall(r"[a-z0-9]{3,}", pn)
    keywords = [t for t in raw_tokens if t not in stop]
    keywords.sort(key=len, reverse=True)
    keywords = keywords[:8]

    start = 0

    # 1) Anchor on query tokens in the FULL doc (brand appears at real listings, not only in nav)
    for kw in keywords:
        pos = lower_full.find(kw)
        if pos != -1:
            start = max(0, pos - 2500)
            break

    # 2) No keyword hit: first dollar amount that looks like a product price
    if start == 0:
        search_limit = min(len(markdown), 400000)
        snippet = markdown[:search_limit]
        for m in re.finditer(r"\$\s*(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)", snippet):
            try:
                v = float(m.group(1).replace(",", ""))
            except ValueError:
                continue
            if 2.0 <= v <= 50000.0:
                start = max(0, m.start() - 3000)
                break

    # 3) Last resort: skip a large nav-heavy prefix
    if start == 0 and len(markdown) > max_chars * 3:
        start = min(len(markdown) // 10, len(markdown) - max_chars)

    chunk = markdown[start : start + max_chars]
    return chunk


# ── Step 4a: Firecrawl scrape retailers ──────────────────────────────

async def _scrape_one(name: str, url: str, pool: FirecrawlPool) -> dict:
    try:
        result = await pool.scrape_url_async(url, formats=["markdown"], operation=f"scout.scrape.{name}")
        return {"retailer": name, "markdown": result.markdown or ""}
    except Exception as exc:
        logger.warning("Scrape failed | site: %s | error: %s", name, exc)
        return {"retailer": name, "error": str(exc)}


async def scrape_retailers(product_name: str, pool: FirecrawlPool) -> list[dict]:
    encoded = quote_plus(product_name)
    tasks = [
        _scrape_one(name, url.format(encoded), pool)
        for name, url in RETAILER_SEARCH_URLS.items()
    ]
    return await asyncio.gather(*tasks, return_exceptions=True)


# ── Grok extracts structured price data ──────────────────────────────

PRICE_EXTRACTION_PROMPT = """You are a price extraction engine for e-commerce SEARCH RESULT pages (markdown).

User is comparing this product (query): "{product_name}"

The markdown excerpt may START in the middle of the page (navigation was stripped). It contains
search results: product titles, prices, and links.

Return ONLY valid JSON:
{{
  "retailer": "<retailer_name>",
  "product_name": "<matched_product_title_from_listing>",
  "price": <number>,
  "shipping": "<free/amount/unknown>",
  "rating": <number_or_null>,
  "url": "<product_url_or_empty>",
  "in_stock": <true/false>
}}

If there is truly NO product listing with a price in this excerpt: {{"retailer": "<retailer_name>", "error": "no_match"}}

Matching rules (important):
- Pick the SINGLE best-matching search result for the query: same brand and product line (e.g. CeraVe sunscreen).
- Fuzzy match is REQUIRED: titles differ between sites (word order, "Face" vs "Facial", pack size). Do NOT require an exact string match to the query.
- Prefer in-stock listings with a clear dollar price. Sponsored or "Amazon's Choice" rows are OK if they match the product type.
- Ignore navigation, sign-in, filters, "results for", and unrelated categories.
- The first plausible matching sunscreen/skincare listing in the excerpt is usually correct if it shares the brand (e.g. CeraVe) and product type from the query.

Retailer markdown excerpt:
{markdown_content}"""


async def _extract_price(
    retailer: str,
    markdown: str,
    product_name: str,
    grok: GrokPool,
    model: str,
) -> dict | None:
    excerpt = select_extraction_markdown(markdown, product_name)
    logger.info(
        "Extract input | site: %s | md_total: %d chars | excerpt: %d chars",
        retailer,
        len(markdown),
        len(excerpt),
    )
    prompt = PRICE_EXTRACTION_PROMPT.format(
        product_name=product_name,
        markdown_content=excerpt,
    )
    for attempt in range(2):
        try:
            resp = await grok.chat_completion(
                operation=f"scout.extract.{retailer}",
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
            )
            raw = resp.choices[0].message.content.strip()
            raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            data = json.loads(raw)
            if "error" in data:
                logger.info(
                    "Extract | site: %s | product: %s | found: NO (no_match)",
                    retailer, product_name[:50],
                )
                return None
            data["retailer"] = retailer
            logger.info(
                "Extract | site: %s | product: %s | found: YES | price: $%.2f",
                retailer, (data.get("product_name") or product_name)[:50], data.get("price", 0),
            )
            return data
        except (json.JSONDecodeError, Exception) as exc:
            logger.warning(
                "Extract | site: %s | attempt: %d | FAILED: %s",
                retailer, attempt + 1, exc,
            )
    return None


async def extract_all_prices(
    retailer_markdowns: list[dict],
    product_name: str,
    grok: GrokPool,
    model: str,
) -> list[dict]:
    tasks = []
    for item in retailer_markdowns:
        if isinstance(item, Exception) or "error" in item:
            continue
        tasks.append(
            _extract_price(item["retailer"], item["markdown"], product_name, grok, model)
        )
    results = await asyncio.gather(*tasks, return_exceptions=True)
    return [r for r in results if isinstance(r, dict)]


# ── Assemble final payload ────────────────────────────────────────────

def build_scout_event(
    product_name: str,
    current_retailer: str,
    current_price: float,
    prices: list[dict],
) -> ScoutCompleteEvent:
    sorted_prices = sorted(prices, key=lambda p: (not p.get("in_stock", True), p["price"]))

    retailer_prices = []
    for p in sorted_prices:
        retailer_prices.append(
            RetailerPrice(
                retailer=p["retailer"],
                product_name=p.get("product_name", product_name),
                price=p["price"],
                shipping=p.get("shipping", "unknown"),
                in_stock=p.get("in_stock", True),
                url=p.get("url", ""),
            )
        )

    return ScoutCompleteEvent(
        product_name=product_name,
        current_retailer=current_retailer,
        current_price=current_price,
        prices=retailer_prices,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


# ── Main orchestrator ────────────────────────────────────────────────

async def run_scout(
    product_name: str,
    current_price: float,
    current_retailer: str,
    firecrawl_pool: FirecrawlPool,
    grok_pool: GrokPool,
    model_fast: str,
    db,
    ws_manager,
):
    """Full Scout pipeline: scrape → extract → score → broadcast → persist."""

    t_run = time.perf_counter()
    logger.info("=" * 72)
    logger.info(
        "SCAN START | product: %s | site: %s | price: $%.2f",
        product_name, current_retailer, current_price,
    )
    logger.info("-" * 72)

    # Scrape all retailers in parallel
    t0 = time.perf_counter()
    retailer_results = await scrape_retailers(product_name, firecrawl_pool)
    scrape_ms = int((time.perf_counter() - t0) * 1000)

    valid_retailers = [
        r for r in retailer_results
        if isinstance(r, dict) and "error" not in r
    ]
    failed_retailers = [
        r["retailer"] for r in retailer_results
        if isinstance(r, dict) and "error" in r
    ]

    logger.info("-" * 72)
    logger.info(
        "SCRAPE DONE | scraped: %d/%d sites | failed: %s | %dms",
        len(valid_retailers),
        len(RETAILER_SEARCH_URLS),
        ", ".join(failed_retailers) if failed_retailers else "none",
        scrape_ms,
    )
    logger.info("-" * 72)

    if len(valid_retailers) < MIN_RETAILERS_REQUIRED:
        logger.error(
            "SCAN ABORTED | only %d sites scraped (need %d)",
            len(valid_retailers), MIN_RETAILERS_REQUIRED,
        )
        return None

    # Grok extraction
    t0 = time.perf_counter()
    prices = await extract_all_prices(valid_retailers, product_name, grok_pool, model_fast)
    extract_ms = int((time.perf_counter() - t0) * 1000)

    logger.info("-" * 72)
    logger.info(
        "EXTRACT DONE | prices found: %d/%d sites | %dms",
        len(prices), len(valid_retailers),
        extract_ms,
    )

    if prices:
        for p in sorted(prices, key=lambda x: x.get("price", 0)):
            logger.info(
                "  -> %s | $%.2f | %s | %s",
                p["retailer"].ljust(10),
                p.get("price", 0),
                "in stock" if p.get("in_stock", True) else "OUT OF STOCK",
                (p.get("product_name") or "")[:60],
            )
    logger.info("-" * 72)

    if not prices:
        logger.error("SCAN ABORTED | no prices extracted from any site")
        return None

    # Assemble event
    event = build_scout_event(
        product_name, current_retailer, current_price, prices,
    )

    # Step 7: WebSocket broadcast
    await ws_manager.broadcast(event.model_dump())

    # Persist to SQLite
    await db.execute(
        "INSERT INTO scout_scans "
        "(product_name, current_retailer, current_price, prices_json) "
        "VALUES (?, ?, ?, ?)",
        (
            product_name,
            current_retailer,
            current_price,
            json.dumps([p.model_dump() for p in event.prices]),
        ),
    )
    await db.commit()

    total_ms = int((time.perf_counter() - t_run) * 1000)
    best = event.prices[0] if event.prices else None
    logger.info(
        "SCAN COMPLETE | product: %s | best: $%.2f at %s | prices: %d | %dms total",
        product_name[:50],
        best.price if best else 0,
        best.retailer if best else "?",
        len(event.prices),
        total_ms,
    )
    logger.info("=" * 72)
    return event
