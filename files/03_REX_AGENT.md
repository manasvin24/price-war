# REX AGENT — Build Specification

> **Agent ID:** `rex`
> **Trigger:** User clicks "Scan Orders" in War Room (history scan) → then clicks "Let Rex Fight" on an eligible product card (negotiation)
> **Purpose:** Phase 1: Scan order history for retroactive price adjustments. Phase 2: Negotiate with retailers via live chat (Browser Use) or phone call (Bolna voice).
> **Diagram Reference:** Diagram 3 (Updated) — Steps 1–19

---

## 1. Overview

Rex is a two-phase agent. **Phase 1 (History Scan):** The user provides a retailer name + order URLs from their War Room dashboard. Rex launches Browser Use with the user's OAuth session cookie to navigate their order history page. For each order, Firecrawl scrapes the current price of the same product today, and the retailer policy DB provides the return window. Grok `grok-4-1-fast-reasoning` evaluates eligibility per order. Results are broadcast to War Room, which renders product cards — ELIGIBLE (green, with "Let Rex Fight" button) or NOT_ELIGIBLE (gray, disabled). **Phase 2 (Negotiation):** When the user clicks "Let Rex Fight" on an eligible card, Rex determines the best channel (live chat via Browser Use, or phone via Bolna). It then negotiates in real time, streaming every message to the War Room battle feed. After the negotiation concludes, Grok parses the full transcript, extracts the outcome, and updates the product card and savings wallet.

---

## 2. Tools & Libraries

### 2.1 Browser Use — Interactive Browser Automation

| Field | Detail |
|-------|--------|
| **Package** | `browser-use==0.12.6` |
| **Why** | Firecrawl cannot access order history pages (behind login). Browser Use navigates as the user using their OAuth session cookie. Also used for Rex Chat — opening retailer live chat windows and sending/receiving messages. |
| **Where** | Step 2 (navigate order history), Step 13a (open retailer live chat, conduct negotiation). |
| **Constraint** | **3 concurrent sessions max.** Rex history scan uses 1 session. Rex negotiation uses 1 session per active battle. Never exceed 3 total across all agents. |
| **How** | Browser Use initialized with session cookie. Agent navigates order history, extracts data. For negotiation, opens retailer live chat and conducts conversation. |

```python
# agents/rex.py — Browser Use initialization
from browser_use import Agent, Browser, BrowserConfig

async def create_browser_session(session_cookie: str, domain: str) -> Browser:
    config = BrowserConfig(
        headless=True,
        cookies=[{"name": "session", "value": session_cookie, "domain": domain}]
    )
    return Browser(config=config)
```

### 2.2 Firecrawl — Current Price Scraping

| Field | Detail |
|-------|--------|
| **Package** | `firecrawl-py==4.21.1` (same as Scout/Shield) |
| **Why** | For each product in order history, scrapes current price at same retailer today. Gives price gap (price_paid vs current_price). Cannot use Browser Use — would waste concurrent sessions. |
| **Where** | Step 3 — parallel current price fetches. |
| **How** | Uses shared `FirecrawlPool`. One scrape per product. |

### 2.3 Retailer Policy DB — Return Window Rules

