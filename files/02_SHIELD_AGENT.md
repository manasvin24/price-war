# SHIELD AGENT — Build Specification

> **Agent ID:** `shield`
> **Trigger:** User reaches any checkout page (extension auto-detects `/cart`, `/checkout`, `/payment`, `/order` URLs)
> **Purpose:** Dark pattern detection + removal at checkout pages
> **Diagram Reference:** Diagram 2 (Updated) — Steps 1–12

---

## 1. Overview

Shield fires passively — no user click required. The Chrome extension's background service worker monitors every tab URL via `chrome.tabs.onUpdated`. When it detects a checkout-related path, it auto-sends the URL to the backend. The backend scrapes the full checkout page via Firecrawl, runs RAG keyword retrieval against a local dark patterns knowledge base (`dark_patterns_kb.json`), feeds the page content + retrieved patterns to Grok for reasoning and classification, and broadcasts results via WebSocket. The extension then injects inline HUD banners directly onto the checkout page DOM, showing what was found and removed. Shield's savings are tracked separately from Rex in the War Room savings wallet.

---

## 2. Tools & Libraries

### 2.1 Firecrawl — Checkout Page Scraping

| Field | Detail |
|-------|--------|
| **Package** | `firecrawl-py==4.21.1` (same as Scout) |
| **Import** | `from firecrawl import Firecrawl` |
| **Why** | Scrapes the full checkout page including dynamically rendered content. Firecrawl waits 2 seconds for JavaScript-rendered content (lazy-loaded fees, dynamically injected checkboxes), scrolls down to reveal hidden elements, then extracts full markdown. |
| **Where** | Step 3 — scrapes checkout page with dynamic content wait. |
| **How** | Uses shared `FirecrawlPool` from `backend/services/firecrawl_pool.py`. Single scrape call per checkout URL. |

```python
# In agents/shield.py — step 3
async def scrape_checkout(checkout_url: str, pool: FirecrawlPool) -> str:
    fc = pool.next()
    result = fc.scrape(checkout_url, formats=['markdown'], wait_for=2000, actions=[
        {"type": "scroll", "direction": "down", "amount": 3}
    ])
    return result.get("markdown", "")
```

### 2.2 RAG Knowledge Base — Dark Patterns DB

| Field | Detail |
|-------|--------|
| **File** | `backend/data/dark_patterns_kb.json` |
| **Why** | A local JSON file containing 12 dark pattern definitions with signatures, examples, and keywords. This is NOT a vector DB — it's a simple keyword-scored retrieval. Keeps it fast and dependency-free. No embedding model needed. |
| **Where** | Step 4 — keyword retrieval against page markdown. Top 8 most relevant patterns selected. |
| **How** | Each pattern has a `keywords` array. The scorer counts keyword matches against the scraped page text. Top 8 scoring patterns are retrieved and formatted as structured context for Grok. |

```python
# backend/services/dark_patterns_rag.py
import json

def load_kb(path: str = "backend/data/dark_patterns_kb.json") -> list[dict]:
    with open(path) as f:
        return json.load(f)

def retrieve_patterns(page_markdown: str, kb: list[dict], top_k: int = 8) -> list[dict]:
    page_lower = page_markdown.lower()
    scored = []
    for pattern in kb:
        score = sum(1 for kw in pattern["keywords"] if kw.lower() in page_lower)
        if score > 0:
            scored.append((score, pattern))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [p for _, p in scored[:top_k]]
```

