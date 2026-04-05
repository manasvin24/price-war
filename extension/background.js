/**
 * Background service worker — maintains WebSocket connection to backend,
 * relays scout_complete and shield events to popup/content scripts,
 * manages War Room tab, and watches URLs for Shield auto-trigger.
 *
 * State is stored PER TAB using keys:
 *   tab_{tabId}_scout  → { product, detected, status, result }
 *   tab_{tabId}_shield → { status, result, checkout_url }
 */

const WS_URL = "ws://localhost:8000/ws";
const API_URL = "http://localhost:8000";
const WARROOM_URL = "http://localhost:3000";

const CHECKOUT_PATTERNS = ["/cart", "/checkout", "/payment", "/order"];
const PW_EXTENSION_KEY = "pw-ext-static-key-2025";

function authHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${PW_EXTENSION_KEY}`,
  };
}

// ── Per-tab key helpers ──────────────────────────────────────────────
function scoutKey(tabId) { return `tab_${tabId}_scout`; }
function shieldKey(tabId) { return `tab_${tabId}_shield`; }

// ── In-memory scan routing (tracks which tab triggered the active scan) ──
let scanningTabId = null;
let shieldScanTabId = null;

// ── WebSocket ────────────────────────────────────────────────────────

let ws = null;
let reconnectTimer = null;
let loggedBackendHint = false;

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

/** Ping HTTP first so we never open a WebSocket when nothing listens on :8000 */
async function backendReachable() {
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), 2500);
  try {
    const res = await fetch(`${API_URL}/health`, { signal: c.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(id);
  }
}

function attachWebSocketHandlers(socket) {
  socket.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);

      if (data.type === "scout_complete") {
        const tid = scanningTabId;
        if (tid) {
          const key = scoutKey(tid);
          chrome.storage.local.get([key], (s) => {
            chrome.storage.local.set({
              [key]: { ...(s[key] || {}), result: data, status: "done" },
            });
          });
          chrome.runtime.sendMessage({ type: "scout_complete", data, tabId: tid }).catch(() => {});
          scanningTabId = null;
        }
        // Write scout result into War Room's localStorage so it persists across refreshes
        _cacheScoutInWarRoom(data);
      }

      if (data.type === "shield_results") {
        const tid = shieldScanTabId;
        if (tid) {
          const key = shieldKey(tid);
          chrome.storage.local.get([key], (s) => {
            chrome.storage.local.set({
              [key]: { ...(s[key] || {}), result: data, status: "done" },
            });
          });
          chrome.runtime.sendMessage({ type: "shield_results", data, tabId: tid }).catch(() => {});
          _relayToContentScript(data, tid);
          _updateBadge(data.total_saved);
          shieldScanTabId = null;
        }
      }

      if (data.type === "shield_clean") {
        const tid = shieldScanTabId;
        if (tid) {
          const key = shieldKey(tid);
          chrome.storage.local.get([key], (s) => {
            chrome.storage.local.set({
              [key]: { ...(s[key] || {}), result: data, status: "done" },
            });
          });
          chrome.runtime.sendMessage({ type: "shield_clean", data, tabId: tid }).catch(() => {});
          _relayToContentScript(data, tid);
          shieldScanTabId = null;
        }
      }
    } catch (e) {
      console.error("[PriceWar] Failed to parse WS message:", e);
    }
  };

  socket.onopen = () => {
    loggedBackendHint = false;
    console.log("[PriceWar] WebSocket connected");
    clearReconnectTimer();
  };

  socket.onclose = () => {
    if (ws === socket) ws = null;
    clearReconnectTimer();
    reconnectTimer = setTimeout(startWebSocketLoop, 4000);
  };

  socket.onerror = () => {
    try { socket.close(); } catch { /* ignore */ }
  };
}

function openWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  const socket = new WebSocket(WS_URL);
  ws = socket;
  attachWebSocketHandlers(socket);
}

async function startWebSocketLoop() {
  clearReconnectTimer();
  const ok = await backendReachable();
  if (!ok) {
    if (!loggedBackendHint) {
      console.info(
        "[PriceWar] Backend not running at %s — start it with: cd backend && python -m uvicorn main:app --host 0.0.0.0 --port 8000",
        API_URL
      );
      loggedBackendHint = true;
    }
    reconnectTimer = setTimeout(startWebSocketLoop, 5000);
    return;
  }
  openWebSocket();
}

startWebSocketLoop();

// ── Shield: relay events to a specific content script tab ───────────

function _relayToContentScript(data, tabId) {
  if (tabId) {
    chrome.tabs.sendMessage(tabId, { type: data.type, data }).catch(() => {});
    return;
  }
  // Fallback: active tab
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.id) {
      chrome.tabs.sendMessage(tabs[0].id, { type: data.type, data }).catch(() => {});
    }
  });
}

function _updateBadge(totalSaved) {
  if (totalSaved > 0) {
    chrome.action.setBadgeText({ text: `$${Math.round(totalSaved)}` });
    chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
  }
}

// ── Push scout results into War Room's localStorage ─────────────────

function _cacheScoutInWarRoom(data) {
  chrome.tabs.query({ url: `${WARROOM_URL}/*` }, (tabs) => {
    const payload = JSON.stringify({ ...data, _cachedAt: Date.now() });
    for (const tab of tabs) {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (json) => {
          try { localStorage.setItem("pw_scout_cache", json); } catch {}
        },
        args: [payload],
      }).catch(() => {});
    }
  });
}

// ── Tab lifecycle: clear per-tab state when tab is closed ────────────

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.remove([scoutKey(tabId), shieldKey(tabId)]);
});

// ── Shield: URL watcher — scoped to the specific tab ────────────────

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;

  const url = changeInfo.url;

  // Clear scout state for this tab on navigation (content script will re-detect)
  chrome.storage.local.remove([scoutKey(tabId)]);

  const isCheckout = CHECKOUT_PATTERNS.some((p) => url.includes(p));
  if (isCheckout) {
    console.log("[PriceWar] Checkout page detected (tab %d):", tabId, url);

    shieldScanTabId = tabId;
    const key = shieldKey(tabId);
    chrome.storage.local.set({ [key]: { status: "scanning", result: null, checkout_url: url } });

    // Notify popup if it's open
    chrome.runtime.sendMessage({ type: "shield_scanning", url, tabId }).catch(() => {});

    fetch(`${API_URL}/shield/scan`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ checkout_url: url }),
    }).catch((err) => {
      console.error("[PriceWar] Shield scan request failed:", err);
      chrome.storage.local.get([key], (s) => {
        chrome.storage.local.set({ [key]: { ...(s[key] || {}), status: "error" } });
      });
    });
  } else {
    // Navigated away from checkout — clear shield state for this tab
    chrome.storage.local.remove([shieldKey(tabId)]);
    if (shieldScanTabId === tabId) shieldScanTabId = null;
  }
});

// ── Message handler ──────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "product_detected") {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ ok: true }); return; }

    const key = scoutKey(tabId);
    chrome.storage.local.get([key], (prev) => {
      const old = prev[key]?.product;
      const newP = message.data;
      const changed =
        !old ||
        old.product_name !== newP.product_name ||
        old.retailer !== newP.retailer;

      chrome.storage.local.set({
        [key]: {
          product: newP,
          detected: true,
          status: "detected",
          result: changed ? null : (prev[key]?.result || null),
        },
      });
    });
    sendResponse({ ok: true });
  }

  if (message.type === "trigger_scan") {
    const { product_name, current_price, retailer, tabId } = message.data;

    scanningTabId = tabId || null;

    if (tabId) {
      const key = scoutKey(tabId);
      chrome.storage.local.get([key], (s) => {
        chrome.storage.local.set({ [key]: { ...(s[key] || {}), status: "scanning" } });
      });
    }

    fetch(`${API_URL}/scout/scan`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ product_name, current_price, retailer }),
    })
      .then((res) => res.json())
      .then(() => { sendResponse({ ok: true }); })
      .catch((err) => {
        console.error("[PriceWar] Scan request failed:", err);
        if (tabId) {
          const key = scoutKey(tabId);
          chrome.storage.local.get([key], (s) => {
            chrome.storage.local.set({ [key]: { ...(s[key] || {}), status: "error" } });
          });
        }
        sendResponse({ ok: false, error: err.message });
      });

    return true; // keep message channel open for async sendResponse
  }

  if (message.type === "open_warroom") {
    // Warroom is an SPA served at "/" — there is no /dashboard route, so a
    // request to /dashboard returns a blank page. Always target "/" and pass
    // product/price/retailer as query params so the warroom can kick off its
    // own scout scan on mount (WebSocket broadcasts are missed if the tab
    // wasn't open when the original scan completed).
    const p = message.product || {};
    const short = (p.product_name || message.product_name || "")
      .split(/\s+/)
      .slice(0, 5)
      .join(" ");
    const params = new URLSearchParams();
    if (short) params.set("product", short);
    if (p.current_price != null) params.set("price", String(p.current_price));
    if (p.retailer) params.set("retailer", p.retailer);
    const qs = params.toString();
    const url = `${WARROOM_URL}/${qs ? "?" + qs : ""}`;
    chrome.tabs.query({ url: `${WARROOM_URL}/*` }, (tabs) => {
      if (tabs.length > 0) {
        chrome.tabs.update(tabs[0].id, { active: true, url });
      } else {
        chrome.tabs.create({ url });
      }
    });
  }
});
