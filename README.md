# PriceWar - Multi-Agent Price Recovery Platform

PriceWar is an AI-assisted system that helps users recover money across the shopping lifecycle:

- **Scout Agent** finds better prices and buy timing.
- **Shield Agent** detects/removes checkout dark patterns.
- **Rex Agent** scans order history and negotiates refunds/adjustments.
- **War Room Dashboard** is the real-time command center for all agent events.

The platform combines a FastAPI backend, a Chrome extension, and a React dashboard connected by one shared WebSocket.

## End-to-End Flow

1. User browses a product page or checkout page in Chrome.
2. Extension detects context and calls backend APIs (`/scout/*` or `/shield/*`).
3. Backend runs Scout/Shield/Rex workflows with Firecrawl, Grok, and policy rules.
4. Backend broadcasts live events over `ws://localhost:8000/ws`.
5. War Room updates stats, battle feed, savings wallet, and agent panels in real time.
6. Rex outcomes are persisted and fed back into Scout win-probability scoring.

## Current Architecture

```
Chrome Extension
  ├─ Product pages -> POST /scout/scan
  ├─ Checkout pages -> POST /shield/scan
  └─ WebSocket relay -> popup/content updates

FastAPI Backend (single app)
  ├─ Scout Agent (price comparison + timing + win probability)
  ├─ Shield Agent (dark pattern detection + cleanup)
  ├─ Rex Agent (history scan + negotiation chat/voice)
  ├─ Shared SQLite (scout_scans, shield_scans, rex_history, rex_outcomes)
  └─ Shared WS -> /ws

War Room Dashboard (React + Vite + Tailwind)
  ├─ Header (rex status, clock, theme)
  ├─ Stats bar (Recovered, Active Battles, Win Streak, Win Rate)
  ├─ Scout panel + timing intelligence
  ├─ Rex panel + battle feed + retailer difficulty chart
  ├─ Shield panel (last checkout scan)
  └─ Savings wallet (animated total + Recharts breakdown)
```

## Implemented Agents

### Scout Agent

- Multi-retailer scraping (Amazon, Walmart, Best Buy, Target, Newegg) + price-history source.
- Grok extraction (`grok-4-1-fast-non-reasoning`) for structured retailer pricing.
- Grok reasoning (`grok-4-1-fast-reasoning`) for buy timing analysis.
- Win probability scoring using retailer policy + historical Rex outcomes.
- Emits `scout_complete`.

### Shield Agent

- Checkout scraping and dark-pattern analysis.
- RAG-style keyword retrieval from `backend/data/dark_patterns_kb.json`.
- Detection and removable/non-removable pattern handling.
- Savings accounting from removed dark patterns.
- Emits `shield_results` or `shield_clean`.

### Rex Agent

- **Phase 1 (History Scan):** scans order history, compares current prices, evaluates eligibility.
- **Phase 2 (Negotiation):** attempts chat negotiation, with voice fallback via Vapi.
- Persists product statuses, outcomes, and savings; updates Scout feedback loop.
- Emits `scan_complete`, `rex_start`, `rex_progress`, `rex_done`.

## War Room Dashboard (v4 Spec Integration)

The dashboard now includes:

- Full dark/light CSS variable theme system (emerald accent palette).
- `useReducer` global state for all Scout/Shield/Rex data and aggregate stats.
- Realtime event routing from a single resilient WebSocket connection.
- URL query handling (`?product=...`) to focus/scroll Scout view.
- Animated savings counter, live battle feed styling, and Recharts visualizations.
- New layout sections for Rex difficulty bars, history scanner, shield scan, and savings wallet.

## WebSocket Events Consumed

| Event | Source | Used By |
|---|---|---|
| `scout_complete` | Scout | ScoutPanel, TimingCard |
| `shield_results` | Shield | ShieldPanel, Stats, SavingsWallet |
| `shield_clean` | Shield | ShieldPanel clean state |
| `scan_complete` | Rex | HistoryScanner cards |
| `rex_start` | Rex | Rex status, active battle state |
| `rex_progress` | Rex | BattleFeed |
| `rex_done` | Rex | Product status, savings, streak, win-rate updates |

## API Surface

### Scout

- `POST /scout/scan` -> trigger scout scan (`202 Accepted`)
- `GET /scout/history/{product_name}` -> fetch historical scout scans

### Shield

- `POST /shield/scan` -> trigger checkout scan (`202 Accepted`)

### Rex

- `POST /rex/history` -> trigger history scan (`202 Accepted`)
- `POST /rex/negotiate` -> trigger single-product negotiation (`202 Accepted`)
- `GET /rex/products` -> list scanned rex products

### System

- `GET /health` -> backend health and enabled agents
- `WS /ws` -> unified realtime event stream

## Quick Start

### 1) Environment

```bash
cp .env.example .env
# Fill real credentials and values
```

### 2) Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### 3) War Room

```bash
cd warroom
npm install
npm run dev
# http://localhost:3000
```

### 4) Chrome Extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `extension/` folder

## Environment Variables

`./.env.example` includes all required keys:

- **Grok/xAI:** `GROK_API_KEYS`, `GROK_BASE_URL`, `GROK_MODEL_FAST`, `GROK_MODEL_REASONING`
- **Firecrawl:** `FIRECRAWL_API_KEYS`
- **Database:** `DATABASE_PATH`
- **Shield:** `DARK_PATTERNS_KB_PATH`, `SHIELD_MAX_PAGE_CHARS`, `SHIELD_RAG_TOP_K`
- **Rex:** `VAPI_API_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_PHONE_NUMBER_ID`, `BROWSER_USE_MAX_SESSIONS`, `REX_MAX_NEGOTIATION_ATTEMPTS`, `RETAILER_PHONES`

## Project Structure

```
PriceWar/
├── backend/
│   ├── agents/                  # scout.py, shield.py, rex.py
│   ├── routes/                  # scout_routes.py, shield_routes.py, rex_routes.py
│   ├── services/                # pools, RAG, browser sessions, Vapi client, scoring
│   ├── db/                      # sqlite init + pydantic models
│   ├── ws/                      # websocket manager
│   ├── data/                    # retailer policies, dark-pattern KB, sqlite db
│   ├── config.py
│   ├── main.py
│   └── requirements.txt
├── extension/                   # MV3 extension (content/background/popup/shield css)
├── warroom/
│   ├── src/
│   │   ├── components/
│   │   │   ├── layout/
│   │   │   ├── scout/
│   │   │   ├── rex/
│   │   │   ├── shield/
│   │   │   ├── savings/
│   │   │   └── shared/
│   │   ├── context/
│   │   ├── hooks/
│   │   └── styles/
│   ├── package.json
│   ├── tailwind.config.js
│   └── vite.config.js
├── files/                       # build specifications
├── .env.example
└── README.md
```

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | FastAPI, Uvicorn, Python 3.11+ |
| AI Models | Grok via OpenAI SDK |
| Scraping + Browser Automation | Firecrawl, Browser-Use |
| Voice Negotiation | Vapi (STT + LLM + TTS + telephony) |
| Database | SQLite + aiosqlite |
| Dashboard | React 18, Vite 6, Tailwind CSS 3, Framer Motion, Recharts |
| Extension | Chrome Manifest V3 |
