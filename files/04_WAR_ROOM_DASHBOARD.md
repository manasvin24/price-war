# WAR ROOM DASHBOARD — Build Specification

> **Component ID:** `war_room`
> **URL:** `http://localhost:3000/dashboard`
> **Purpose:** Central command center — displays all agent data, live battle feed, savings tracking
> **Framework:** React 18 + Vite + TailwindCSS
> **Diagram Reference:** War Room UI mockup (Image 7)

---

## 1. Overview

The War Room is a single-page React dashboard that consumes WebSocket events from all three agents (Scout, Shield, Rex) and renders them in real time. It is the user's primary interface after the Chrome extension redirects them. Every agent's data flows into the War Room via the shared WebSocket at `ws://localhost:8000/ws`. The dashboard has six main sections: stats bar, Scout price analysis, Rex negotiator, live battle feed, Shield checkout scan, and savings wallet. It supports both dark mode (default — cinematic demo theme) and light mode (clean daytime use).

---

## 2. Tools & Libraries

### 2.1 React 18 + Vite

| Field | Detail |
|-------|--------|
| **Package** | `react@18.3.1` + `react-dom@18.3.1` + `vite@6.2.0` |
| **Why** | Fast dev server (Vite), modern React with hooks. No SSR needed — this is a local dashboard. |
| **Setup** | `npm create vite@latest warroom -- --template react` |

### 2.2 TailwindCSS

| Field | Detail |
|-------|--------|
| **Package** | `tailwindcss@3.4.17` + `@tailwindcss/forms` |
| **Why** | Utility-first CSS. Fast styling for hackathon speed. Built-in dark mode support via `dark:` prefix. |
| **Config** | `darkMode: 'class'` — toggle via `<html class="dark">` |

### 2.3 Framer Motion — Animations

| Field | Detail |
|-------|--------|
| **Package** | `framer-motion@11.18.0` |
| **Why** | Savings counter tick-up animations, Rex status pulsing, card entrance animations, win streak celebrations. Lightweight and React-native. |
| **Where** | Savings counter, Rex status card, battle feed message entry, win animations. |

### 2.4 Lucide React — Icons

| Field | Detail |
|-------|--------|
| **Package** | `lucide-react@0.469.0` |
| **Why** | Clean, consistent icon set. Used for status indicators, navigation, badges. |

### 2.5 Recharts — Data Visualization

| Field | Detail |
|-------|--------|
| **Package** | `recharts@2.15.0` |
| **Why** | Retailer difficulty bars, savings wallet breakdown chart. Simple React-native charting. |

### 2.6 WebSocket — Real-time Data

| Field | Detail |
|-------|--------|
| **Native** | Browser `WebSocket` API (no library needed) |
| **URL** | `ws://localhost:8000/ws` |
| **Why** | All agent events flow through a single WebSocket connection. Dashboard reconnects automatically on disconnect. |

---

## 3. Color Palette — Single Aesthetic Theme

The dashboard uses **one color palette** across both modes. The accent color is **emerald/cyan** — techy, clean, works in both dark and light contexts.

### 3.1 Dark Mode (Default — Demo Theme)

```css
:root.dark {
  /* Backgrounds */
  --bg-primary: #0a0f1a;          /* Deep navy-black */
  --bg-secondary: #111827;         /* Card backgrounds */
  --bg-tertiary: #1f2937;          /* Nested elements */
  --bg-hover: #374151;             /* Hover states */

  /* Text */
  --text-primary: #f9fafb;         /* White-ish */
  --text-secondary: #9ca3af;       /* Muted gray */
  --text-muted: #6b7280;           /* Very muted */

  /* Accent — Emerald */
  --accent-primary: #10b981;       /* Main emerald */
  --accent-glow: #34d399;          /* Lighter glow */
  --accent-muted: rgba(16, 185, 129, 0.15); /* Background tint */

  /* Semantic */
  --color-success: #10b981;        /* Emerald green */
  --color-danger: #ef4444;         /* Red */
  --color-warning: #f59e0b;        /* Amber */
  --color-info: #3b82f6;           /* Blue */

  /* Borders */
  --border-primary: #1f2937;
  --border-accent: rgba(16, 185, 129, 0.3);
}
```

### 3.2 Light Mode