**`dark_patterns_kb.json` structure (12 patterns):**
```json
[
  {
    "name": "sneak_into_basket",
    "display_name": "Sneak Into Basket",
    "description": "Pre-checked add-on items or protection plans added to cart without explicit consent",
    "keywords": ["protection plan", "pre-checked", "added to cart", "warranty", "insurance", "pre-selected"],
    "signatures": ["input[type=checkbox][checked]", "protection plan", "added for you"],
    "examples": ["$29.99 Protection Plan (pre-checked)", "Extended warranty added to your order"],
    "severity": "high",
    "removable": true
  },
  {
    "name": "fake_urgency",
    "display_name": "Fake Urgency",
    "description": "Countdown timers, 'only X left' claims, or artificial scarcity signals at checkout",
    "keywords": ["only", "left", "hurry", "countdown", "limited", "expires", "timer", "selling fast"],
    "signatures": ["countdown", "timer", "only \\d+ left", "selling fast"],
    "examples": ["Only 2 left! Order soon", "Deal expires in 14:32"],
    "severity": "medium",
    "removable": false
  }
]
```

Full KB contains 12 patterns: `sneak_into_basket`, `fake_urgency`, `hidden_fees`, `forced_continuity`, `confirm_shaming`, `trick_questions`, `visual_interference`, `roach_motel`, `bait_and_switch`, `disguised_ads`, `friend_spam`, `privacy_zuckering`.

### 2.3 Grok (xAI) — Dark Pattern Reasoning

| Field | Detail |
|-------|--------|
| **Package** | `openai==1.82.0` (same shared SDK as Scout) |
| **Model** | `grok-4-1-fast-non-reasoning` |
| **Why** | Non-reasoning mode is sufficient here — Shield is classification, not prediction. Grok reads the page markdown and reasons against each retrieved KB pattern definition. It only flags something if there is explicit evidence in the page text. Fast response time matters because the user is on a checkout page. |
| **Where** | Step 6 — reasons against page content vs KB patterns, returns structured classification JSON. |
| **How** | Uses shared `GrokPool` from `backend/services/grok_pool.py`. Single inference call per checkout scan. |

### 2.4 FastAPI + WebSocket — Backend

| Field | Detail |
|-------|--------|
| **Same instance** as Scout — single FastAPI app, shared WebSocket manager. |
| **Endpoint** | `POST /shield/scan` |
| **Events** | `shield_results` (patterns found) or `shield_clean` (no patterns) |

### 2.5 SQLite — Persistence

| Field | Detail |
|-------|--------|
| **Same DB** as Scout — `backend/data/pricewar.db` |
| **Where** | Step 11 — stores scan result with pattern count, total_saved, and patterns JSON array. |
| **Why** | Populates War Room savings wallet with Shield's contribution. Tracked separately from Rex savings — by source. |

### 2.6 Chrome Extension — HUD Injection

| Field | Detail |
|-------|--------|
| **Where** | Step 9a — content script receives `shield_results` via WebSocket and injects inline banners directly into the checkout page DOM. |
| **Why** | User sees pattern warnings without leaving the checkout page. Removable patterns get auto-unchecked; non-removable ones get flagged with warning labels. |

---

## 3. API Endpoint

### `POST /shield/scan`

**Request body:**
```json
{
  "checkout_url": "https://www.bestbuy.com/checkout"
}
```

**Response:** `202 Accepted` — results arrive via WebSocket.

```json
{
  "status": "accepted",
  "checkout_url": "https://www.bestbuy.com/checkout"
}
```

---

## 4. Step-by-Step Flow (Diagram 2 Steps 1–12)

### Step 1 — Extension URL watcher fires `[Frontend]`
Chrome extension background service worker listens to every tab URL via `chrome.tabs.onUpdated`. When the URL contains `/cart`, `/checkout`, `/payment`, or `/order`, it automatically calls `POST /shield/scan`. No user click needed — Shield fires passively.

```javascript
// extension/background.js
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    const checkoutPatterns = ['/cart', '/checkout', '/payment', '/order'];
    if (checkoutPatterns.some(p => changeInfo.url.includes(p))) {
      fetch('http://localhost:8000/shield/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkout_url: changeInfo.url })
      });
    }
  }
});
```

### Step 2 — Extension sends minimal input `[Frontend]`
Extension sends only `{ checkout_url: window.location.href }` to backend. Nothing else — backend handles all intelligence. Keeps extension lightweight.

