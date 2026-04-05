/**
 * Content script — runs on every page load.
 *
 * Scout: Detects product pages by scanning for three DOM signals.
 *        Sends product_detected to background.js — background owns storage.
 * Shield: Receives shield_results/shield_clean from background.js
 *         and injects HUD banners into checkout page DOM.
 */

// ═══════════════════════════════════════════════════════════════════
// SCOUT — Product Page Detection (Step 1)
// ═══════════════════════════════════════════════════════════════════

const KNOWN_RETAILERS = [
  "amazon.com",
  "walmart.com",
  "bestbuy.com",
  "target.com",
  "newegg.com",
];

function detectRetailer() {
  const host = window.location.hostname.replace("www.", "");
  return KNOWN_RETAILERS.find((r) => host.includes(r)) || null;
}

/**
 * Parse first USD amount from text (whole dollars + optional cents).
 */
function parseUsd(text) {
  if (!text) return null;
  const m = String(text).match(/\$\s?([\d,]+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Amazon PDP: never use document-wide "span" — the first $ on the page is often
 * a coupon, promo line, or per-unit snippet, not the buy box.
 */
function extractPriceAmazon() {
  const roots = [
    document.querySelector("#corePrice_feature_div"),
    document.querySelector("#corePriceDisplay_desktop_feature_div"),
    document.querySelector("#ppd"),
    document.querySelector("#centerCol"),
  ].filter(Boolean);

  const trySelectors = [
    ".apexPriceToPay .a-offscreen",
    ".reinventPricePriceToPayMargin .a-offscreen",
    "span.a-price.a-text-price .a-offscreen",
    ".a-price.a-text-price .a-offscreen",
    ".a-price .a-offscreen",
    "#priceblock_ourprice",
    "#priceblock_dealprice",
    "#tp_price_block_total_price_ww .a-offscreen",
  ];

  for (const root of roots) {
    for (const sel of trySelectors) {
      const el = root.querySelector(sel);
      if (!el) continue;
      const v = parseUsd(el.textContent || el.innerText);
      if (v != null && v >= 1) return v;
    }
  }

  const candidates = [];
  for (const root of roots) {
    root.querySelectorAll(".a-price .a-offscreen").forEach((el) => {
      const v = parseUsd(el.textContent);
      if (v != null && v >= 1 && v < 1000000) candidates.push(v);
    });
  }
  if (candidates.length === 0) return null;
  const premium = candidates.filter((x) => x >= 25);
  if (premium.length) return Math.min(...premium);
  const decent = candidates.filter((x) => x >= 5);
  if (decent.length) return Math.min(...decent);
  return Math.min(...candidates);
}

function extractPrice() {
  const retailer = detectRetailer();
  if (retailer === "amazon.com") {
    const amz = extractPriceAmazon();
    if (amz != null) return amz;
  }

  const priceSelectors = [
    '[data-testid="price"]',
    ".price-current",
    '[itemprop="price"]',
    ".pdp-price",
    '[class*="Price"]',
    '[class*="price-"]',
  ];

  for (const sel of priceSelectors) {
    const els = document.querySelectorAll(sel);
    for (const el of els) {
      const v = parseUsd(el.textContent || "");
      if (v != null && v >= 0.01) return v;
    }
  }
  return null;
}

const BAD_PRODUCT_TITLE_REGEX =
  /^(chat history|chats?|messages?|sign in|sign out|log in|register|shopping cart|your cart|cart|menu|navigation|search results|filters?|sort by|department|customer reviews?|reviews?|questions?|related searches?)$/i;

function normalizeTitleText(s) {
  return String(s || "")
    .replace(/\s+/g, " ")
    .trim();
}

function isPlausibleProductTitle(s) {
  const t = normalizeTitleText(s);
  if (t.length < 4 || t.length > 240) return false;
  if (BAD_PRODUCT_TITLE_REGEX.test(t)) return false;
  return true;
}

function stripLeadingSiteLabel(s) {
  let t = normalizeTitleText(s);
  t = t.replace(/^(Amazon\.com|Amazon)\s*:\s*/i, "");
  t = t.replace(/^(Walmart\.com|Walmart|Target|Best Buy|Newegg)\s*(\||:|\s-)\s*/i, "");
  return t.trim();
}

function extractJsonLdProductName() {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      let data = JSON.parse(script.textContent);
      const visit = (node) => {
        if (!node || typeof node !== "object") return null;
        const types = node["@type"];
        const typeList = Array.isArray(types) ? types : types ? [types] : [];
        const isProduct = typeList.some((x) => String(x).toLowerCase() === "product");
        if (isProduct && typeof node.name === "string" && isPlausibleProductTitle(node.name)) {
          return normalizeTitleText(node.name);
        }
        return null;
      };
      if (Array.isArray(data)) {
        for (const item of data) {
          const n = visit(item);
          if (n) return n;
        }
      } else if (data && data["@graph"] && Array.isArray(data["@graph"])) {
        for (const item of data["@graph"]) {
          const n = visit(item);
          if (n) return n;
        }
      } else {
        const n = visit(data);
        if (n) return n;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function extractMetaTitle() {
  const og = document.querySelector('meta[property="og:title"]');
  if (og?.content) {
    const t = stripLeadingSiteLabel(og.content);
    if (isPlausibleProductTitle(t)) return t.substring(0, 200);
  }
  const tw = document.querySelector('meta[name="twitter:title"]');
  if (tw?.content) {
    const t = stripLeadingSiteLabel(tw.content);
    if (isPlausibleProductTitle(t)) return t.substring(0, 200);
  }
  return null;
}

function extractProductNameFromRetailDom(retailer) {
  const selectorsByHost = {
    "amazon.com": [
      "#productTitle",
      "#title #productTitle",
      "#titleSection #productTitle",
      "h1.a-size-large.product-title-word-break",
      "#item_title",
    ],
    "walmart.com": [
      '[itemprop="name"]',
      '[data-automation-id="product-title"]',
      "h1#main-title",
      "h1.prod-ProductTitle",
    ],
    "target.com": [
      '[data-test="product-title"]',
      "h1[data-test='product-title']",
      "h1.Heading__StyledHeading",
      '[data-test="@web/ProductTitle"]',
    ],
    "bestbuy.com": [
      ".sku-title h1",
      '[data-testid="product-title"]',
      ".heading-5.v-fw-medium",
    ],
    "newegg.com": [
      "#productTitle",
      ".product-title",
      "h1.product-title",
    ],
  };

  const list = selectorsByHost[retailer] || [];
  for (const sel of list) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const raw = el.textContent || el.getAttribute("content") || "";
    const t = normalizeTitleText(raw);
    if (isPlausibleProductTitle(t)) return t.substring(0, 200);
  }
  return null;
}

function extractHeadingFromMainContent() {
  const roots = document.querySelectorAll(
    'main h1, [role="main"] h1, #main h1, #content h1, #dp-container h1, #root h1, #centerCol h1'
  );
  for (const h1 of roots) {
    if (h1.closest("nav, header, footer, aside, [role='navigation'], [data-chat], [class*='chat'], [id*='chat']")) {
      continue;
    }
    const t = normalizeTitleText(h1.textContent || "");
    if (isPlausibleProductTitle(t)) return t.substring(0, 200);
  }
  return null;
}

function decodeProductSlug(segment) {
  try {
    let s = decodeURIComponent(segment);
    s = s.replace(/[-_]+/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    if (!s) return null;
    if (BAD_PRODUCT_TITLE_REGEX.test(s)) return null;
    return s;
  } catch {
    return null;
  }
}

function extractProductNameFromUrl(retailer) {
  if (!retailer) return null;
  const url = new URL(window.location.href);
  const path = url.pathname;
  const q = url.searchParams;

  if (retailer === "amazon.com") {
    const searchKeys = ["k", "field-keywords", "keywords"];
    for (const key of searchKeys) {
      const raw = q.get(key);
      if (!raw) continue;
      const t = normalizeTitleText(raw.replace(/\+/g, " "));
      if (t.length >= 2 && !BAD_PRODUCT_TITLE_REGEX.test(t)) return t.substring(0, 200);
    }
    const dpSlug = path.match(/\/([^/]+)\/dp\/[A-Z0-9]{10}(?:\/|$)/i);
    if (dpSlug && dpSlug[1]) {
      const ignore = /^(dp|gp|hz|s|b|slp|stores)$/i;
      if (!ignore.test(dpSlug[1])) {
        const t = decodeProductSlug(dpSlug[1]);
        if (t && t.length >= 3) return t.substring(0, 200);
      }
    }
  }

  if (retailer === "walmart.com") {
    const ip = path.match(/\/ip\/([^/]+)(?:\/|$)/i);
    if (ip && ip[1] && !/^\d+$/.test(ip[1])) {
      const t = decodeProductSlug(ip[1]);
      if (t && t.length >= 3) return t.substring(0, 200);
    }
    const qv = q.get("q") || q.get("query");
    if (qv) {
      const t = normalizeTitleText(qv);
      if (t.length >= 2 && !BAD_PRODUCT_TITLE_REGEX.test(t)) return t.substring(0, 200);
    }
  }

  if (retailer === "target.com") {
    const pe = path.match(/\/p\/([^/]+)\//i);
    if (pe && pe[1] && pe[1] !== "-") {
      const t = decodeProductSlug(pe[1]);
      if (t && t.length >= 3) return t.substring(0, 200);
    }
    const tq = q.get("searchTerm") || q.get("keyword");
    if (tq) {
      const t = normalizeTitleText(tq);
      if (t.length >= 2 && !BAD_PRODUCT_TITLE_REGEX.test(t)) return t.substring(0, 200);
    }
  }

  if (retailer === "bestbuy.com") {
    const site = path.match(/\/site\/([^/]+)\/\d+\.p$/i);
    if (site && site[1]) {
      const t = decodeProductSlug(site[1]);
      if (t && t.length >= 3) return t.substring(0, 200);
    }
    const sq = q.get("st") || q.get("qp");
    if (sq && !/^\d+$/.test(sq)) {
      const t = normalizeTitleText(sq);
      if (t.length >= 2 && !BAD_PRODUCT_TITLE_REGEX.test(t)) return t.substring(0, 200);
    }
  }

  if (retailer === "newegg.com") {
    const pslug = path.match(/\/p\/([^/?]+)/i);
    if (pslug && pslug[1]) {
      const t = decodeProductSlug(pslug[1]);
      if (t && t.length >= 3) return t.substring(0, 200);
    }
    const nq = q.get("Description") || q.get("N");
    if (nq) {
      const t = normalizeTitleText(nq);
      if (t.length >= 2 && !BAD_PRODUCT_TITLE_REGEX.test(t)) return t.substring(0, 200);
    }
  }

  return null;
}

function extractProductName() {
  const retailer = detectRetailer();

  const fromDom = retailer ? extractProductNameFromRetailDom(retailer) : null;
  if (fromDom) return fromDom;

  const fromLd = extractJsonLdProductName();
  if (fromLd) return fromLd.substring(0, 200);

  const fromMeta = extractMetaTitle();
  if (fromMeta) return fromMeta;

  const fromMain = extractHeadingFromMainContent();
  if (fromMain) return fromMain;

  const fromUrl = retailer ? extractProductNameFromUrl(retailer) : null;
  if (fromUrl) return fromUrl;

  const title = document.title.replace(/ [-|–—].*$/, "").trim();
  const cleaned = stripLeadingSiteLabel(title);
  if (isPlausibleProductTitle(cleaned)) return cleaned.substring(0, 200);

  return null;
}

function detectProduct() {
  const retailer = detectRetailer();
  if (!retailer) return null;

  const price = extractPrice();
  const productName = extractProductName();

  if (!price || !productName) return null;

  return {
    product_name: productName,
    current_price: price,
    retailer: retailer,
  };
}

function onProductDetected(productData) {
  console.log(
    `[PriceWar] Product detected | site: ${productData.retailer} | product: ${productData.product_name} | price: $${productData.current_price}`
  );
  // Background.js owns storage — content script only sends the message
  chrome.runtime.sendMessage({ type: "product_detected", data: productData });
}

function runDetection(attempt) {
  const MAX_ATTEMPTS = 4;
  const RETRY_DELAYS = [0, 800, 1500, 3000];

  const retailer = detectRetailer();
  const productData = detectProduct();

  if (productData) {
    onProductDetected(productData);
    return;
  }

  if (retailer && attempt < MAX_ATTEMPTS) {
    const price = extractPrice();
    const name = extractProductName();
    console.log(
      `[PriceWar] Detection attempt ${attempt + 1}/${MAX_ATTEMPTS} | site: ${retailer} | name: ${name || "null"} | price: ${price ?? "null"} — retrying...`
    );
    setTimeout(() => runDetection(attempt + 1), RETRY_DELAYS[attempt + 1] || 1500);
    return;
  }

  if (retailer) {
    console.warn(
      `[PriceWar] Failed to extract product after ${MAX_ATTEMPTS} attempts | site: ${retailer}`
    );
  }
  // No storage writes here — background.js already cleared this tab's scout state
  // on URL navigation (tabs.onUpdated), and absence of data means "no product".
}

runDetection(0);

// ═══════════════════════════════════════════════════════════════════
// SHIELD — HUD Injection (checkout pages only)
// ═══════════════════════════════════════════════════════════════════

function findCheckoutContainer() {
  const selectors = [
    "form",
    '[class*="checkout"]',
    '[class*="cart"]',
    '[class*="order"]',
    '[class*="payment"]',
    '[id*="checkout"]',
    '[id*="cart"]',
    "main",
    "body",
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return document.body;
}

function injectShieldBanners(patterns) {
  document.querySelectorAll(".pricewar-shield-banner").forEach((el) => el.remove());

  const container = findCheckoutContainer();

  patterns.forEach((pattern) => {
    try {
      const banner = document.createElement("div");
      banner.className = "pricewar-shield-banner";
      banner.dataset.severity = pattern.severity;

      if (pattern.removable) {
        banner.innerHTML =
          `<span class="shield-icon">\u{1F6E1}\uFE0F</span>` +
          `<span class="shield-label">${escapeHtml(pattern.pattern_name.replace(/_/g, " "))}</span>` +
          `<span class="shield-detail">${escapeHtml(pattern.evidence)} — Removed. Saved $${pattern.cost.toFixed(2)}</span>` +
          `<button class="shield-dismiss" aria-label="Dismiss">\u00D7</button>`;

        banner.querySelector(".shield-dismiss").addEventListener("click", function () {
          this.parentElement.remove();
        });

        tryUncheckRelated(pattern);
      } else {
        banner.innerHTML =
          `<span class="shield-icon">\u26A0\uFE0F</span>` +
          `<span class="shield-label">${escapeHtml(pattern.pattern_name.replace(/_/g, " "))}</span>` +
          `<span class="shield-detail">${escapeHtml(pattern.evidence)}</span>`;
      }

      container.prepend(banner);
    } catch (err) {
      console.error("[PriceWar Shield] Banner injection failed for:", pattern.pattern_name, err);
    }
  });
}

function injectShieldClean() {
  document.querySelectorAll(".pricewar-shield-clean").forEach((el) => el.remove());

  const container = findCheckoutContainer();
  const badge = document.createElement("div");
  badge.className = "pricewar-shield-clean";
  badge.innerHTML =
    `<span class="shield-icon">\u2705</span>` +
    `<span>Checkout looks clean — no dark patterns detected.</span>`;
  container.prepend(badge);
}

function tryUncheckRelated(pattern) {
  const evidenceLower = (pattern.evidence || "").toLowerCase();
  const checkboxes = document.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach((cb) => {
    const parentText = (cb.parentElement?.textContent || "").toLowerCase().trim();
    if (cb.checked && parentText && evidenceLower.includes(parentText.substring(0, 30))) {
      cb.checked = false;
      cb.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ── Listen for Shield events from background.js ─────────────────────

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "shield_results" && message.data?.patterns) {
    injectShieldBanners(message.data.patterns);
  }

  if (message.type === "shield_clean") {
    injectShieldClean();
  }
});
