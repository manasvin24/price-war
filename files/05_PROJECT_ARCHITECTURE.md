# PRICEWAR — Project Architecture & Integration Guide

> **Developer-friendly overview of the entire system.**
> Read this first. Then read agent-specific markdowns for implementation details.

---

## 1. What PriceWar Is

PriceWar is an AI-powered consumer advocacy platform with three agents and a central dashboard:

- **Scout** — price comparison + price history + buy timing prediction
- **Shield** — dark pattern detection + removal at checkout
- **Rex** — retroactive price adjustment scanning + live negotiation (chat or voice)
- **War Room** — real-time command center dashboard

All agents share a single FastAPI backend, a single SQLite database, and a single WebSocket connection. The Chrome extension triggers Scout and Shield. The War Room triggers Rex.

---

## 2. Tech Stack (Pinned Versions)

### Backend (Python 3.11+)

| Package | Version | Purpose |
|---------|---------|---------|
| `fastapi` | `0.115.12` | API server + WebSocket |
| `uvicorn` | `0.34.2` | ASGI server |
| `openai` | `1.82.0` | Grok API via OpenAI-compatible SDK |
| `firecrawl-py` | `4.21.1` | Web scraping (returns markdown) |
| `browser-use` | `0.12.6` | Interactive browser automation (login-required pages + live chat) |
| `aiosqlite` | `0.21.0` | Async SQLite |
| `httpx` | `0.28.1` | Async HTTP client (Bolna API calls) |
| `pydantic` | `2.10.5` | Data validation + models |
| `python-dotenv` | `1.0.1` | Environment variable loading |

### Frontend (Node 20+)

| Package | Version | Purpose |
|---------|---------|---------|
| `react` | `18.3.1` | UI framework |
| `react-dom` | `18.3.1` | DOM rendering |
| `vite` | `6.2.0` | Dev server + bundler |
| `tailwindcss` | `3.4.17` | Utility CSS + dark mode |
| `framer-motion` | `11.18.0` | Animations (savings counter, Rex pulse) |
| `lucide-react` | `0.469.0` | Icons |
| `recharts` | `2.15.0` | Charts (retailer difficulty, savings breakdown) |

### Chrome Extension

| Field | Detail |
|-------|--------|
| Manifest | V3 |
| Permissions | `activeTab`, `tabs`, `storage` |
| Content scripts | Run on all URLs (product detection, Shield HUD injection) |
| Background | Service worker (WebSocket connection, URL monitoring) |

### External APIs

| Service | Base URL | Auth | Purpose |
|---------|----------|------|---------|
| **xAI Grok** | `https://api.x.ai/v1` | Bearer token (API key) | ALL LLM inference |
| **Firecrawl** | `https://api.firecrawl.dev/v2` | API key in constructor | Web scraping |
| **Bolna** | `https://api.bolna.ai` | Bearer token | Voice calls for Rex |

### LLM Models (Grok Only — No Claude)

| Model String | Mode | Used By | Purpose |
|--------------|------|---------|---------|
| `grok-4-1-fast-non-reasoning` | Fast, no thinking tokens | Scout (price extraction), Shield (pattern classification) | Structured JSON extraction, classification |
| `grok-4-1-fast-reasoning` | Reasoning with thinking tokens | Scout (buy timing prediction), Rex (eligibility evaluation, outcome parsing) | Prediction, nuanced judgment, transcript analysis |

---

## 3. Project Directory Structure

