# SCOUT AGENT — Build Specification

> **Agent ID:** `scout`
> **Trigger:** User lands on any product page (extension detects DOM signals)
> **Purpose:** Multi-retailer price comparison + price history analysis + win probability scoring
> **Diagram Reference:** Diagram 1 (Updated) — Steps 1–12

---

## 1. Overview

Scout is the entry-point agent. When a user browses any product page, the Chrome extension extracts the product name, current price, and retailer name from the DOM. It sends this to the FastAPI backend, which fires parallel Firecrawl scrapes across 5 retailers + CamelCamelCamel, runs Grok inference for price extraction and buy-timing prediction, scores Rex win probability per retailer, and broadcasts a single `scout_complete` WebSocket event. The War Room dashboard and extension popup both consume this event.

---

## 2. Tools & Libraries

### 2.1 Firecrawl — Web Scraping

| Field | Detail |
|-------|--------|
| **Package** | `firecrawl-py==4.21.1` |
| **Import** | `from firecrawl import Firecrawl` |
| **Why** | Replaces Browser Use for pure scraping. Returns clean markdown from any URL. No browser session needed — saves the 3 concurrent Browser Use sessions for Rex negotiation only. |
| **Where** | Steps 4a and 4b — parallel retailer scraping + CamelCamelCamel history scraping |
| **How** | 2–3 Firecrawl API keys rotated via `FirecrawlPool` (round-robin). Each scrape: `firecrawl.scrape(url, formats=['markdown'])`. |

```python
# backend/services/firecrawl_pool.py — shared across ALL agents
import itertools
from firecrawl import Firecrawl

class FirecrawlPool:
    def __init__(self, api_keys: list[str]):
        self.clients = [Firecrawl(api_key=k) for k in api_keys]
        self._cycle = itertools.cycle(self.clients)

    def next(self) -> Firecrawl:
        return next(self._cycle)
```

### 2.2 Grok (xAI) — LLM Inference

| Field | Detail |
|-------|--------|
| **Package** | `openai==1.82.0` (OpenAI-compatible SDK) |
| **Base URL** | `https://api.x.ai/v1` |
| **Models** | `grok-4-1-fast-non-reasoning` (price extraction, JSON validation) · `grok-4-1-fast-reasoning` (buy-timing prediction from price history) |
| **Why** | Grok is used for ALL LLM inference across the entire project. No Claude. Non-reasoning for fast structured extraction (step 5a). Reasoning for CamelCamelCamel analysis where prediction quality matters (step 5b). |
| **Where** | Step 5a — extract structured price data per retailer. Step 5b — analyze price history + predict optimal buy timing. |
| **How** | 2–3 xAI API keys rotated via `GrokPool`. All calls use the OpenAI SDK pointed at xAI base URL. |

```python
# backend/services/grok_pool.py — shared across ALL agents
import itertools
from openai import AsyncOpenAI

class GrokPool:
    def __init__(self, api_keys: list[str], base_url: str = "https://api.x.ai/v1"):
        self.clients = [AsyncOpenAI(api_key=k, base_url=base_url) for k in api_keys]
        self._cycle = itertools.cycle(self.clients)

    def next(self) -> AsyncOpenAI:
        return next(self._cycle)
```

### 2.3 FastAPI — Backend Server

| Field | Detail |
|-------|--------|
| **Package** | `fastapi==0.115.12` + `uvicorn==0.34.2` |
| **Why** | Async-native, WebSocket support built in, lightweight. All three agents share a single FastAPI app on port 8000. |
| **Where** | `POST /scout/scan` endpoint (step 3). WebSocket at `ws://localhost:8000/ws` (steps 7–9). |

### 2.4 SQLite — Persistence

| Field | Detail |
|-------|--------|
| **Package** | `aiosqlite==0.21.0` |
| **Why** | Zero-config single-file DB. Shared across all agents. |
| **Where** | Step 8 — stores full scout result keyed by `product_name + timestamp`. Feeds Rex win rate history and War Room historical scans. |
| **DB path** | `backend/data/pricewar.db` |

### 2.5 Chrome Extension — Frontend Trigger

| Field | Detail |
|-------|--------|
| **Manifest** | Manifest V3 |
| **Why** | Content script runs on every page load. Detects product pages via DOM signals. |
| **Where** | Steps 1–2 (detection + popup), step 9 (receives `scout_complete`), steps 10–11 (opens War Room). |

---

## 3. API Endpoint

### `POST /scout/scan`