### Step 3 — Firecrawl scrapes checkout page `[Backend]`
Firecrawl is called with the URL. It waits 2 seconds for JavaScript-rendered content (lazy-loaded fees, dynamically injected checkboxes). Then scrolls the page down to trigger any scroll-dependent elements. Extracts full markdown.

```python
# agents/shield.py — step 3
async def scrape_checkout(url: str, pool: FirecrawlPool) -> str:
    fc = pool.next()
    result = fc.scrape(url, formats=['markdown'], wait_for=2000, actions=[
        {"type": "scroll", "direction": "down", "amount": 3}
    ])
    return result.get("markdown", "")
```

### Step 4 — RAG retrieval from knowledge base `[Backend]`
Scraped markdown text is scored against all 12 dark pattern entries in `dark_patterns_kb.json`. Each entry's `keywords` are keyword-matched against the page text. Top 8 scoring patterns are selected and formatted as structured context. This narrows what Grok needs to reason over and saves tokens.

```python
# agents/shield.py — step 4
patterns = retrieve_patterns(page_markdown, kb=load_kb(), top_k=8)
```

### Step 5 — Build Grok prompt `[Backend]`
Assembles: (a) full page markdown content truncated to 6000 chars, (b) the 8 retrieved KB patterns formatted with their signatures and examples. This becomes the complete input sent to Grok. No other context needed.

```python
# agents/shield.py — step 5
def build_shield_prompt(page_markdown: str, patterns: list[dict]) -> str:
    patterns_text = "\n\n".join([
        f"Pattern: {p['display_name']}\n"
        f"Description: {p['description']}\n"
        f"Signatures: {', '.join(p['signatures'])}\n"
        f"Examples: {', '.join(p['examples'])}\n"
        f"Severity: {p['severity']}\n"
        f"Removable: {p['removable']}"
        for p in patterns
    ])
    return f"""You are a dark pattern detector for checkout pages. Analyze this checkout page
and check for each pattern listed below. Only flag a pattern if there is EXPLICIT evidence
in the page text. For each finding return structured JSON.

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
{page_markdown[:6000]}"""
```

### Step 6 — Grok reasons and classifies `[Backend]`
Grok `grok-4-1-fast-non-reasoning` reads page markdown and reasons against each retrieved pattern definition. Only flags if explicit evidence exists. Returns structured JSON per finding with: `pattern_name`, `severity`, `evidence`, `explanation`, `cost`, `removable`, `action`.

```python
# agents/shield.py — step 6
async def detect_patterns(prompt: str, pool: GrokPool) -> list[dict]:
    client = pool.next()
    response = await client.chat.completions.create(
        model="grok-4-1-fast-non-reasoning",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.1,
        response_format={"type": "json_object"}
    )
    content = response.choices[0].message.content
    return json.loads(content)
```

### Step 7 — Backend evaluates Grok output `[Backend]`
Parses Grok's JSON response. Checks if `patterns_found` array is empty or not. Routes to two different broadcast events:
- **Patterns found** → `shield_results`
- **Nothing found** → `shield_clean`

Also calculates `total_saved` by summing cost of all removable patterns.

```python
# agents/shield.py — step 7
if patterns_found:
    total_saved = sum(p["cost"] for p in patterns_found if p["removable"])
    event = {
        "type": "shield_results",
        "patterns": patterns_found,
        "total_saved": total_saved,
        "checkout_url": checkout_url
    }
else:
    event = {
        "type": "shield_clean",
        "checkout_url": checkout_url
    }
```

### Step 8a — WebSocket broadcast: `shield_results` `[Both]`
Backend broadcasts the results. Each pattern object contains all fields Grok returned. Extension receives this on its persistent WebSocket connection.