```css
:root.light {
  /* Backgrounds */
  --bg-primary: #f8fafc;           /* Off-white */
  --bg-secondary: #ffffff;          /* Pure white cards */
  --bg-tertiary: #f1f5f9;          /* Nested elements */
  --bg-hover: #e2e8f0;             /* Hover states */

  /* Text */
  --text-primary: #0f172a;         /* Near-black */
  --text-secondary: #475569;       /* Slate gray */
  --text-muted: #94a3b8;           /* Muted */

  /* Accent — Same emerald */
  --accent-primary: #059669;       /* Slightly darker emerald for contrast */
  --accent-glow: #10b981;
  --accent-muted: rgba(5, 150, 105, 0.1);

  /* Semantic — same hues, slightly adjusted */
  --color-success: #059669;
  --color-danger: #dc2626;
  --color-warning: #d97706;
  --color-info: #2563eb;

  /* Borders */
  --border-primary: #e2e8f0;
  --border-accent: rgba(5, 150, 105, 0.3);
}
```

### 3.3 Typography

```css
/* Monospace for command-center feel */
--font-display: 'JetBrains Mono', 'SF Mono', 'Fira Code', monospace;
--font-body: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;

/* Sizes */
--text-xs: 0.75rem;    /* Labels, badges */
--text-sm: 0.875rem;   /* Secondary content */
--text-base: 1rem;     /* Body */
--text-lg: 1.125rem;   /* Section headers */
--text-xl: 1.5rem;     /* Card titles */
--text-2xl: 2rem;      /* Stats numbers */
--text-3xl: 2.5rem;    /* Savings counter */
```

### 3.4 TailwindCSS Config

```javascript
// tailwind.config.js
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        accent: { DEFAULT: '#10b981', light: '#34d399', dark: '#059669', muted: 'rgba(16,185,129,0.15)' },
        surface: { primary: 'var(--bg-primary)', secondary: 'var(--bg-secondary)', tertiary: 'var(--bg-tertiary)' },
      },
      fontFamily: {
        display: ['JetBrains Mono', 'SF Mono', 'monospace'],
        body: ['Inter', 'sans-serif'],
      },
      animation: {
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'counter-tick': 'counterTick 0.3s ease-out',
      },
      keyframes: {
        pulseGlow: { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.5 } },
        counterTick: { '0%': { transform: 'scale(1.2)' }, '100%': { transform: 'scale(1)' } },
      },
    },
  },
};
```

---

## 4. Component Architecture

```
src/
├── App.jsx                      # Root — WebSocket provider, theme toggle, layout
├── hooks/
│   ├── useWebSocket.js          # Single WS connection, event routing
│   └── useTheme.js              # Dark/light mode toggle
├── context/
│   └── PriceWarContext.jsx      # Global state — all agent data
├── components/
│   ├── layout/
│   │   ├── Header.jsx           # PRICEWAR logo, Rex status indicator, clock, theme toggle
│   │   └── StatsBar.jsx         # 4 stat cards: Recovered, Active Battles, Win Streak, Win Rate
│   ├── scout/
│   │   ├── ScoutPanel.jsx       # Price analysis panel (left column)
│   │   ├── PriceCard.jsx        # Per-retailer price card with win_pct badge + Rex button
│   │   └── TimingCard.jsx       # Buy Timing Intelligence card (buy now/wait)
│   ├── rex/
│   │   ├── RexPanel.jsx         # Rex negotiator panel (right column)
│   │   ├── BattleFeed.jsx       # Live scrolling message feed
│   │   ├── RetailerDifficulty.jsx # Difficulty bars per retailer
│   │   └── HistoryScanner.jsx   # Order history scan results (bottom left)
│   ├── shield/
│   │   └── ShieldPanel.jsx      # Last checkout scan — pattern cards
│   ├── savings/
│   │   └── SavingsWallet.jsx    # Total recovered + breakdown by agent type
│   └── shared/
│       ├── Badge.jsx            # Status badges (ELIGIBLE, REX ACTIVE, SUCCESS, etc.)
│       ├── AnimatedCounter.jsx  # Tick-up savings counter (Framer Motion)
│       └── ThemeToggle.jsx      # Dark/light switch
└── styles/
    └── globals.css              # CSS variables, base styles
```

---

## 5. WebSocket Event Handling

All events arrive on a single WebSocket connection. The `useWebSocket` hook routes them to the correct state updater.