**Request body:**
```json
{
  "product_name": "Sony WH-1000XM6 Headphones",
  "current_price": 349.99,
  "retailer": "bestbuy.com"
}
```

**Response:** `202 Accepted` — results arrive via WebSocket.

```json
{
  "status": "accepted",
  "product_name": "Sony WH-1000XM6 Headphones"
}
```

---

## 4. Step-by-Step Flow (Diagram 1 Steps 1–12)

### Step 1 — Extension detects product page `[Frontend]`
Content script runs on every page load. Scans for three DOM signals:
- A price element (`<span>` containing `$` value)
- A product title (`<h1>`)
- A known retailer domain (`amazon.com`, `walmart.com`, `bestbuy.com`, `target.com`, `newegg.com`)

When all three found → extracts `product_name`, `current_price`, `retailer` from DOM. No API call yet.

### Step 2 — Extension popup shows loading state `[Frontend]`
On extension icon click, popup opens with spinner: "Analyzing best prices..." This fires before the backend responds — purely UX state.

### Step 3 — Extension sends input to backend `[Frontend]`
Extension POSTs to `/scout/scan` with `{ product_name, current_price, retailer }`. These three values were already extracted from DOM in step 1. This is the only API call Scout makes.

### Step 4a — Firecrawl scrapes 5 retailers in parallel `[Backend]`
`scout.py` calls `asyncio.gather()` with 5 Firecrawl scrape tasks — Amazon, Walmart, Best Buy, Target, Newegg. Each constructs a search URL from product name and scrapes the results page. All 5 run simultaneously. Total time = slowest single retailer.

```python
async def scrape_retailers(product_name: str, pool: FirecrawlPool) -> list[dict]:
    retailers = {
        "amazon": f"https://www.amazon.com/s?k={product_name}",
        "walmart": f"https://www.walmart.com/search?q={product_name}",
        "bestbuy": f"https://www.bestbuy.com/site/searchpage.jsp?st={product_name}",
        "target": f"https://www.target.com/s?searchTerm={product_name}",
        "newegg": f"https://www.newegg.com/p/pl?d={product_name}",
    }
    async def scrape_one(name: str, url: str) -> dict:
        fc = pool.next()
        result = fc.scrape(url, formats=['markdown'])
        return {"retailer": name, "markdown": result.get("markdown", "")}
    tasks = [scrape_one(n, u) for n, u in retailers.items()]
    return await asyncio.gather(*tasks, return_exceptions=True)
```

### Step 4b — Firecrawl scrapes CamelCamelCamel simultaneously `[Backend]`
A 6th parallel task scrapes CamelCamelCamel with the product name. Runs at the same time as step 4a. Price history arrives at roughly the same time as competitor prices.

```python
async def scrape_price_history(product_name: str, pool: FirecrawlPool) -> str:
    fc = pool.next()
    url = f"https://camelcamelcamel.com/search?sq={product_name}"
    result = fc.scrape(url, formats=['markdown'])
    return result.get("markdown", "")
```

### Step 5a — Grok extracts structured price data `[Backend]`
For each retailer's markdown, Grok `grok-4-1-fast-non-reasoning` extracts structured JSON.

**Grok prompt:**
```
You are a price extraction engine. Given the following retailer markdown page,
find the most relevant product match for "{product_name}" and return ONLY valid JSON:
{
  "retailer": "<retailer_name>",
  "product_name": "<matched_product_name>",
  "price": <number>,
  "shipping": "<free/amount>",
  "rating": <number_or_null>,
  "url": "<product_url>",
  "in_stock": <true/false>
}
If no relevant match: {"retailer": "<retailer_name>", "error": "no_match"}

Retailer markdown:
{markdown_content}
```

**Model:** `grok-4-1-fast-non-reasoning` — fast, no reasoning tokens needed.
**Runs:** Once per retailer (5×), parallelized across Grok API keys.
Results with errors or missing prices filtered out before ranking.

### Step 5b — Grok analyzes price history `[Backend]`
Grok `grok-4-1-fast-reasoning` reads CamelCamelCamel markdown and reasons about optimal buy timing.

**Grok prompt:**
```
You are a price history analyst. Analyze this CamelCamelCamel price history
for "{product_name}" (current price: ${current_price}).

Return ONLY valid JSON:
{
  "current_price": <number>,
  "all_time_low": <number>,
  "avg_price": <number>,
  "is_at_low": <true/false>,
  "recommendation": "<buy_now/wait>",
  "reason": "<1-2 sentence explanation>",
  "predicted_drop_in_days": <number_or_null>
}

Price history markdown:
{camelcamelcamel_markdown}
```