**WebSocket event:**
```json
{
  "type": "shield_results",
  "checkout_url": "https://www.bestbuy.com/checkout",
  "patterns": [
    {
      "pattern_name": "sneak_into_basket",
      "severity": "high",
      "evidence": "Protection plan $29.99 was pre-checked",
      "explanation": "Pre-selected add-on increases cart total without explicit consent",
      "cost": 29.99,
      "removable": true,
      "action": "uncheck"
    },
    {
      "pattern_name": "fake_urgency",
      "severity": "medium",
      "evidence": "Only 2 left! countdown timer detected",
      "explanation": "Artificial scarcity signal pressuring purchase",
      "cost": 0,
      "removable": false,
      "action": "flag"
    }
  ],
  "total_saved": 29.99,
  "timestamp": "2026-04-05T10:15:00Z"
}
```

### Step 8b — WebSocket broadcast: `shield_clean` `[Both]`
If no patterns found, broadcasts clean event.

```json
{
  "type": "shield_clean",
  "checkout_url": "https://www.bestbuy.com/checkout",
  "timestamp": "2026-04-05T10:15:00Z"
}
```

### Step 9a — Shield HUD injection `[Frontend]`
Extension content script receives `shield_results` and injects banners directly into the checkout page DOM:

**For removable patterns:** Finds the matching DOM element using the evidence text, unchecks it or removes it, inserts a small inline banner above explaining what was removed and how much was saved.

**For non-removable patterns (e.g., fake timers):** Adds a yellow warning label inline next to the element.

```javascript
// extension/content.js — step 9a
function injectShieldBanners(patterns) {
  patterns.forEach(pattern => {
    const banner = document.createElement('div');
    banner.className = 'pricewar-shield-banner';
    banner.dataset.severity = pattern.severity;

    if (pattern.removable) {
      banner.innerHTML = `
        <span class="shield-icon">🛡️</span>
        <span class="shield-label">${pattern.pattern_name}</span>
        <span class="shield-detail">${pattern.evidence} — Removed. Saved $${pattern.cost}</span>
        <button class="shield-dismiss" onclick="this.parentElement.remove()">×</button>
      `;
      // Try to uncheck any pre-checked boxes
      const checkboxes = document.querySelectorAll('input[type="checkbox"][checked]');
      checkboxes.forEach(cb => {
        if (pattern.evidence.toLowerCase().includes(cb.parentElement?.textContent?.toLowerCase()?.trim())) {
          cb.checked = false;
        }
      });
    } else {
      banner.innerHTML = `
        <span class="shield-icon">⚠️</span>
        <span class="shield-label">${pattern.pattern_name}</span>
        <span class="shield-detail">${pattern.evidence}</span>
      `;
    }
    // Inject at top of checkout form
    const checkoutForm = document.querySelector('form, [class*="checkout"], [class*="cart"]');
    if (checkoutForm) checkoutForm.prepend(banner);
  });
}
```

### Step 9b — Clean badge shown `[Frontend]`
If `shield_clean` received, extension icon gets a small green shield badge — "Checkout looks clean." No HUD overlay, no disruption.

### Step 10 — HUD renders per-pattern banners `[Frontend]`
Each banner shows: pattern name, severity badge (color-coded), exact evidence text, dollar amount saved if removable. Banners appear inline above the relevant page element — not as a separate popup. Dismissible individually.

### Step 11 — Backend writes shield event to DB `[Backend]`
Stores scan result in SQLite.

```sql
CREATE TABLE IF NOT EXISTS shield_scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    checkout_url TEXT NOT NULL,
    pattern_count INTEGER NOT NULL,
    total_saved REAL NOT NULL,
    patterns_json TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Step 12 — War Room and extension badge update `[Frontend]`
Two things happen simultaneously:
- **Extension icon badge:** Shows "$41 saved" in red text.
- **War Room dashboard** (if open): Savings counter ticks up by `total_saved`, battle feed adds "Shield blocked 2 patterns at checkout", savings wallet breakdown updates the Shield category.

---

## 5. Intra-Agent Data Flow

```
Extension URL watcher (background.js)
    ↓