```javascript
// src/hooks/useWebSocket.js
import { useEffect, useRef, useCallback } from 'react';

export function useWebSocket(url, dispatch) {
  const ws = useRef(null);
  const reconnectTimeout = useRef(null);

  const connect = useCallback(() => {
    ws.current = new WebSocket(url);

    ws.current.onmessage = (event) => {
      const data = JSON.parse(event.data);

      switch (data.type) {
        // Scout events
        case 'scout_complete':
          dispatch({ type: 'SCOUT_COMPLETE', payload: data });
          break;

        // Shield events
        case 'shield_results':
          dispatch({ type: 'SHIELD_RESULTS', payload: data });
          break;
        case 'shield_clean':
          dispatch({ type: 'SHIELD_CLEAN', payload: data });
          break;

        // Rex events
        case 'scan_complete':
          dispatch({ type: 'SCAN_COMPLETE', payload: data });
          break;
        case 'rex_start':
          dispatch({ type: 'REX_START', payload: data });
          break;
        case 'rex_progress':
          dispatch({ type: 'REX_PROGRESS', payload: data });
          break;
        case 'rex_done':
          dispatch({ type: 'REX_DONE', payload: data });
          break;

        default:
          console.warn('Unknown WS event:', data.type);
      }
    };

    ws.current.onclose = () => {
      reconnectTimeout.current = setTimeout(connect, 3000); // Auto-reconnect
    };
  }, [url, dispatch]);

  useEffect(() => {
    connect();
    return () => {
      ws.current?.close();
      clearTimeout(reconnectTimeout.current);
    };
  }, [connect]);

  return ws;
}
```

---

## 6. State Management (useReducer)

```javascript
// src/context/PriceWarContext.jsx
const initialState = {
  // Scout
  scoutData: null,           // Latest scout_complete payload

  // Rex
  rexProducts: [],           // scan_complete products
  rexActiveProduct: null,    // Currently negotiating product_id
  battleFeed: [],            // Array of rex_progress messages
  rexStatus: 'idle',         // idle | active | done

  // Shield
  shieldResults: null,       // Latest shield_results or shield_clean

  // Global stats
  totalSaved: 0,             // Animated counter value
  winStreak: 0,
  winRate: 0,
  activeBattles: 0,
  savingsBreakdown: {
    rex: 0,
    shield: 0,
  },
};

function priceWarReducer(state, action) {
  switch (action.type) {
    case 'SCOUT_COMPLETE':
      return { ...state, scoutData: action.payload };

    case 'SHIELD_RESULTS':
      return {
        ...state,
        shieldResults: action.payload,
        totalSaved: state.totalSaved + action.payload.total_saved,
        savingsBreakdown: {
          ...state.savingsBreakdown,
          shield: state.savingsBreakdown.shield + action.payload.total_saved,
        },
      };

    case 'SHIELD_CLEAN':
      return { ...state, shieldResults: action.payload };

    case 'SCAN_COMPLETE':
      return { ...state, rexProducts: action.payload.products };

    case 'REX_START':
      return {
        ...state,
        rexActiveProduct: action.payload.product_id,
        rexStatus: 'active',
        activeBattles: state.activeBattles + 1,
        rexProducts: state.rexProducts.map(p =>
          p.product_id === action.payload.product_id
            ? { ...p, status: 'REX_ACTIVE' } : p
        ),
      };

    case 'REX_PROGRESS':
      return {
        ...state,
        battleFeed: [...state.battleFeed, {
          product_id: action.payload.product_id,
          message: action.payload.message,
          timestamp: new Date().toISOString(),
        }],
      };

    case 'REX_DONE': {
      const newStreak = action.payload.success ? state.winStreak + 1 : 0;
      return {
        ...state,
        rexActiveProduct: null,
        rexStatus: 'done',
        activeBattles: Math.max(0, state.activeBattles - 1),
        totalSaved: action.payload.success
          ? state.totalSaved + action.payload.savings : state.totalSaved,
        winStreak: newStreak,
        savingsBreakdown: {
          ...state.savingsBreakdown,
          rex: action.payload.success
            ? state.savingsBreakdown.rex + action.payload.savings
            : state.savingsBreakdown.rex,
        },
        rexProducts: state.rexProducts.map(p =>
          p.product_id === action.payload.product_id
            ? { ...p, status: action.payload.success ? 'SUCCESS' : 'FAILED',
                savings: action.payload.savings, reason: action.payload.message }
            : p
        ),
      };
    }

    default:
      return state;
  }
}
```