| Field | Detail |
|-------|--------|
| **File** | `backend/data/retailer_policy_db.json` (shared with Scout's win probability scorer) |
| **Why** | Each retailer has different price adjustment policies. Rex needs window_days to determine eligibility. |
| **Where** | Step 3 — read alongside Firecrawl price scrape. |

```json
{
  "amazon.com": { "price_match": true, "window_days": 30, "method": "chat", "chat_url": "https://www.amazon.com/gp/help/customer/contact-us" },
  "bestbuy.com": { "price_match": true, "window_days": 15, "method": "chat", "chat_url": "https://www.bestbuy.com/support/contact" },
  "target.com": { "price_match": true, "window_days": 14, "method": "chat", "chat_url": "https://www.target.com/contact-us" },
  "walmart.com": { "price_match": false, "window_days": 0, "method": "none" },
  "newegg.com": { "price_match": true, "window_days": 30, "method": "chat", "chat_url": "https://www.newegg.com/promotions/live-chat" }
}
```

### 2.4 Grok (xAI) — Eligibility + Outcome Parsing

| Field | Detail |
|-------|--------|
| **Package** | `openai==1.82.0` (same shared SDK) |
| **Models** | `grok-4-1-fast-reasoning` for both eligibility evaluation (step 5) and outcome parsing (step 15) |
| **Why** | Reasoning mode for eligibility — requires nuanced policy interpretation. Reasoning again for outcome parsing — full transcript interpretation for success/failure + exact savings. |
| **Where** | Step 5, Step 15. |

### 2.5 Bolna — Voice Negotiation (Phone Calls)

| Field | Detail |
|-------|--------|
| **API** | `https://api.bolna.ai/call` (hosted API) |
| **Why** | When retailer live chat is unavailable or unresponsive, Rex falls back to phone call. Bolna handles ASR (Deepgram) + TTS (ElevenLabs) + telephony. |
| **Where** | Step 13b — phone call to retailer customer service. |
| **Credits** | 2000 minutes available. |
| **Transcription** | Deepgram transcribes in real time. Each chunk broadcast via WebSocket → War Room shows live transcript. |

```python
# backend/services/bolna_client.py
import httpx

class BolnaClient:
    def __init__(self, api_key: str, agent_id: str):
        self.api_key = api_key
        self.agent_id = agent_id
        self.base_url = "https://api.bolna.ai"

    async def initiate_call(self, phone: str, user_data: dict) -> str:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{self.base_url}/call",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "agent_id": self.agent_id,
                    "recipient_phone_number": phone,
                    "user_data": user_data
                }
            )
            return response.json().get("call_id")
```

### 2.6 Deepgram — Real-time Transcription

| Field | Detail |
|-------|--------|
| **Integration** | Through Bolna's built-in ASR pipeline. No separate SDK needed. |
| **Where** | Step 13b — transcribes Bolna voice calls. |

### 2.7 FastAPI + WebSocket + SQLite — Shared Infrastructure

Same instance as Scout/Shield. Events: `scan_complete`, `rex_start`, `rex_progress`, `rex_done`.

---

## 3. API Endpoints

### `POST /rex/history` — Phase 1: Order History Scan

```json
{
  "retailer": "bestbuy.com",
  "order_urls": ["https://www.bestbuy.com/account/orders"],
  "session_cookie": "user_oauth_session_token"
}
```

Response: `202 Accepted`. Results via `scan_complete` WebSocket event.

### `POST /rex/negotiate` — Phase 2: Negotiate Single Product

```json
{
  "product_id": 42,
  "retailer": "bestbuy.com",
  "price_paid": 349.99,
  "current_price": 279.99,
  "price_gap": 70.00,
  "order_url": "https://www.bestbuy.com/account/orders/12345"
}
```

Response: `202 Accepted`. Progress streams via `rex_start`, `rex_progress`, `rex_done`.

---

## 4. Step-by-Step Flow (Diagram 3 Steps 1–19)

### PHASE 1: ORDER HISTORY SCAN (Steps 1–9)

### Step 1 — Receive scan request `[Backend]`
`POST /rex/history` receives `{ retailer, order_urls, session_cookie }`. FastAPI validates and kicks off History agent as async background task.

### Step 2 — Browser Use launches `[Backend]`
Opens real browser with user's OAuth session cookie. Navigates to order history page. **Firecrawl cannot do this** — behind login.

### Step 3 — Parallel data fetches `[Backend]`
Two things happen simultaneously per product:
- **(a) Firecrawl** scrapes current price of same product on same retailer today
- **(b) Retailer Policy DB** read for return window in days

```python
async def fetch_comparison_data(order: dict, retailer: str, pool: FirecrawlPool, policy_db: dict):
    current_price = await scrape_current_price(order["product_name"], retailer, pool)
    policy = policy_db.get(retailer, {"window_days": 0})
    days_since = (datetime.now() - order["order_date"]).days
    return {
        **order,
        "current_price": current_price,
        "window_days": policy["window_days"],
        "days_since_purchase": days_since,
        "days_remaining": max(0, policy["window_days"] - days_since),
        "retailer_method": policy.get("method", "chat")
    }
```

### Step 4 — Build Grok prompt `[Backend]`
Assembles all inputs into structured prompt: price paid, order date, current price, days since purchase, retailer window policy.

### Step 5 — Grok evaluates eligibility `[Backend]`

**Grok prompt:**
```
You are a price adjustment eligibility evaluator. For each order,
determine if the customer qualifies for a retroactive price adjustment.

Consider: retailer return window policy, days since purchase,
price difference, product qualification.

Return ONLY valid JSON array:
[
  {
    "product_id": <id>,
    "eligible": <true/false>,
    "savings": <dollar_amount>,
    "days_remaining": <number>,
    "reason": "<1 sentence explanation>"
  }
]

Orders:
{orders_with_comparison_data}
```

**Model:** `grok-4-1-fast-reasoning`. Runs once per scan batch (all orders in single call).

### Step 6 — Write to SQLite `[Backend]`

```sql
CREATE TABLE IF NOT EXISTS rex_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_name TEXT NOT NULL,
    retailer TEXT NOT NULL,
    price_paid REAL NOT NULL,
    current_price REAL NOT NULL,
    savings REAL NOT NULL,
    status TEXT NOT NULL,          -- ELIGIBLE | NOT_ELIGIBLE | REX_ACTIVE | SUCCESS | FAILED
    days_remaining INTEGER,
    reason TEXT,
    order_url TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Step 7 — WebSocket broadcast: `scan_complete` `[Both]`

```json
{
  "type": "scan_complete",
  "products": [
    {
      "product_id": 42,
      "product_name": "Sony WH-1000XM5",
      "retailer": "bestbuy.com",
      "price_paid": 349.99,
      "current_price": 306.99,
      "savings": 43.00,
      "status": "ELIGIBLE",
      "days_remaining": 3,
      "reason": "Window closes in 3 days — price dropped $43"
    }
  ],
  "timestamp": "2026-04-05T10:20:00Z"
}
```

### Step 8 — War Room renders product cards `[Frontend]`
- **ELIGIBLE:** Green border, savings shown, "Let Rex Fight" button active.
- **NOT_ELIGIBLE:** Gray, reason shown, button disabled.

### Step 9 — User clicks eligible product `[Frontend]`
Click handler reads `product_id` + all fields from React state. Modal/inline expansion shows details. User confirms: "Send Rex to fight for $43".

---

### PHASE 2: NEGOTIATION (Steps 10–19)

### Step 10 — POST to Rex endpoint `[Frontend]`
`POST /rex/negotiate` with `{ product_id, retailer, price_paid, current_price, price_gap, order_url }`. All from War Room state — no re-scraping.

### Step 11 — WebSocket broadcast: `rex_start` `[Both]`
```json
{ "type": "rex_start", "product_id": 42 }
```
Card status → `REX ACTIVE` with pulsing animation.

### Step 12 — Determine Rex action type `[Backend]`
Checks retailer policy: chat available → Browser Use. Chat unavailable or fails → Bolna voice.

```python
async def choose_channel(retailer: str, policy_db: dict) -> str:
    method = policy_db.get(retailer, {}).get("method", "chat")
    if method == "chat" and policy_db[retailer].get("chat_url"):
        return "browser_use"
    return "bolna_voice"
```

### Step 13a — Rex Chat (Browser Use) `[Backend]`
Browser Use opens retailer live chat URL. Rex sends messages, waits for replies, handles objections. Each message broadcast via WebSocket → War Room battle feed updates real time.

**Negotiation script (injected as Browser Use agent task):**
1. Greet agent politely
2. Explain recent purchase + noticed price drop
3. Present ${price_gap} evidence with competitor prices
4. Ask for price adjustment or store credit
5. If refused, mention competitor prices from Scout data
6. Persistent but polite — max 3 attempts

### Step 13b — Rex Voice (Bolna + Deepgram) `[Backend]`
Bolna initiates call. Deepgram transcribes real-time. Each transcript chunk broadcast via WebSocket. War Room shows live scrolling transcript in battle feed.

### Step 14 — WebSocket broadcast: `rex_progress` `[Both]`
```json
{
  "type": "rex_progress",
  "product_id": 42,
  "message": "Presenting $43 evidence to Best Buy agent..."
}
```

### Step 15 — Grok parses outcome `[Backend]`

**Grok prompt:**
```
You are a negotiation outcome analyzer. Read this transcript
and extract the result.

Return ONLY valid JSON:
{
  "success": <true/false>,
  "savings": <dollar_amount_or_0>,
  "outcome_summary": "<1-2 sentence summary>",
  "next_steps": "<follow-up actions needed>"
}

Transcript:
{full_transcript}
```

**Model:** `grok-4-1-fast-reasoning`

### Step 16 — Update SQLite status `[Backend]`
Row updated: status → SUCCESS/FAILED, savings → final amount, reason → outcome_summary.

### Step 17 — WebSocket broadcast: `rex_done` `[Both]`
```json
{
  "type": "rex_done",
  "product_id": 42,
  "success": true,
  "savings": 43.00,
  "message": "Best Buy agreed to a $43 price adjustment"
}
```

### Step 18 — Product card final state `[Frontend]`
- **SUCCESS:** Green badge, savings shown, summary below card.
- **FAILED:** Red badge, reason shown, option for voice call retry.

### Step 19 — Global War Room counters `[Frontend]`
On `rex_done` where `success: true`: savings counter animated up, win streak +1, savings wallet adds to retailer bucket.

---

## 5. Intra-Agent Data Flow

```
PHASE 1:
POST /rex/history → Browser Use (order history) → Firecrawl (current prices)
    → Policy DB (window_days) → Grok reasoning (eligibility)
    → SQLite → WebSocket scan_complete → War Room cards

PHASE 2:
POST /rex/negotiate → rex_start broadcast
    → Channel selection (Browser Use chat OR Bolna voice)
    → Negotiation loop (rex_progress broadcasts)
    → Grok reasoning (outcome parsing) → SQLite update
    → WebSocket rex_done → War Room card + savings update
```

---

## 6. Cross-Agent Data Flow

| Direction | Mechanism | Data | Purpose |
|-----------|-----------|------|---------|
| Scout → Rex | **Indirect** via War Room UI. Scout's competitor prices used as negotiation evidence. | price_gap, competitor URLs | Rex cites these during negotiation |
| Rex → War Room | `scan_complete`, `rex_start`, `rex_progress`, `rex_done` events | Scan results, live messages, outcomes | History cards, battle feed, savings |
| Rex → Scout | **Feedback loop.** `rex_outcomes` table feeds Scout's win probability scorer. | success, retailer, method | Improves future win predictions |
| Rex → Shield | **None.** Independent. | — | — |

---

## 7. Browser Use Session Manager

**Critical: 3 concurrent sessions max across entire project.**

```python
# backend/services/browser_session_manager.py
import asyncio

class BrowserSessionManager:
    def __init__(self, max_sessions: int = 3):
        self._semaphore = asyncio.Semaphore(max_sessions)
        self._active = 0

    async def acquire(self):
        await self._semaphore.acquire()
        self._active += 1

    def release(self):
        self._semaphore.release()
        self._active -= 1

    @property
    def available(self) -> int:
        return 3 - self._active
```

**Allocation:** 1 scan + 2 negotiations max. OR 0 scans + 3 negotiations.

---

## 8. Rex Outcomes → Scout Feedback Loop

```sql
CREATE TABLE IF NOT EXISTS rex_outcomes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    retailer TEXT NOT NULL,
    success BOOLEAN NOT NULL,
    savings REAL NOT NULL,
    method TEXT NOT NULL,          -- "chat" | "voice"
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

Scout reads this for per-retailer historical win rates:
```python
async def get_win_rates(db) -> dict:
    rows = await db.execute_fetchall("""
        SELECT retailer,
               CAST(SUM(CASE WHEN success THEN 1 ELSE 0 END) AS FLOAT) / COUNT(*) as win_rate
        FROM rex_outcomes GROUP BY retailer
    """)
    return {row["retailer"]: row["win_rate"] for row in rows}
```

---

## 9. Configuration

```env
BOLNA_API_KEY=bolna_api_key_here
BOLNA_AGENT_ID=pricewar_rex_agent_uuid
BROWSER_USE_MAX_SESSIONS=3
REX_MAX_NEGOTIATION_ATTEMPTS=3
RETAILER_PHONES={"bestbuy.com":"+18001234567","amazon.com":"+18882345678"}
```

---

## 10. File Structure

```
backend/
├── agents/
│   └── rex.py                   # Steps 1–19 orchestration
├── services/
│   ├── firecrawl_pool.py        # Shared
│   ├── grok_pool.py             # Shared
│   ├── bolna_client.py          # Bolna API wrapper
│   ├── browser_session_manager.py # 3-session semaphore
│   └── win_probability.py       # Shared — Rex feeds this
├── routes/
│   └── rex_routes.py            # POST /rex/history, POST /rex/negotiate
```

---

## 11. Error Handling

| Failure | Behavior |
|---------|----------|
| All 3 Browser Use sessions occupied | Queue request. Broadcast `rex_queued`. War Room shows "Waiting for session..." |
| Browser Use can't find order history | `scan_complete` with empty products + error message. |
| Firecrawl can't get current price | Skip product. Mark `NOT_ELIGIBLE`, reason: "Could not verify current price". |
| Grok invalid JSON | Retry once. Still invalid → all products `NOT_ELIGIBLE`. |
| Chat unresponsive (30s timeout) | Fall back to Bolna voice. |
| 3 chat attempts exhausted, all refused | Mark `FAILED`. Suggest voice call. |
| Bolna call fails | Mark `FAILED`, reason: "Could not reach retailer". |
| WebSocket down during negotiation | Rex finishes, writes to DB. War Room picks up on reconnect. |

---

## 12. Shared Pydantic Models

```python
# backend/db/models.py — Rex additions
class RexHistoryRequest(BaseModel):
    retailer: str
    order_urls: list[str]
    session_cookie: str

class RexNegotiateRequest(BaseModel):
    product_id: int
    retailer: str
    price_paid: float
    current_price: float
    price_gap: float
    order_url: str

class RexProduct(BaseModel):
    product_id: int
    product_name: str
    retailer: str
    price_paid: float
    current_price: float
    savings: float
    status: str              # ELIGIBLE | NOT_ELIGIBLE | REX_ACTIVE | SUCCESS | FAILED
    days_remaining: Optional[int]
    reason: str

class ScanCompleteEvent(BaseModel):
    type: str = "scan_complete"
    products: list[RexProduct]
    timestamp: str

class RexStartEvent(BaseModel):
    type: str = "rex_start"
    product_id: int

class RexProgressEvent(BaseModel):
    type: str = "rex_progress"
    product_id: int
    message: str

class RexDoneEvent(BaseModel):
    type: str = "rex_done"
    product_id: int
    success: bool
    savings: float
    message: str
```