POST /shield/scan { checkout_url }
    ↓
Firecrawl scrape (wait 2s, scroll) → full page markdown
    ↓
RAG keyword retrieval → top 8 matching patterns from dark_patterns_kb.json
    ↓
Build Grok prompt (page markdown + retrieved patterns)
    ↓
Grok grok-4-1-fast-non-reasoning → structured JSON array of findings
    ↓
Evaluate: patterns found? → shield_results OR shield_clean
    ↓
Calculate total_saved (sum of removable pattern costs)
    ↓
WebSocket broadcast + SQLite write
    ↓
Extension injects HUD banners OR shows clean badge
```

---

## 6. Cross-Agent Data Flow

| Direction | Mechanism | Data | Purpose |
|-----------|-----------|------|---------|
| Shield → War Room | `shield_results`/`shield_clean` WebSocket event | patterns array, total_saved, checkout_url | Updates savings wallet (Shield category), battle feed entry, shield scan card |
| Shield → Extension | Same WebSocket event | patterns array | HUD injection, badge update |
| Shield → Scout | **None.** Independent agents. | — | — |
| Shield → Rex | **None.** Shield savings are separate from Rex savings. Both feed into the same War Room savings wallet but are tracked independently by source. | — | — |

---

## 7. Configuration

```env
# .env — Shield-specific entries (most config shared with Scout)
DARK_PATTERNS_KB_PATH=backend/data/dark_patterns_kb.json
SHIELD_MAX_PAGE_CHARS=6000
SHIELD_RAG_TOP_K=8
# Grok and Firecrawl keys shared from Scout config
```

---

## 8. File Structure (Shield-specific files within shared backend)

```
backend/
├── agents/
│   └── shield.py                # Steps 3–7 orchestration
├── services/
│   ├── firecrawl_pool.py        # Shared with Scout + Rex
│   ├── grok_pool.py             # Shared with Scout + Rex
│   └── dark_patterns_rag.py     # Step 4 — keyword retrieval
├── routes/
│   └── shield_routes.py         # POST /shield/scan
├── data/
│   └── dark_patterns_kb.json    # 12 dark pattern definitions
extension/
├── background.js                # URL watcher (step 1) — shared with Scout
├── content.js                   # HUD injection (step 9a) — Shield-specific functions
└── shield.css                   # Banner styling (injected into page)
```

---

## 9. Error Handling

| Failure | Behavior |
|---------|----------|
| Firecrawl scrape fails | Broadcast `shield_clean` with `"note": "scan_failed"`. Don't block checkout. |
| Grok returns invalid JSON | Retry once. Still invalid → `shield_clean`. Never block the user. |
| No patterns in KB match (all scores = 0) | Skip Grok call entirely. Broadcast `shield_clean`. |
| WebSocket disconnected | Still writes to DB. War Room picks up on reconnect. Extension icon won't update until reconnected. |
| DOM injection fails (element not found) | Log to console, skip that pattern's banner. Other banners still inject. |

**Critical principle:** Shield NEVER blocks checkout flow. If anything fails, it degrades gracefully to `shield_clean`.

---

## 10. Shared Pydantic Models

```python
# backend/db/models.py — Shield additions
class ShieldScanRequest(BaseModel):
    checkout_url: str

class DarkPatternFinding(BaseModel):
    pattern_name: str
    severity: str                # "critical" | "high" | "medium" | "low"
    evidence: str
    explanation: str
    cost: float
    removable: bool
    action: str                  # "uncheck" | "flag" | "warn"

class ShieldResultsEvent(BaseModel):
    type: str = "shield_results"
    checkout_url: str
    patterns: list[DarkPatternFinding]
    total_saved: float
    timestamp: str

class ShieldCleanEvent(BaseModel):
    type: str = "shield_clean"
    checkout_url: str
    timestamp: str
```