**Model:** `grok-4-1-fast-reasoning` — reasoning mode, prediction quality matters.
**Runs:** Once per scan.

### Step 6a — Win Probability Scorer runs per retailer `[Backend]`
Pure Python formula. No LLM call. Per retailer calculates:
- Does retailer have price match policy? (from `retailer_policy_db.json`)
- Price gap vs current retailer?
- Historical Rex win rate? (from SQLite `rex_outcomes` table)

```python
# backend/services/win_probability.py
def score_win_probability(retailer: str, price_gap: float, policy_db: dict, win_rate_db: dict) -> dict:
    policy = policy_db.get(retailer, {})
    has_match = policy.get("price_match", False)
    hist_rate = win_rate_db.get(retailer, 0.5)
    gap_factor = min(price_gap / 100, 1.0)

    win_pct = round((0.4 * (1.0 if has_match else 0.2) + 0.35 * hist_rate + 0.25 * gap_factor) * 100)
    return {
        "win_pct": win_pct,
        "attempt": has_match or price_gap > 10,
        "reason": f"{'Policy exists' if has_match else 'No policy'}, gap=${price_gap:.0f}, historical={hist_rate:.0%}"
    }
```

### Step 6b — Price output finalized `[Backend]`
Retailer results sorted ascending by price. Out-of-stock moved to bottom. Each entry has: `retailer`, `price`, `shipping`, `in_stock`, `url`, `win_pct`.

### Step 6c — Timing output finalized `[Backend]`
Buy timing packaged: `recommendation` ("buy_now"/"wait"), `reason`, `predicted_drop_in_days`, `is_at_low`, `all_time_low`.

### Step 6d — Win probability output finalized `[Backend]`
Highest `win_pct` across retailers becomes headline. Full per-retailer breakdown included in payload.

### Step 7 — Single WebSocket broadcast: `scout_complete` `[Both]`
All three outputs merged into one broadcast event:

```json
{
  "type": "scout_complete",
  "product_name": "Sony WH-1000XM6 Headphones",
  "current_retailer": "bestbuy.com",
  "current_price": 349.99,
  "prices": [
    {
      "retailer": "walmart.com",
      "product_name": "Sony WH-1000XM6",
      "price": 249.00,
      "shipping": "free",
      "in_stock": true,
      "url": "https://...",
      "win_pct": 70
    }
  ],
  "timing": {
    "all_time_low": 219.00,
    "avg_price": 299.00,
    "is_at_low": false,
    "recommendation": "wait",
    "reason": "Price dropped to $219 last April — same pattern likely in ~3 weeks",
    "predicted_drop_in_days": 21
  },
  "win_probability": {
    "headline_pct": 70,
    "per_retailer": {
      "walmart.com": { "win_pct": 70, "attempt": true, "reason": "..." },
      "amazon.com": { "win_pct": 45, "attempt": true, "reason": "..." }
    }
  },
  "timestamp": "2026-04-05T10:04:03Z"
}
```

One event, all data. Extension and War Room receive simultaneously (both connected to same WebSocket).

### Step 8 — Stores scout result in DB `[Backend]`
Full result written to SQLite keyed by `product_name + timestamp`.

```sql
CREATE TABLE IF NOT EXISTS scout_scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_name TEXT NOT NULL,
    current_retailer TEXT NOT NULL,
    current_price REAL NOT NULL,
    prices_json TEXT NOT NULL,
    timing_json TEXT NOT NULL,
    win_probability_json TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Step 9 — Extension popup updates `[Frontend]`
Popup receives `scout_complete`, replaces spinner with minimal summary: best price found, buy now/wait, single "View full analysis" button. Popup stays minimal — full detail lives in War Room.

### Step 10 — User clicks View full analysis `[Frontend]`
Single click. No form, no input. Extension already has `product_name` from step 1. Passes as query param.

### Step 11 — Extension opens War Room tab `[Frontend]`
```javascript
chrome.tabs.create({ url: `http://localhost:3000/dashboard?product=${encodeURIComponent(product_name)}` })
```
Opens War Room (or focuses existing tab). War Room reads query param, auto-scrolls to product panel.

### Step 12 — War Room renders full analysis `[Frontend]`
Data already in React state from step 7 WebSocket. Panel renders instantly:
- Ranked price cards per retailer (cheapest first)
- Buy timing recommendation with reason
- Rex win probability badge per retailer
- "Let Rex Fight" button on each eligible retailer card

**Scout never calls Rex.** Rex is triggered only from the War Room "Let Rex Fight" button.

---

## 5. Intra-Agent Data Flow

```
Extension DOM extraction
    ↓