```
pricewar/
├── backend/
│   ├── main.py                          # FastAPI app entry — mounts all routes, starts WS
│   ├── config.py                        # Loads .env, creates pool instances
│   ├── requirements.txt                 # Pinned Python deps
│   ├── agents/
│   │   ├── scout.py                     # Scout orchestration (steps 4a–6d)
│   │   ├── shield.py                    # Shield orchestration (steps 3–7)
│   │   └── rex.py                       # Rex orchestration (steps 1–19, both phases)
│   ├── routes/
│   │   ├── scout_routes.py              # POST /scout/scan
│   │   ├── shield_routes.py             # POST /shield/scan
│   │   └── rex_routes.py               # POST /rex/history, POST /rex/negotiate
│   ├── services/
│   │   ├── firecrawl_pool.py            # Firecrawl API key rotation (shared)
│   │   ├── grok_pool.py                 # Grok API key rotation (shared)
│   │   ├── win_probability.py           # Win probability scorer (shared Scout ↔ Rex)
│   │   ├── dark_patterns_rag.py         # Shield KB retrieval
│   │   ├── bolna_client.py              # Bolna voice call API wrapper
│   │   └── browser_session_manager.py   # 3-session semaphore (shared)
│   ├── ws/
│   │   └── manager.py                   # WebSocket connection manager
│   ├── db/
│   │   ├── database.py                  # SQLite init + connection
│   │   └── models.py                    # ALL Pydantic models (shared across agents)
│   └── data/
│       ├── pricewar.db                  # SQLite database (auto-created)
│       ├── retailer_policy_db.json      # Retailer price match policies
│       └── dark_patterns_kb.json        # 12 dark pattern definitions
├── warroom/
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── index.html
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── hooks/
│       │   ├── useWebSocket.js
│       │   └── useTheme.js
│       ├── context/
│       │   └── PriceWarContext.jsx       # Global state (useReducer)
│       ├── components/
│       │   ├── layout/ (Header, StatsBar)
│       │   ├── scout/ (ScoutPanel, PriceCard, TimingCard)
│       │   ├── rex/ (RexPanel, BattleFeed, RetailerDifficulty, HistoryScanner)
│       │   ├── shield/ (ShieldPanel)
│       │   ├── savings/ (SavingsWallet)
│       │   └── shared/ (Badge, AnimatedCounter, ThemeToggle)
│       └── styles/
│           └── globals.css              # CSS variables (dark + light)
├── extension/
│   ├── manifest.json                    # Manifest V3
│   ├── background.js                    # Service worker (WS, URL watcher)
│   ├── content.js                       # DOM detection (Scout), HUD injection (Shield)
│   ├── popup.html                       # Extension popup
│   ├── popup.js                         # Popup logic
│   └── shield.css                       # Injected HUD styles
├── .env                                 # All API keys + config
└── README.md
```

---

## 4. Shared Infrastructure

### 4.1 Single FastAPI App (backend/main.py)

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes.scout_routes import router as scout_router
from routes.shield_routes import router as shield_router
from routes.rex_routes import router as rex_router
from ws.manager import WebSocketManager
from db.database import init_db
from config import settings

app = FastAPI(title="PriceWar Backend")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

ws_manager = WebSocketManager()

app.include_router(scout_router, prefix="/scout", tags=["scout"])
app.include_router(shield_router, prefix="/shield", tags=["shield"])
app.include_router(rex_router, prefix="/rex", tags=["rex"])