---

## 7. Dashboard Layout (Grid)

```
┌──────────────────────────────────────────────────────────────┐
│  HEADER: PRICEWAR logo | Rex status | Clock | Theme toggle   │
├──────────────────────────────────────────────────────────────┤
│  STATS BAR: [Recovered $] [Active Battles] [Win Streak] [Rate] │
├─────────────────────────┬────────────────────────────────────┤
│  SCOUT — PRICE ANALYSIS │  REX — NEGOTIATOR                 │
│  ┌─────────────────────┐│  ┌────────────────────────────────┐│
│  │ Product search       ││  │ Live battle feed (scrolling)  ││
│  │ Retailer cards       ││  │ Battle progress bar           ││
│  │ (with Rex buttons)   ││  │ Retailer difficulty bars      ││
│  └─────────────────────┘│  └────────────────────────────────┘│
│  ┌─────────────────────┐│  ┌────────────────────────────────┐│
│  │ BUY TIMING          ││  │ SAVINGS WALLET                ││
│  │ INTELLIGENCE card    ││  │ Total + breakdown chart       ││
│  └─────────────────────┘│  └────────────────────────────────┘│
├─────────────────────────┼────────────────────────────────────┤
│  HISTORY — ORDER SCANNER│  SHIELD — LAST CHECKOUT SCAN      │
│  ┌─────────────────────┐│  ┌────────────────────────────────┐│
│  │ Scanned order cards  ││  │ Pattern cards (severity badges)││
│  │ (ELIGIBLE/NOT)       ││  │ Total blocked count           ││
│  └─────────────────────┘│  └────────────────────────────────┘│
└─────────────────────────┴────────────────────────────────────┘
```

**CSS Grid:**
```css
.dashboard-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: auto auto 1fr 1fr;
  gap: 1rem;
  padding: 1rem;
  height: 100vh;
}
```

---

## 8. Key Component Specs

### 8.1 AnimatedCounter (Savings)

```jsx
// src/components/shared/AnimatedCounter.jsx
import { motion, useMotionValue, useTransform, animate } from 'framer-motion';
import { useEffect } from 'react';

export function AnimatedCounter({ value }) {
  const count = useMotionValue(0);
  const rounded = useTransform(count, (v) => `$${Math.round(v).toLocaleString()}`);

  useEffect(() => {
    const controls = animate(count, value, { duration: 1.5, ease: 'easeOut' });
    return controls.stop;
  }, [value, count]);

  return (
    <motion.span
      className="font-display text-3xl text-accent"
      style={{ display: 'inline-block' }}
    >
      {rounded}
    </motion.span>
  );
}
```

### 8.2 BattleFeed (Live Messages)

```jsx
// src/components/rex/BattleFeed.jsx
export function BattleFeed({ messages }) {
  const feedRef = useRef(null);

  useEffect(() => {
    // Auto-scroll to bottom on new message
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div ref={feedRef} className="overflow-y-auto max-h-64 font-display text-sm space-y-1"
         style={{ color: 'var(--accent-primary)' }}>
      {messages.map((msg, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex gap-2"
        >
          <span style={{ color: 'var(--text-muted)' }}>&gt;</span>
          <span>{msg.message}</span>
        </motion.div>
      ))}
      <span className="animate-pulse">▎</span> {/* Blinking cursor */}
    </div>
  );
}
```

### 8.3 ThemeToggle

```jsx
// src/components/shared/ThemeToggle.jsx
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <button onClick={toggle} className="p-2 rounded-lg transition-colors"
            style={{ background: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
```

```javascript
// src/hooks/useTheme.js
import { useState, useEffect } from 'react';

export function useTheme() {
  const [theme, setTheme] = useState('dark'); // Default: dark

  useEffect(() => {
    document.documentElement.className = theme;
  }, [theme]);

  const toggle = () => setTheme(t => t === 'dark' ? 'light' : 'dark');
  return { theme, toggle };
}
```

---

## 9. Data Flow from Each Agent