POST /scout/scan { product_name, current_price, retailer }
    ↓
asyncio.gather([
    scrape_retailers(5× Firecrawl) → raw markdown per retailer,
    scrape_price_history(1× Firecrawl) → CamelCamelCamel markdown
])
    ↓
asyncio.gather([
    grok_extract_prices(5× non-reasoning) → structured JSON per retailer,
    grok_analyze_history(1× reasoning) → timing JSON
])
    ↓
win_probability_scorer(per retailer, pure Python) → win_pct per retailer
    ↓
merge → single scout_complete payload
    ↓
WebSocket broadcast + SQLite write
```

---

## 6. Cross-Agent Data Flow

| Direction | Mechanism | Data | Purpose |
|-----------|-----------|------|---------|
| Scout → War Room | `scout_complete` WebSocket event | Full payload (prices, timing, win_probability) | Renders Price Analysis panel, timing card, Rex buttons |
| Scout → Rex | **Indirect** via War Room UI. User clicks "Let Rex Fight" → War Room sends `POST /rex/negotiate` with data from scout_complete stored in React state | `product_id`, `retailer`, `price_paid`, `current_price`, `price_gap`, `order_url` | Rex needs price evidence for negotiation |
| Scout → Shield | **None.** Independent agents. Different triggers. | — | — |
| Scout → Extension | `scout_complete` WebSocket event | Minimal summary for popup | "View full analysis" button |

---

## 7. Configuration

```env
# .env — Scout-specific entries
FIRECRAWL_API_KEYS=fc-key1,fc-key2,fc-key3
GROK_API_KEYS=xai-key1,xai-key2,xai-key3
GROK_BASE_URL=https://api.x.ai/v1
GROK_MODEL_FAST=grok-4-1-fast-non-reasoning
GROK_MODEL_REASONING=grok-4-1-fast-reasoning
DATABASE_PATH=backend/data/pricewar.db
```

---

## 8. File Structure (Scout-specific files within shared backend)

```
backend/
├── agents/
│   └── scout.py                 # Steps 4a–6d orchestration
├── services/
│   ├── firecrawl_pool.py        # Shared — key rotation
│   ├── grok_pool.py             # Shared — key rotation
│   └── win_probability.py       # Step 6a pure Python scorer
├── routes/
│   └── scout_routes.py          # POST /scout/scan
├── data/
│   └── retailer_policy_db.json  # Price match policies per retailer
extension/
├── manifest.json
├── content.js                   # DOM detection (step 1)
├── popup.html + popup.js        # Steps 2, 9, 10
└── background.js                # WebSocket connection, tab management
```

---

## 9. Error Handling

| Failure | Behavior |
|---------|----------|
| Firecrawl fails for 1 retailer | Skip that retailer, continue. Min 2 retailers needed. |
| CamelCamelCamel scrape fails | `timing` field returns `null`. Prices still display. |
| Grok returns invalid JSON | Retry once with same prompt. Still invalid → skip that retailer. |
| Grok reasoning invalid JSON | Retry once. Still invalid → `timing` returns `null`. |
| All Firecrawl keys rate-limited | Return `503` with `retry_after` header. |
| WebSocket disconnected | Still writes to DB. War Room fetches on reconnect via `GET /scout/history/{product_name}`. |

---

## 10. Shared Pydantic Models (used by Scout, Rex, Shield, War Room)

```python
# backend/db/models.py
from pydantic import BaseModel
from typing import Optional

class ScoutScanRequest(BaseModel):
    product_name: str
    current_price: float
    retailer: str

class RetailerPrice(BaseModel):
    retailer: str
    product_name: str
    price: float
    shipping: str
    in_stock: bool
    url: str
    win_pct: int

class TimingAnalysis(BaseModel):
    all_time_low: Optional[float]
    avg_price: Optional[float]
    is_at_low: bool
    recommendation: str          # "buy_now" | "wait"
    reason: str
    predicted_drop_in_days: Optional[int]

class WinProbability(BaseModel):
    headline_pct: int
    per_retailer: dict           # retailer → { win_pct, attempt, reason }

class ScoutCompleteEvent(BaseModel):
    type: str = "scout_complete"
    product_name: str
    current_retailer: str
    current_price: float
    prices: list[RetailerPrice]
    timing: Optional[TimingAnalysis]
    win_probability: WinProbability
    timestamp: str
```
