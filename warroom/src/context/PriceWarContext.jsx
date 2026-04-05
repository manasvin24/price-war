import React, { createContext, useContext, useReducer, useEffect } from "react";

const PriceWarContext = createContext(null);

const SCOUT_CACHE_KEY = "pw_scout_cache";

function loadCachedScoutData() {
  try {
    const raw = localStorage.getItem(SCOUT_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    // Expire after 10 minutes
    if (cached._cachedAt && Date.now() - cached._cachedAt > 10 * 60 * 1000) {
      localStorage.removeItem(SCOUT_CACHE_KEY);
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

function cacheScoutData(data) {
  try {
    localStorage.setItem(SCOUT_CACHE_KEY, JSON.stringify({ ...data, _cachedAt: Date.now() }));
  } catch { /* quota exceeded — ignore */ }
}

const initialState = {
  scoutData: loadCachedScoutData(),
  focusedProduct: null,


  rexProducts: [],
  rexActiveProduct: null,
  battleFeed: [],
  rexStatus: "idle",
  activeBattles: 0,
  winStreak: 0,
  winRate: 0,
  totalBattles: 0,
  totalWins: 0,

  shieldResults: null,

  totalSaved: 0,
  savingsBreakdown: { rex: 0, shield: 0 },

  connected: false,

  // Live activity feed (replaces static stats)
  activityFeed: [],   // [{id, agent, icon, message, timestamp}] last 20 items

  // Browser Use scan progress log
  scanProgressLog: [],

  // Browser Use live screenshot feed
  browserFrames: [],   // [{ step, url, action, screenshot, timestamp }]

  // Batch Voice Intelligence
  batchStatus: "idle",
  activeBatchId: null,
  batchItem: "",
  batchQuestions: [],
  batchTargets: [],
  batchCallMap: {},
  batchComplete: null,

  // Intel Gathering (Google Maps pipeline)
  intelSessionId: null,
  intelQuery: "",
  intelScrapeMap: {},       // { [idx]: { phase, status, business_name, phone, rating, message } }
  intelQuestionsMap: {},    // { [idx]: { business_name, questions: {price,availability,...}, script_context } }

  // Confirmation toast
  orderConfirmedToast: null,  // { product_name, retailer, price, timestamp } or null

  // Autonomous Checkout
  checkoutStatus: "idle",   // idle | SEARCHING | FOUND | FILLING | CONFIRMED | VERIFYING | VERIFIED | FAILED
  activeCheckoutId: null,
  checkoutIntent: "",
  checkoutProduct: null,    // { name, retailer, price, savings }
  checkoutScreenshot: null, // base64 JPEG of filled checkout form
  verifyScreenshot: null,   // base64 JPEG from Gmail
  checkoutPrices: [],       // [{retailer, price, product_name, url}] — Firecrawl search results
  checkoutLogs: [],         // text log lines from checkout pipeline
  paymentProfile: null,     // { cardholder_name, card_last4, email, ... }
  checkoutHistory: [],      // past checkout orders
};

let _feedIdCounter = 0;
function feedEntry(agent, message, extra = {}) {
  return { id: ++_feedIdCounter, agent, message, timestamp: new Date().toISOString(), ...extra };
}

function priceWarReducer(state, action) {
  switch (action.type) {
    case "SCOUT_COMPLETE":
      cacheScoutData(action.payload);
      return {
        ...state,
        scoutData: action.payload,
        activityFeed: [
          feedEntry("scout", `Scout found ${action.payload.prices?.length || 0} prices for ${action.payload.product_name}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "SET_FOCUSED_PRODUCT":
      return { ...state, focusedProduct: action.payload };

    case "SHIELD_RESULTS":
      return {
        ...state,
        shieldResults: action.payload,
        totalSaved: state.totalSaved + (action.payload.total_saved || 0),
        savingsBreakdown: {
          ...state.savingsBreakdown,
          shield: state.savingsBreakdown.shield + (action.payload.total_saved || 0),
        },
        activityFeed: [
          feedEntry("shield", `Shield blocked ${action.payload.patterns?.length || 0} dark pattern${action.payload.patterns?.length !== 1 ? "s" : ""} — saved $${action.payload.total_saved?.toFixed(2) || "0"}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "SHIELD_CLEAN":
      return {
        ...state,
        shieldResults: action.payload,
        activityFeed: [
          feedEntry("shield", `Shield: checkout clean at ${action.payload.checkout_url?.split("/")[2] || "site"}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "REX_SCAN_LOG_RESET":
      return { ...state, scanProgressLog: [], browserFrames: [] };

    case "REX_SCAN_PROGRESS":
      return {
        ...state,
        scanProgressLog: [
          ...state.scanProgressLog,
          {
            step: action.payload.step,
            message: action.payload.message,
            timestamp: action.payload.timestamp || new Date().toISOString(),
          },
        ],
        activityFeed: [
          feedEntry("rex", action.payload.message),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "REX_BROWSER_FRAME":
      return {
        ...state,
        browserFrames: [
          ...state.browserFrames.slice(-29),
          action.payload,
        ],
      };

    case "REX_LOGIN_REQUIRED":
      return {
        ...state,
        loginPrompt: { retailer: action.payload.retailer, message: action.payload.message },
      };

    case "REX_LOGIN_WAITING":
      return {
        ...state,
        loginPrompt: { retailer: action.payload.retailer, message: action.payload.message },
      };

    case "REX_LOGIN_COMPLETE":
      return { ...state, loginPrompt: null };

    case "SCAN_COMPLETE":
      return {
        ...state,
        rexProducts: action.payload.products || [],
        activityFeed: [
          feedEntry("rex", `Scan complete — ${action.payload.products?.length || 0} orders found`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "REX_START":
      return {
        ...state,
        rexActiveProduct: action.payload.product_id,
        rexStatus: "active",
        battleFeed: [],
        activeBattles: state.activeBattles + 1,
        rexProducts: state.rexProducts.map((p) =>
          p.product_id === action.payload.product_id ? { ...p, status: "REX_ACTIVE" } : p
        ),
        activityFeed: [
          feedEntry("rex", `Rex engaging product #${action.payload.product_id}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "REX_PROGRESS":
      return {
        ...state,
        battleFeed: [
          ...state.battleFeed,
          { product_id: action.payload.product_id, message: action.payload.message, timestamp: new Date().toISOString() },
        ],
      };

    case "REX_DONE": {
      const { product_id, success, savings, message, is_claim } = action.payload;
      // Claims use CLAIM_SUBMITTED / CLAIM_FAILED so they don't collide with
      // negotiation outcomes (SUCCESS / FAILED) and the UI can show the right buttons.
      const terminalStatus = is_claim
        ? (success ? "CLAIM_SUBMITTED" : "CLAIM_FAILED")
        : (success ? "SUCCESS" : "FAILED");
      const updatedProducts = state.rexProducts.map((p) =>
        p.product_id === product_id
          ? { ...p, status: terminalStatus, savings, reason: message }
          : p
      );
      const newTotalBattles = state.totalBattles + 1;
      const newTotalWins    = state.totalWins + (success ? 1 : 0);
      const newWinStreak    = success ? state.winStreak + 1 : 0;
      const newWinRate      = Math.round((newTotalWins / newTotalBattles) * 100);
      return {
        ...state,
        rexActiveProduct: null,
        rexStatus: "done",
        activeBattles: Math.max(0, state.activeBattles - 1),
        totalBattles: newTotalBattles,
        totalWins:    newTotalWins,
        winStreak:    newWinStreak,
        winRate:      newWinRate,
        totalSaved: success ? state.totalSaved + savings : state.totalSaved,
        savingsBreakdown: {
          ...state.savingsBreakdown,
          rex: success ? state.savingsBreakdown.rex + savings : state.savingsBreakdown.rex,
        },
        rexProducts: updatedProducts,
        battleFeed: [
          ...state.battleFeed,
          { product_id, message: `[DONE] ${message}`, timestamp: new Date().toISOString() },
        ],
        activityFeed: [
          feedEntry("rex", success ? `Rex won — recovered $${savings?.toFixed(2)}` : `Rex battle ended: ${message}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };
    }

    case "WS_CONNECTED":
      return { ...state, connected: true };
    case "WS_DISCONNECTED":
      return { ...state, connected: false };

    case "BATCH_STARTED": {
      const callMap = {};
      for (const t of action.payload.targets) {
        callMap[t.name] = { call_id: null, status: "CALLING", transcriptChunks: [], transcript: "", answers: {} };
      }
      return {
        ...state,
        batchStatus: "running",
        activeBatchId: action.payload.batch_id,
        batchItem: action.payload.item,
        batchQuestions: action.payload.questions,
        batchTargets: action.payload.targets,
        batchCallMap: callMap,
        batchComplete: null,
        activityFeed: [
          feedEntry("rex", `Intel: ${action.payload.targets.length} calls firing for "${action.payload.item}"`),
          ...state.activityFeed.slice(0, 19),
        ],
      };
    }

    case "BATCH_CALL_STARTED":
      return {
        ...state,
        batchCallMap: {
          ...state.batchCallMap,
          [action.payload.target_name]: {
            ...(state.batchCallMap[action.payload.target_name] || {}),
            call_id: action.payload.call_id,
            status: "CALLING",
          },
        },
      };

    case "BATCH_CALL_PROGRESS": {
      const prev = state.batchCallMap[action.payload.target_name] || {};
      return {
        ...state,
        batchCallMap: {
          ...state.batchCallMap,
          [action.payload.target_name]: {
            ...prev,
            transcriptChunks: [...(prev.transcriptChunks || []), action.payload.transcript_chunk],
          },
        },
      };
    }

    case "BATCH_CALL_DONE":
      return {
        ...state,
        batchCallMap: {
          ...state.batchCallMap,
          [action.payload.target_name]: {
            ...(state.batchCallMap[action.payload.target_name] || {}),
            status: action.payload.status,
            transcript: action.payload.transcript,
            answers: action.payload.answers,
          },
        },
        activityFeed: [
          feedEntry("rex", `Call to ${action.payload.target_name}: ${action.payload.status}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "BATCH_COMPLETE":
      return {
        ...state,
        batchStatus: "done",
        batchComplete: action.payload,
        activityFeed: [
          feedEntry("rex", `Intel complete — ${action.payload.results?.length || 0} calls finished`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    // ── Intel Gathering (Google Maps pipeline) ───────────────────
    case "INTEL_GATHER_STARTED": {
      const scrapeMap = {};
      for (let i = 0; i < (action.payload.total || 0); i++) {
        scrapeMap[i] = { phase: "pending", status: "pending", business_name: "", phone: "", rating: "", message: "Waiting..." };
      }
      return {
        ...state,
        intelSessionId: action.payload.session_id,
        intelQuery: action.payload.query,
        intelScrapeMap: scrapeMap,
        intelQuestionsMap: {},
        batchStatus: "running",
        batchCallMap: {},
        batchComplete: null,
        batchTargets: [],
        batchQuestions: [],
        activeBatchId: action.payload.session_id,
        activityFeed: [
          feedEntry("rex", `Intel: scraping ${action.payload.total} Google Maps listings for "${action.payload.query}"`),
          ...state.activityFeed.slice(0, 19),
        ],
      };
    }

    case "INTEL_SCRAPING": {
      const p = action.payload;
      const prev = state.intelScrapeMap[p.idx] || {};
      return {
        ...state,
        intelScrapeMap: {
          ...state.intelScrapeMap,
          [p.idx]: {
            ...prev,
            phase: p.phase,
            status: p.status,
            business_name: p.business_name || prev.business_name || "",
            phone: p.phone || prev.phone || "",
            rating: p.rating || prev.rating || "",
            message: p.message || "",
          },
        },
      };
    }

    case "INTEL_QUESTIONS_READY": {
      const p = action.payload;
      const newTargets = [...state.batchTargets];
      if (!newTargets.find(t => t.name === p.business_name)) {
        newTargets.push({ name: p.business_name, phone: p.phone || "" });
      }
      return {
        ...state,
        intelQuestionsMap: {
          ...state.intelQuestionsMap,
          [p.idx]: {
            business_name: p.business_name,
            phone: p.phone || "",
            all_phones: p.all_phones || [],
            questions: p.questions,
            script_context: p.script_context,
          },
        },
        batchTargets: newTargets,
        batchCallMap: {
          ...state.batchCallMap,
          [p.business_name]: state.batchCallMap[p.business_name] || { call_id: null, status: "QUEUED", transcriptChunks: [], transcript: "", answers: {} },
        },
        activityFeed: [
          feedEntry("rex", `Questions generated for ${p.business_name}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };
    }

    case "INTEL_COMPLETE": {
      const p = action.payload;
      return {
        ...state,
        batchStatus: "done",
        batchComplete: {
          ...p,
          questions: Object.entries(p.category_questions || {}).map(([, v]) => v),
          category_questions: p.category_questions,
        },
        activityFeed: [
          feedEntry("rex", `Intel complete — ${p.results?.length || 0} businesses compared`),
          ...state.activityFeed.slice(0, 19),
        ],
      };
    }

    // ── Autonomous Checkout ──────────────────────────────────────
    case "CHECKOUT_UPDATE": {
      const p = action.payload;
      const isScreenshot = !!p.screenshot;
      const newProduct = (p.product_name || p.retailer || p.price != null)
        ? {
            name: p.product_name || state.checkoutProduct?.name,
            retailer: p.retailer || state.checkoutProduct?.retailer,
            price: p.price ?? state.checkoutProduct?.price,
            savings: p.savings ?? state.checkoutProduct?.savings,
          }
        : state.checkoutProduct;

      // Append to checkout log (keep last 50 lines)
      const newLog = p.message
        ? [...state.checkoutLogs.slice(-49), { id: ++_feedIdCounter, message: p.message, status: p.status, timestamp: p.timestamp || new Date().toISOString() }]
        : state.checkoutLogs;

      return {
        ...state,
        checkoutStatus: p.status || state.checkoutStatus,
        checkoutProduct: newProduct,
        checkoutLogs: newLog,
        checkoutScreenshot: isScreenshot && p.status === "CONFIRMED" ? p.screenshot : state.checkoutScreenshot,
        verifyScreenshot:  isScreenshot && p.status === "VERIFIED"  ? p.screenshot : state.verifyScreenshot,
        activityFeed: p.message ? [
          feedEntry("checkout", p.message),
          ...state.activityFeed.slice(0, 19),
        ] : state.activityFeed,
      };
    }

    case "CHECKOUT_PRICES":
      return {
        ...state,
        checkoutPrices: action.payload.prices || [],
        activityFeed: [
          feedEntry("checkout", `Found ${action.payload.prices?.length || 0} prices — best: $${action.payload.prices?.[0]?.price?.toFixed(2) || "?"} at ${action.payload.prices?.[0]?.retailer || "?"}`),
          ...state.activityFeed.slice(0, 19),
        ],
      };

    case "ORDER_CONFIRMED_TOAST":
      return { ...state, orderConfirmedToast: action.payload };

    case "DISMISS_CONFIRMED_TOAST":
      return { ...state, orderConfirmedToast: null };

    case "SET_PAYMENT_PROFILE":
      return { ...state, paymentProfile: action.payload };

    case "SET_ACTIVE_CHECKOUT":
      return {
        ...state,
        activeCheckoutId: action.payload.order_id,
        checkoutIntent: action.payload.intent,
        checkoutStatus: "SEARCHING",
        checkoutProduct: null,
        checkoutScreenshot: null,
        verifyScreenshot: null,
        checkoutPrices: [],
        checkoutLogs: [],
        browserFrames: [],
      };

    default:
      return state;
  }
}

export function PriceWarProvider({ children }) {
  const [state, dispatch] = useReducer(priceWarReducer, initialState);

  // Pick up scout data written to localStorage by the extension's background.js
  useEffect(() => {
    function onStorage(e) {
      if (e.key !== SCOUT_CACHE_KEY || !e.newValue) return;
      try {
        const data = JSON.parse(e.newValue);
        if (data && data.type === "scout_complete") {
          dispatch({ type: "SCOUT_COMPLETE", payload: data });
        }
      } catch { /* ignore */ }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <PriceWarContext.Provider value={{ state, dispatch }}>
      {children}
    </PriceWarContext.Provider>
  );
}

export function usePriceWar() {
  const ctx = useContext(PriceWarContext);
  if (!ctx) throw new Error("usePriceWar must be used within PriceWarProvider");
  return ctx;
}
