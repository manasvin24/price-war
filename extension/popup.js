// ── Element refs ────────────────────────────────────────────────────────────

const stateNone    = document.getElementById("state-no-product");
const stateLoading = document.getElementById("state-loading");
const stateResult  = document.getElementById("state-result");

const shieldSection  = document.getElementById("shield-section");
const shieldScanning = document.getElementById("shield-scanning");
const shieldResults  = document.getElementById("shield-results");
const shieldUrlEl    = document.getElementById("shield-url");

const wsDot   = document.getElementById("ws-dot");
const wsLabel = document.getElementById("ws-label");

// ── Active tab ID (set once on boot, used by all listeners) ─────────────────
let activeTabId = null;

// ── Scout helpers ────────────────────────────────────────────────────────────

function showScoutState(state) {
  stateNone.classList.remove("active");
  stateLoading.classList.remove("active");
  stateResult.classList.remove("active");
  state.classList.add("active");
}

const RANK_COLORS = ["#FF5C00", "#C84BEA", "#E8366B", "#FF8C42"];

function renderScoutResult(data) {
  if (!data || !data.prices) return;

  document.getElementById("r-product").textContent = data.product_name || "Unknown product";

  const priceListEl = document.getElementById("r-price-list");

  if (!data.prices.length) {
    priceListEl.innerHTML = `<div style="font-size:calc(10px + var(--font-bump));color:#3f3f46;text-align:center;padding:6px 0">No prices found</div>`;
  } else {
    const sorted = [...data.prices].sort((a, b) => a.price - b.price);
    let html = "";

    sorted.forEach((p, idx) => {
      const rank = idx + 1;
      const rankClass = rank <= 3 ? `rank-${rank}` : "rank-other";
      const color = RANK_COLORS[idx] || "#52525b";
      const nameHtml = p.url
        ? `<a href="${p.url}" target="_blank" rel="noopener noreferrer" class="retailer-name" style="color:${rank === 1 ? "#111111" : "#444444"};text-decoration:none" title="View on ${p.retailer}">${p.retailer}</a>`
        : `<span class="retailer-name" style="color:${rank === 1 ? "#111111" : "#444444"}">${p.retailer}</span>`;

      html += `
        <div class="price-row ${rankClass}">
          <div class="rank-badge">${rank}</div>
          ${nameHtml}
          <span class="price-val" style="color:${color}">$${p.price.toFixed(2)}</span>
          ${rank === 1 ? `<span style="font-size:calc(7px + var(--font-bump));letter-spacing:1px;padding:1px 4px;border-radius:3px;background:rgba(255,92,0,0.08);color:#FF5C00;border:1px solid rgba(255,92,0,0.15);flex-shrink:0">BEST</span>` : ""}
        </div>
      `;
    });

    priceListEl.innerHTML = html;
  }



  showScoutState(stateResult);
}

function isValidScoutResult(result) {
  return result && result.type === "scout_complete" && Array.isArray(result.prices);
}

/**
 * Strict product match: require exact name OR >= 60% word overlap.
 * Prevents "iPhone 14" cached result showing for "iPhone 15" (different product).
 */
function resultMatchesProduct(result, product) {
  if (!result || !product) return false;
  const rName = (result.product_name || "").toLowerCase().trim();
  const pName = (product.product_name || "").toLowerCase().trim();
  if (!rName || !pName) return false;
  if (rName === pName) return true;

  // Word-overlap check — ignore short words (articles, prepositions)
  const words = (s) => new Set(s.split(/\s+/).filter((w) => w.length > 2));
  const rWords = words(rName);
  const pWords = words(pName);
  if (rWords.size === 0 || pWords.size === 0) return false;
  const smaller = rWords.size <= pWords.size ? rWords : pWords;
  const larger  = rWords.size <= pWords.size ? pWords : rWords;
  let overlap = 0;
  smaller.forEach((w) => { if (larger.has(w)) overlap++; });
  return overlap / smaller.size >= 0.6;
}

// ── Shield helpers ───────────────────────────────────────────────────────────

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

function showShieldScanning(url) {
  shieldSection.classList.add("active");
  shieldResults.classList.remove("active");
  shieldResults.innerHTML = "";
  shieldScanning.classList.add("active");

  if (url) {
    try {
      const host = new URL(url).hostname.replace("www.", "");
      shieldUrlEl.textContent = host;
    } catch {
      shieldUrlEl.textContent = "Checkout page detected";
    }
  }
}