@app.websocket("/ws")
async def websocket_endpoint(websocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # Keep connection alive
    except:
        ws_manager.disconnect(websocket)

@app.on_event("startup")
async def startup():
    await init_db(settings.DATABASE_PATH)
```

### 4.2 WebSocket Manager (backend/ws/manager.py)

```python
from fastapi import WebSocket
import json

class WebSocketManager:
    def __init__(self):
        self.connections: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.connections.append(ws)

    def disconnect(self, ws: WebSocket):
        self.connections.remove(ws)

    async def broadcast(self, data: dict):
        message = json.dumps(data)
        for ws in self.connections:
            try:
                await ws.send_text(message)
            except:
                self.disconnect(ws)
```

Both the Chrome extension AND the War Room dashboard connect to the same `ws://localhost:8000/ws`. All events reach both consumers simultaneously.

### 4.3 SQLite Database (backend/db/database.py)

```python
import aiosqlite

_db = None

async def init_db(path: str):
    global _db
    _db = await aiosqlite.connect(path)
    _db.row_factory = aiosqlite.Row
    await _db.executescript("""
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
        CREATE TABLE IF NOT EXISTS shield_scans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            checkout_url TEXT NOT NULL,
            pattern_count INTEGER NOT NULL,
            total_saved REAL NOT NULL,
            patterns_json TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS rex_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_name TEXT NOT NULL,
            retailer TEXT NOT NULL,
            price_paid REAL NOT NULL,
            current_price REAL NOT NULL,
            savings REAL NOT NULL,
            status TEXT NOT NULL,
            days_remaining INTEGER,
            reason TEXT,
            order_url TEXT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS rex_outcomes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            retailer TEXT NOT NULL,
            success BOOLEAN NOT NULL,
            savings REAL NOT NULL,
            method TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    """)

async def get_db():
    return _db
```

### 4.4 Config (backend/config.py)

```python
from pydantic_settings import BaseSettings
from functools import lru_cache

class Settings(BaseSettings):
    # Grok
    GROK_API_KEYS: str                    # Comma-separated
    GROK_BASE_URL: str = "https://api.x.ai/v1"
    GROK_MODEL_FAST: str = "grok-4-1-fast-non-reasoning"
    GROK_MODEL_REASONING: str = "grok-4-1-fast-reasoning"

    # Firecrawl
    FIRECRAWL_API_KEYS: str               # Comma-separated

    # Bolna
    BOLNA_API_KEY: str = ""
    BOLNA_AGENT_ID: str = ""

    # Browser Use
    BROWSER_USE_MAX_SESSIONS: int = 3

    # Database
    DATABASE_PATH: str = "backend/data/pricewar.db"

    # Retailer config
    RETAILER_PHONES: str = "{}"           # JSON string

    class Config:
        env_file = ".env"

@lru_cache
def get_settings() -> Settings:
    return Settings()

settings = get_settings()
```

---

## 5. API Key Rotation (Multi-Key Pools)

Both Firecrawl and Grok support 2–3 API keys for parallel throughput.

```python
# Initialized once in config.py or main.py startup
from services.firecrawl_pool import FirecrawlPool
from services.grok_pool import GrokPool

firecrawl_pool = FirecrawlPool(api_keys=settings.GROK_API_KEYS.split(","))
grok_pool = GrokPool(api_keys=settings.GROK_API_KEYS.split(","), base_url=settings.GROK_BASE_URL)
```

All three agents import and use the same pool instances. Round-robin ensures no single key gets rate-limited.

---

## 6. Complete Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CHROME EXTENSION                             │
│  ┌──────────┐  ┌──────────────┐  ┌─────────────────────────────┐   │
│  │ content.js│  │ background.js│  │         popup.js            │   │
│  │ (DOM scan)│  │ (URL watch)  │  │ (spinner → summary → link) │   │
│  └─────┬────┘  └──────┬───────┘  └──────────────┬──────────────┘   │
│        │               │                          │                  │
│   Product page    Checkout URL               View Analysis click    │
│   detected        detected                   opens War Room tab     │
└────────┬───────────────┬──────────────────────────┬─────────────────┘
         │               │                          │
         ▼               ▼                          │
  POST /scout/scan  POST /shield/scan               │
         │               │                          │
         ▼               ▼                          │
┌────────────────────────────────────────────────────────────────────┐
│                     FASTAPI BACKEND (:8000)                        │
│                                                                    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐ │
│  │  Scout Agent  │  │ Shield Agent │  │      Rex Agent           │ │
│  │              │  │              │  │  Phase 1: History Scan    │ │
│  │ Firecrawl(6) │  │ Firecrawl(1) │  │  Browser Use → orders    │ │
│  │ Grok×non(5)  │  │ RAG KB       │  │  Firecrawl → prices      │ │
│  │ Grok×reas(1) │  │ Grok×non(1)  │  │  Grok×reas → eligibility │ │
│  │ WinProb      │  │              │  │  Phase 2: Negotiation    │ │
│  │              │  │              │  │  Browser Use chat OR      │ │
│  │              │  │              │  │  Bolna voice + Deepgram   │ │
│  │              │  │              │  │  Grok×reas → outcome      │ │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────────┘ │
│         │                  │                      │                 │
│         ▼                  ▼                      ▼                 │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                  SHARED INFRASTRUCTURE                       │   │
│  │  WebSocket Manager ──→ broadcast to ALL connected clients   │   │
│  │  SQLite DB ──→ persist all results                          │   │
│  │  FirecrawlPool ──→ 2-3 keys, round-robin                   │   │
│  │  GrokPool ──→ 2-3 keys, round-robin                        │   │
│  │  BrowserSessionManager ──→ 3-session semaphore              │   │
│  └─────────────────────────────────────────────────────────────┘   │
│         │                  │                      │                 │
│         │     WebSocket broadcast (all events)    │                 │
└─────────┼──────────────────┼──────────────────────┼────────────────┘
          │                  │                      │
          ▼                  ▼                      ▼
┌────────────────────────────────────────────────────────────────────┐
│                   WAR ROOM DASHBOARD (:3000)                       │
│                                                                    │
│  useWebSocket hook → dispatches events to useReducer state         │
│                                                                    │
│  scout_complete  → ScoutPanel (prices, timing, Rex buttons)        │
│  shield_results  → ShieldPanel (pattern cards, savings)            │
│  shield_clean    → ShieldPanel (green badge)                       │
│  scan_complete   → HistoryScanner (product cards)                  │
│  rex_start       → RexPanel (active status, pulse animation)       │
│  rex_progress    → BattleFeed (live scrolling messages)            │
│  rex_done        → Card update + savings counter + win streak      │
│                                                                    │
│  User clicks "Let Rex Fight" → POST /rex/negotiate                 │
│  User clicks "Scan Orders"   → POST /rex/history                   │
└────────────────────────────────────────────────────────────────────┘
```

---

## 7. WebSocket Event Protocol

All events are JSON objects with a `type` field. Single WebSocket at `ws://localhost:8000/ws`.

| Event | Agent | Direction | Consumers |
|-------|-------|-----------|-----------|
| `scout_complete` | Scout | Backend → All | War Room + Extension |
| `shield_results` | Shield | Backend → All | War Room + Extension |
| `shield_clean` | Shield | Backend → All | War Room + Extension |
| `scan_complete` | Rex | Backend → All | War Room |
| `rex_start` | Rex | Backend → All | War Room |
| `rex_progress` | Rex | Backend → All | War Room |
| `rex_done` | Rex | Backend → All | War Room |

---

## 8. Cross-Agent Data Flows

### Flow A: Scout → War Room → Rex (Price Fight Pipeline)
1. User browses product page → Extension triggers Scout
2. Scout scrapes prices + history → broadcasts `scout_complete`
3. War Room renders price cards with "Let Rex Fight" buttons
4. User clicks button → War Room sends `POST /rex/negotiate` with Scout's price data
5. Rex negotiates → streams progress → broadcasts outcome

### Flow B: Rex Outcomes → Scout Win Probability (Feedback Loop)
1. Every Rex negotiation writes to `rex_outcomes` table (success/fail, retailer)
2. Scout's `win_probability.py` queries this table for historical win rates
3. Next Scout scan uses updated win rates for per-retailer probability badges
4. User makes better-informed decisions → better Rex outcomes → better predictions

### Flow C: Shield → War Room Savings (Checkout Protection)
1. User reaches checkout → Extension auto-triggers Shield
2. Shield scrapes + analyzes → broadcasts `shield_results`
3. War Room updates savings wallet (Shield category)
4. Extension injects HUD banners onto checkout page DOM

### Flow D: Extension ↔ War Room (Redirect Pipeline)
1. Extension detects product → triggers Scout → shows popup spinner
2. Scout completes → Extension shows "View full analysis" button
3. User clicks → Extension opens War Room tab with `?product=` query param
4. War Room already has data (received via same WebSocket) → instant render

---

## 9. Resource Constraints

| Resource | Limit | Management |
|----------|-------|------------|
| Browser Use sessions | 3 concurrent | `BrowserSessionManager` semaphore |
| Grok API keys | 2–3 keys | `GrokPool` round-robin |
| Firecrawl API keys | 2–3 keys | `FirecrawlPool` round-robin |
| Bolna minutes | 2000 total | Track usage in DB, warn at 80% |
| SQLite connections | 1 file, async | `aiosqlite` with single connection |

---

## 10. Environment Variables (.env)

```env
# === GROK (xAI) ===
GROK_API_KEYS=xai-key-1,xai-key-2,xai-key-3
GROK_BASE_URL=https://api.x.ai/v1
GROK_MODEL_FAST=grok-4-1-fast-non-reasoning
GROK_MODEL_REASONING=grok-4-1-fast-reasoning

# === FIRECRAWL ===
FIRECRAWL_API_KEYS=fc-key-1,fc-key-2,fc-key-3

# === BOLNA ===
BOLNA_API_KEY=bolna-api-key
BOLNA_AGENT_ID=pricewar-rex-agent-uuid

# === BROWSER USE ===
BROWSER_USE_MAX_SESSIONS=3

# === DATABASE ===
DATABASE_PATH=backend/data/pricewar.db

# === RETAILER CONFIG ===
RETAILER_PHONES={"bestbuy.com":"+18001234567","amazon.com":"+18882345678","target.com":"+18003456789"}
```

---

## 11. Build & Run

### Backend
```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install fastapi uvicorn openai firecrawl-py browser-use aiosqlite httpx pydantic pydantic-settings python-dotenv
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### War Room
```bash
cd warroom
npm install
npm run dev    # Starts on :3000
```

### Extension
1. Open `chrome://extensions`
2. Enable Developer Mode
3. Load unpacked → select `extension/` folder

---

## 12. Naming Convention Reference

Consistent names used across all markdowns and codebase:

| Concept | Name | Used In |
|---------|------|---------|
| Price comparison agent | `scout` | Routes, DB, WebSocket events |
| Dark pattern agent | `shield` | Routes, DB, WebSocket events |
| Negotiation agent | `rex` | Routes, DB, WebSocket events |
| Dashboard | `war_room` / `warroom` | Directory name, URL |
| Backend server | `backend` | Directory name |
| Chrome extension | `extension` | Directory name |
| WebSocket URL | `ws://localhost:8000/ws` | All consumers |
| Backend URL | `http://localhost:8000` | Extension, War Room |
| Dashboard URL | `http://localhost:3000` | Extension redirect |
| Database file | `backend/data/pricewar.db` | All agents |
| Grok fast model | `grok-4-1-fast-non-reasoning` | Scout, Shield |
| Grok reasoning model | `grok-4-1-fast-reasoning` | Scout, Rex |
| Firecrawl pool | `FirecrawlPool` | All agents |
| Grok pool | `GrokPool` | All agents |
| Session manager | `BrowserSessionManager` | Rex only |
| WebSocket manager | `WebSocketManager` | All agents |