### From Scout (`scout_complete`)
- **ScoutPanel:** Renders ranked price cards, each with retailer name, price, shipping badge, win_pct badge, and "Let Rex Fight" button.
- **TimingCard:** Shows buy now/wait recommendation with reason sentence.
- **StatsBar:** Does not directly update stats (Scout is informational, not savings-producing).

### From Shield (`shield_results` / `shield_clean`)
- **ShieldPanel:** Shows pattern cards with severity badges, evidence text, cost saved per pattern.
- **StatsBar:** Updates "Recovered Today" counter by `total_saved`.
- **SavingsWallet:** Adds to Shield category in breakdown.

### From Rex (`scan_complete`, `rex_start`, `rex_progress`, `rex_done`)
- **HistoryScanner:** Renders ELIGIBLE/NOT_ELIGIBLE product cards from `scan_complete`.
- **RexPanel status:** Updates from idle → active → done on `rex_start`/`rex_done`.
- **BattleFeed:** Appends messages from `rex_progress` in real time.
- **StatsBar:** Updates Active Battles on `rex_start`/`rex_done`. Updates Recovered, Win Streak, Win Rate on successful `rex_done`.
- **SavingsWallet:** Adds to Rex category in breakdown.

---

## 10. URL Query Parameter Handling

When the Chrome extension redirects to War Room with `?product=Sony+WH-1000XM6`:

```javascript
// src/App.jsx
useEffect(() => {
  const params = new URLSearchParams(window.location.search);
  const product = params.get('product');
  if (product) {
    // Auto-scroll to Scout panel and highlight this product
    const scoutPanel = document.getElementById('scout-panel');
    scoutPanel?.scrollIntoView({ behavior: 'smooth' });
    dispatch({ type: 'SET_FOCUSED_PRODUCT', payload: product });
  }
}, []);
```

---

## 11. File Structure

```
warroom/
├── index.html
├── vite.config.js
├── tailwind.config.js
├── package.json
├── src/
│   ├── App.jsx
│   ├── main.jsx
│   ├── hooks/
│   │   ├── useWebSocket.js
│   │   └── useTheme.js
│   ├── context/
│   │   └── PriceWarContext.jsx
│   ├── components/
│   │   ├── layout/
│   │   │   ├── Header.jsx
│   │   │   └── StatsBar.jsx
│   │   ├── scout/
│   │   │   ├── ScoutPanel.jsx
│   │   │   ├── PriceCard.jsx
│   │   │   └── TimingCard.jsx
│   │   ├── rex/
│   │   │   ├── RexPanel.jsx
│   │   │   ├── BattleFeed.jsx
│   │   │   ├── RetailerDifficulty.jsx
│   │   │   └── HistoryScanner.jsx
│   │   ├── shield/
│   │   │   └── ShieldPanel.jsx
│   │   ├── savings/
│   │   │   └── SavingsWallet.jsx
│   │   └── shared/
│   │       ├── Badge.jsx
│   │       ├── AnimatedCounter.jsx
│   │       └── ThemeToggle.jsx
│   └── styles/
│       └── globals.css
└── public/
    └── fonts/
        └── JetBrainsMono-*.woff2
```

---

## 12. Package.json Dependencies

```json
{
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "framer-motion": "^11.18.0",
    "lucide-react": "^0.469.0",
    "recharts": "^2.15.0"
  },
  "devDependencies": {
    "vite": "^6.2.0",
    "@vitejs/plugin-react": "^4.3.4",
    "tailwindcss": "^3.4.17",
    "postcss": "^8.4.49",
    "autoprefixer": "^10.4.20",
    "@tailwindcss/forms": "^0.5.9"
  }
}
```

---

## 13. WebSocket Events Summary (All Events the War Room Consumes)

| Event Type | Source Agent | Key Fields | War Room Action |
|------------|-------------|------------|-----------------|
| `scout_complete` | Scout | prices, timing, win_probability | Render ScoutPanel + TimingCard |
| `shield_results` | Shield | patterns, total_saved | Render ShieldPanel + update savings |
| `shield_clean` | Shield | checkout_url | Show green "clean" badge in ShieldPanel |
| `scan_complete` | Rex | products[] | Render HistoryScanner cards |
| `rex_start` | Rex | product_id | Set card to REX ACTIVE, pulsing animation |
| `rex_progress` | Rex | product_id, message | Append to BattleFeed |
| `rex_done` | Rex | product_id, success, savings, message | Update card, savings counter, win streak |