function renderShieldResults(data) {
  shieldSection.classList.add("active");
  shieldScanning.classList.remove("active");
  shieldResults.classList.add("active");

  if (data.checkout_url) {
    try {
      const host = new URL(data.checkout_url).hostname.replace("www.", "");
      shieldUrlEl.textContent = host;
    } catch { /* ignore */ }
  }

  const isClean = data.type === "shield_clean";

  if (isClean) {
    shieldResults.innerHTML = `
      <div class="shield-clean">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <polyline points="9 12 11 14 15 10"/>
        </svg>
        <div>
          <div class="shield-clean-text">ALL CLEAR</div>
          <div class="shield-clean-sub">No dark patterns or scam indicators detected</div>
        </div>
      </div>
    `;
    return;
  }

  const patterns = (data.patterns || []).sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)
  );
  const totalSaved = data.total_saved || 0;

  // Check if any pattern is scam-related
  const scamPatterns = patterns.filter((p) =>
    (p.pattern_name || "").toLowerCase().includes("scam") ||
    (p.pattern_name || "").toLowerCase().includes("fraud") ||
    (p.severity === "critical")
  );
  const scamWarning = scamPatterns.length > 0
    ? `<div class="scam-warning">⚠ POTENTIAL SCAM SITE DETECTED</div>`
    : "";

  let html = `
    ${scamWarning}
    <div class="threats-header">
      <span class="threats-count">⚠ ${patterns.length} THREAT${patterns.length !== 1 ? "S" : ""} DETECTED</span>
      ${totalSaved > 0 ? `<span class="threats-saved">SAVE $${totalSaved.toFixed(2)}</span>` : ""}
    </div>
  `;

  const display = patterns.slice(0, 4);
  for (const p of display) {
    const sev = p.severity || "low";
    const name = (p.pattern_name || "unknown").replace(/_/g, " ").toUpperCase();
    const hasCost = p.cost > 0;
    html += `
      <div class="pattern-item">
        <div class="severity-dot severity-${sev}"></div>
        <span class="pattern-name">${name}</span>
        <span class="pattern-cost ${hasCost ? "" : "no-cost"}">${hasCost ? "$" + p.cost.toFixed(2) : sev.toUpperCase()}</span>
      </div>
    `;
  }

  if (patterns.length > 4) {
    html += `<div style="font-size:calc(9px + var(--font-bump));color:#3f3f46;letter-spacing:1px;margin-top:5px;text-align:center">+${patterns.length - 4} MORE THREATS</div>`;
  }

  shieldResults.innerHTML = html;
}

// ── WS status indicator ──────────────────────────────────────────────────────

function setWsStatus(live) {
  if (live) {
    wsDot.classList.add("live");
    wsLabel.textContent = "LIVE";
  } else {
    wsDot.classList.remove("live");
    wsLabel.textContent = "OFFLINE";
  }
}

// ── Boot: resolve active tab then read per-tab storage ───────────────────────

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  activeTabId = tabs[0]?.id ?? null;
  if (!activeTabId) {
    showScoutState(stateNone);
    return;
  }

  const sKey = `tab_${activeTabId}_scout`;
  const hKey = `tab_${activeTabId}_shield`;

  chrome.storage.local.get([sKey, hKey], (store) => {
    const scout  = store[sKey]  || {};
    const shield = store[hKey] || {};

    // ── Shield (only show if active tab is the checkout tab) ──
    if (shield.status === "scanning" && !shield.result) {
      showShieldScanning(shield.checkout_url);
    } else if (shield.result) {
      renderShieldResults(shield.result);
    }

    // ── Scout ──
    if (!scout.detected || !scout.product) {
      showScoutState(stateNone);
    } else if (isValidScoutResult(scout.result) && resultMatchesProduct(scout.result, scout.product)) {
      renderScoutResult(scout.result);
    } else {
      showScoutState(stateLoading);
      if (scout.status !== "scanning") {
        chrome.runtime.sendMessage({
          type: "trigger_scan",
          data: { ...scout.product, tabId: activeTabId },
        });
      }
    }

    setWsStatus(!!(scout.result || shield.result));
  });
});

// ── Runtime message listener (filter by tabId) ───────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  // Ignore messages intended for a different tab
  if (msg.tabId != null && msg.tabId !== activeTabId) return;

  if (msg.type === "shield_scanning") {
    showShieldScanning(msg.url);
    setWsStatus(true);
  }

  if (msg.type === "shield_results" || msg.type === "shield_clean") {
    renderShieldResults(msg.data);
    setWsStatus(true);
  }

  if (msg.type === "scout_complete" && isValidScoutResult(msg.data)) {
    renderScoutResult(msg.data);
    setWsStatus(true);
  }
});

// ── Storage change listener (scoped to active tab's keys) ────────────────────

chrome.storage.onChanged.addListener((changes) => {
  if (!activeTabId) return;

  const sKey = `tab_${activeTabId}_scout`;
  const hKey = `tab_${activeTabId}_shield`;

  const newScout  = changes[sKey]?.newValue;
  const newShield = changes[hKey]?.newValue;

  if (newScout?.result && isValidScoutResult(newScout.result)) {
    renderScoutResult(newScout.result);
    setWsStatus(true);
  }

  if (newShield?.result) {
    renderShieldResults(newShield.result);
    setWsStatus(true);
  }

  if (newShield?.status === "scanning" && !newShield?.result) {
    showShieldScanning(newShield.checkout_url);
  }
});

// ── Buttons ──────────────────────────────────────────────────────────────────

function openWarRoom() {
  if (!activeTabId) return;
  const sKey = `tab_${activeTabId}_scout`;
  chrome.storage.local.get([sKey], (store) => {
    const product = store[sKey]?.product || null;
    chrome.runtime.sendMessage({
      type: "open_warroom",
      product, // { product_name, current_price, retailer }
      product_name: product?.product_name || "",
    });
  });
}

const btnWarroom = document.getElementById("btn-warroom");
if (btnWarroom) btnWarroom.addEventListener("click", openWarRoom);

const btnFooter = document.getElementById("btn-footer-warroom");
if (btnFooter) btnFooter.addEventListener("click", openWarRoom);
