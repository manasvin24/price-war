import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Swords, Phone, ChevronLeft, Loader2, ScanSearch, Plus, Trash2,
  ChevronRight, Globe, Zap, LayoutGrid, Table2,
  CreditCard, ShoppingCart, CheckCircle2, Mic, MicOff,
  Shield, User, Mail, MapPin, Lock, AlertCircle,
} from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";
import OpsLog from "./OpsLog";
import RexProductCard from "./RexProductCard";
import BattleFeed from "./BattleFeed";
import CallCard from "./CallCard";
import ComparisonTable from "./ComparisonTable";
import RetailerDifficulty from "./RetailerDifficulty";
import LiveBrowserPanel from "./LiveBrowserPanel";

const API_URL = "http://localhost:8000";

const PAGE = {
  initial: { opacity: 0, filter: "blur(3px)" },
  animate: { opacity: 1, filter: "blur(0px)", transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } },
  exit:    { opacity: 0, filter: "blur(3px)", transition: { duration: 0.15 } },
};

// ── Mission Carousel ─────────────────────────────────────────────

const MISSIONS = [
  {
    key: "price_fight",
    icon: Swords,
    title: "Price Fight",
    subtitle: "Got a price drop? Rex negotiates your refund.",
    bullets: [
      "Browser Use scans order history",
      "Checks today's live prices",
      "Opens chat and fights for refund",
    ],
    tag: "Browser Use",
    color: "var(--accent-primary)",
    hex: "#FF5C00",
  },
  {
    key: "intel",
    icon: Phone,
    title: "Intel Gathering",
    subtitle: "Rex calls multiple targets simultaneously and compares answers.",
    bullets: [
      "Fires all calls at once",
      "Live transcripts streaming",
      "Side-by-side comparison table",
    ],
    tag: "Vapi AI Voice",
    color: "var(--neon-purple)",
    hex: "#E8366B",
  },
  {
    key: "checkout",
    icon: ShoppingCart,
    title: "Autonomous Buy",
    subtitle: "Tell Rex what to buy. It finds, negotiates, and fills checkout.",
    bullets: [
      "Natural language intent",
      "Browser Use finds best price",
      "Auto-fills checkout form",
      "Pay-on-proof via Gmail verify",
    ],
    tag: "Browser Use + Payments",
    color: "var(--neon-amber)",
    hex: "#FF8C42",
  },
];

function MissionSelect({ onSelect, paymentProfile }) {
  const [active, setActive] = useState(1); // Intel Gathering default
  const intervalRef = useRef(null);

  function kickInterval() {
    clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      setActive(prev => (prev + 1) % MISSIONS.length);
    }, 2000);
  }

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setActive(prev => (prev + 1) % MISSIONS.length);
    }, 2000);
    return () => clearInterval(intervalRef.current);
  }, []);

  function handleCardClick(idx) {
    if (idx === active) {
      clearInterval(intervalRef.current);
      onSelect(MISSIONS[active].key);
    } else {
      setActive(idx);
      kickInterval();
    }
  }

  function relPos(idx) {
    let d = idx - active;
    if (d > 1) d -= MISSIONS.length;
    if (d < -1) d += MISSIONS.length;
    return d;
  }

  return (
    <motion.div key="select" variants={PAGE} initial="initial" animate="animate" exit="exit">
      {/* Carousel: half panel width (50%), 2× prior height; overflow clips 25% side peek */}
      <div style={{ position: "relative", overflow: "hidden", height: 324 }}>
        {/* Left edge fade — creates depth illusion */}
        <div style={{
          position: "absolute", left: 0, top: 0, bottom: 0, width: "18%",
          background: "linear-gradient(to right, var(--bg-primary) 30%, transparent)",
          zIndex: 10, pointerEvents: "none",
        }} />
        {/* Right edge fade */}
        <div style={{
          position: "absolute", right: 0, top: 0, bottom: 0, width: "18%",
          background: "linear-gradient(to left, var(--bg-primary) 30%, transparent)",
          zIndex: 10, pointerEvents: "none",
        }} />

        {MISSIONS.map((m, idx) => {
          const pos = relPos(idx);
          const isActive = pos === 0;
          const Icon = m.icon;

          return (
            <motion.div
              key={m.key}
              animate={{
                // x=75% of card width → 25% of card peeks; cards are 50% viewport wide
                x: pos === 0 ? "0%" : pos > 0 ? "75%" : "-75%",
                opacity: isActive ? 1 : 0.5,
                scale: isActive ? 1 : 0.94,
                zIndex: isActive ? 2 : 1,
              }}
              transition={{ type: "tween", ease: [0.45, 0, 0.2, 1], duration: 0.5 }}
              onClick={() => handleCardClick(idx)}
              style={{
                position: "absolute",
                top: 0,
                left: "25%",
                right: "25%",
                cursor: isActive ? "default" : "pointer",
              }}
            >
              <div style={{
                position: "relative",
                minHeight: 324,
                display: "flex",
                flexDirection: "column",
                background: isActive
                  ? "linear-gradient(145deg, rgba(255,255,255,0.97), rgba(255,255,255,0.91))"
                  : "rgba(255,255,255,0.72)",
                backdropFilter: "blur(20px)",
                border: isActive ? `1.5px solid ${m.hex}38` : "1px solid rgba(0,0,0,0.05)",
                borderRadius: 16,
                boxShadow: isActive
                  ? `0 6px 28px ${m.hex}16, 0 2px 8px rgba(0,0,0,0.05), inset 0 1px 0 rgba(255,255,255,0.9)`
                  : "0 1px 6px rgba(0,0,0,0.04)",
                padding: "22px 20px",
                overflow: "hidden",
              }}>
                {isActive && (
                  <div style={{
                    position: "absolute", inset: 0,
                    background: `radial-gradient(ellipse 65% 55% at 8% 15%, ${m.hex}07, transparent 65%)`,
                    pointerEvents: "none",
                  }} />
                )}

                <div style={{ position: "relative", zIndex: 1, flex: 1, display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginBottom: 14 }}>
                    <div style={{
                      width: 44, height: 44, flexShrink: 0,
                      background: `${m.hex}10`, border: `1px solid ${m.hex}22`,
                      borderRadius: 12,
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}>
                      <Icon style={{ width: 20, height: 20, color: m.color }} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <span style={{ fontWeight: 800, fontSize: "calc(16px + var(--font-bump))", letterSpacing: "-0.45px", color: "#111", lineHeight: 1.15 }}>
                          {m.title}
                        </span>
                        <span style={{
                          fontSize: "calc(10px + var(--font-bump))", fontWeight: 700, letterSpacing: "0.25px",
                          padding: "3px 9px", borderRadius: 20,
                          background: `${m.hex}10`, color: m.color, border: `1px solid ${m.hex}22`,
                          whiteSpace: "nowrap", lineHeight: 1.5,
                        }}>
                          {m.tag}
                        </span>
                      </div>
                      <p style={{ fontSize: "calc(12px + var(--font-bump))", color: "#777", lineHeight: 1.45, margin: 0 }}>{m.subtitle}</p>
                    </div>
                  </div>

                  <div style={{ height: 1, background: "rgba(0,0,0,0.05)", marginBottom: 14 }} />

                  <ul style={{ listStyle: "none", margin: 0, padding: 0, flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                    {m.bullets.map((b, i) => (
                      <li key={i} style={{ fontSize: "calc(12px + var(--font-bump))", color: "#888", display: "flex", alignItems: "flex-start", gap: 8, lineHeight: 1.4 }}>
                        <span style={{ width: 5, height: 5, borderRadius: "50%", background: m.hex, flexShrink: 0, marginTop: 5 }} />
                        {b}
                      </li>
                    ))}
                    {m.key === "checkout" && paymentProfile === null && (
                      <li style={{ fontSize: "calc(12px + var(--font-bump))", color: m.hex, display: "flex", alignItems: "center", gap: 5 }}>
                        <AlertCircle style={{ width: 14, height: 14 }} />
                        Setup needed
                      </li>
                    )}
                  </ul>

                  {isActive && (
                    <motion.button
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.15 }}
                      onClick={(e) => { e.stopPropagation(); clearInterval(intervalRef.current); onSelect(m.key); }}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      style={{
                        marginTop: 18,
                        width: "100%",
                        background: `linear-gradient(135deg, ${m.hex}, ${m.hex}bb)`,
                        color: "#fff", border: "none", borderRadius: 12,
                        padding: "12px 16px", fontSize: "calc(13px + var(--font-bump))", fontWeight: 700,
                        cursor: "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        boxShadow: `0 4px 16px ${m.hex}30`,
                      }}
                    >
                      Launch Mission
                      <ChevronRight style={{ width: 16, height: 16 }} />
                    </motion.button>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Dot indicators */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 14 }}>
        {MISSIONS.map((m, i) => (
          <button
            key={m.key}
            onClick={() => { setActive(i); kickInterval(); }}
            style={{
              width: i === active ? 20 : 6, height: 6, borderRadius: 3,
              background: i === active ? m.hex : "rgba(0,0,0,0.1)",
              transition: "all 0.3s ease", border: "none", cursor: "pointer", padding: 0,
            }}
          />
        ))}
      </div>
    </motion.div>
  );
}

// ── Price Fight Config ───────────────────────────────────────────

const RETAILERS = [
  { value: "amazon.com",  label: "Amazon"   },
  { value: "bestbuy.com", label: "Best Buy" },
  { value: "target.com",  label: "Target"   },
  { value: "walmart.com", label: "Walmart"  },
  { value: "costco.com",  label: "Costco"   },
  { value: "newegg.com",  label: "Newegg"   },
];

function detectRetailerFromUrl(url) {
  if (!url) return null;
  const lower = url.toLowerCase();
  for (const r of RETAILERS) {
    const domain = r.value.replace(".com", "");
    if (lower.includes(domain)) return r.value;
  }
  return null;
}

function PriceFightConfig({ onBack, onSubmit }) {
  const [retailer, setRetailer] = useState("");
  const [orderUrl, setOrderUrl] = useState("");
  const [loading, setLoading] = useState(false);

  function handleUrlChange(url) {
    setOrderUrl(url);
    const detected = detectRetailerFromUrl(url);
    if (detected) setRetailer(detected);
  }

  async function handleSubmit() {
    if (!orderUrl || !retailer) return;
    setLoading(true);
    onSubmit({ retailer, orderUrl });
  }

  const placeholders = {
    "amazon.com":  "https://www.amazon.com/gp/css/order-history",
    "bestbuy.com": "https://www.bestbuy.com/account/orders",
    "target.com":  "https://www.target.com/orders",
    "walmart.com": "https://www.walmart.com/account/wmpay/order-history",
    "costco.com":  "https://www.costco.com/OrderHistoryCmd",
    "newegg.com":  "https://www.newegg.com/account/orderlist",
    "":            "Paste your order history URL to auto-detect retailer",
  };

  return (
    <motion.div key="price-config" variants={PAGE} initial="initial" animate="animate" exit="exit">
      <div className="max-w-lg mx-auto space-y-4">
        {/* How it works note */}
        <div className="rounded-xl px-4 py-3 flex items-start gap-3"
          style={{ background: "var(--accent-muted)", border: "1px solid var(--border-accent)" }}>
          <Globe className="h-4 w-4 shrink-0 mt-0.5" style={{ color: "var(--accent-primary)" }} />
          <p className="text-xs" style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}>
            A browser window will open. If you're not logged in, sign in once — Rex saves your session
            so future scans are instant. No cookie pasting needed.
          </p>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>Order History URL</label>
          <input
            type="url" value={orderUrl} onChange={e => handleUrlChange(e.target.value)}
            placeholder={placeholders[retailer] || "Paste your order history URL..."}
            className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
            style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }}
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
            Retailer {retailer ? <span style={{ color: "var(--accent-primary)", fontWeight: 700 }}> — {RETAILERS.find(r => r.value === retailer)?.label || retailer} detected</span> : ""}
          </label>
          <select
            value={retailer}
            onChange={e => setRetailer(e.target.value)}
            className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
            style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }}
          >
            <option value="">Select retailer...</option>
            {RETAILERS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        <button
          onClick={handleSubmit}
          disabled={loading || !orderUrl || !retailer}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          style={{ background: "var(--accent-primary)" }}
        >
          {loading
            ? <><Loader2 className="h-4 w-4 animate-spin" />Launching Browser Use...</>
            : <><Globe className="h-4 w-4" />Deploy Rex — Scan Orders<ChevronRight className="h-4 w-4" /></>}
        </button>
      </div>
    </motion.div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────

const ORDER_URL_HINTS = ["order", "purchase", "account/orders", "css/order", "orderlist"];

function getOrderScreenshot(frames) {
  if (!frames || frames.length === 0) return null;
  for (let i = frames.length - 1; i >= 0; i--) {
    const url = (frames[i].url || "").toLowerCase();
    if (ORDER_URL_HINTS.some(h => url.includes(h))) return frames[i];
  }
  return frames[frames.length - 1];
}

// ── Price Fight Active (scanning + ready) ────────────────────────

function PriceFightActive({ scanLogs, products, isScanning, browserFrames }) {
  const eligibleProducts = products.filter(p => p.status !== "NOT_ELIGIBLE");
  const orderFrame = getOrderScreenshot(browserFrames);

  return (
    <motion.div key="pf-active" variants={PAGE} initial="initial" animate="animate" exit="exit">
      <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: "1.25rem", alignItems: "start" }}>

        {/* Left: OpsLog — fixed height with scroll */}
        <div style={{ height: "420px", display: "flex", flexDirection: "column", minWidth: 0 }}>
          <OpsLog logs={scanLogs} isActive={isScanning} />
        </div>

        {/* Right: order screenshot + eligible products only */}
        <div className="space-y-4 min-w-0">
          {/* Single order history screenshot */}
          {orderFrame ? (
            <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-primary)" }}>
              <div className="px-3 py-2 flex items-center gap-2" style={{ background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border-primary)" }}>
                <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-primary)" }} />
                <span className="text-xs font-mono truncate" style={{ color: "var(--text-muted)" }}>
                  {orderFrame.url || "Order History"}
                </span>
              </div>
              <img
                src={orderFrame.screenshot}
                alt="Order history"
                style={{ width: "100%", display: "block", maxHeight: "300px", objectFit: "cover", objectPosition: "top" }}
              />
            </div>
          ) : isScanning ? (
            <div className="rounded-xl flex flex-col items-center justify-center gap-3"
              style={{ border: "1px dashed var(--border-primary)", height: "180px" }}>
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: "var(--text-muted)" }} />
              <span className="text-xs font-mono uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
                Waiting for browser...
              </span>
            </div>
          ) : null}

          {/* Eligible products */}
          {eligibleProducts.length > 0 && (
              <div className="space-y-3">
              <p className="text-xs font-mono uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
                {eligibleProducts.length} eligible product{eligibleProducts.length !== 1 ? "s" : ""}
              </p>
              {eligibleProducts.map((p, i) => (
                <RexProductCard key={p.product_id} product={p} index={i} />
              ))}
            </div>
          )}

          {isScanning && eligibleProducts.length === 0 && products.length > 0 && (
            <p className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>
              {products.length} order{products.length !== 1 ? "s" : ""} found — evaluating eligibility...
            </p>
          )}

          {!isScanning && products.length > 0 && eligibleProducts.length === 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-xl p-6 flex flex-col items-center justify-center gap-3 text-center"
              style={{ border: "1px solid var(--border-primary)", background: "var(--bg-secondary)" }}
            >
              <div className="h-10 w-10 rounded-full flex items-center justify-center"
                style={{ background: "var(--bg-tertiary)", border: "1px solid var(--border-primary)" }}>
                <ScanSearch className="h-5 w-5" style={{ color: "var(--text-muted)" }} />
              </div>
              <div>
                <p className="text-sm font-semibold">No products eligible for refund</p>
                <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                  {products.length} order{products.length !== 1 ? "s" : ""} scanned — none are within the price adjustment window or have a qualifying price drop.
                </p>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Battle Active ────────────────────────────────────────────────

function BattleActiveView({ products, scanLogs, browserFrames, isActive }) {
  const eligibleProducts = products.filter(p => p.status !== "NOT_ELIGIBLE");
  const orderFrame = getOrderScreenshot(browserFrames);

  return (
    <motion.div key="battle" variants={PAGE} initial="initial" animate="animate" exit="exit">
      <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: "1.25rem", alignItems: "start" }}>
        {/* Left: OpsLog fixed height + Difficulty */}
        <div className="space-y-4">
          <div style={{ height: "360px", display: "flex", flexDirection: "column", minWidth: 0 }}>
            <OpsLog logs={scanLogs} isActive={false} />
          </div>
          <RetailerDifficulty />
        </div>

        {/* Right: screenshot + battle feed + products */}
        <div className="space-y-4 min-w-0">
          {orderFrame && (
            <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-primary)" }}>
              <div className="px-3 py-2 flex items-center gap-2" style={{ background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border-primary)" }}>
                <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-primary)" }} />
                <span className="text-xs font-mono truncate" style={{ color: "var(--text-muted)" }}>
                  {orderFrame.url || "Order History"}
                </span>
              </div>
              <img
                src={orderFrame.screenshot}
                alt="Order history"
                style={{ width: "100%", display: "block", maxHeight: "240px", objectFit: "cover", objectPosition: "top" }}
              />
            </div>
          )}
          <BattleFeed />
          {eligibleProducts.map((p, i) => (
            <RexProductCard key={p.product_id} product={p} index={i} />
          ))}
        </div>
      </div>
    </motion.div>
  );
}

// ── Checkout Config ──────────────────────────────────────────────

function CheckoutConfig({ onBack, onSubmit, existingProfile }) {
  const [intent, setIntent] = useState("");
  const [tab, setTab] = useState(existingProfile ? "intent" : "profile");
  const [profile, setProfile] = useState({
    cardholder_name: existingProfile?.cardholder_name || "",
    email: existingProfile?.email || "",
    phone: existingProfile?.phone || "",
    address: existingProfile?.address || "",
    city: existingProfile?.city || "",
    state: existingProfile?.state || "",
    zip_code: existingProfile?.zip_code || "",
    card_number: "4242424242424242",
    card_expiry: existingProfile?.card_expiry || "12/26",
  });
  const [loading, setLoading] = useState(false);
  const [profileSaved, setProfileSaved] = useState(!!existingProfile);

  const pf = (k) => e => setProfile(p => ({ ...p, [k]: e.target.value }));

  async function saveProfile() {
    try {
      await fetch(`${API_URL}/rex/payment-profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      setProfileSaved(true);
      setTab("intent");
    } catch (err) {
      console.error("Failed to save profile:", err);
    }
  }

  async function handleSubmit() {
    if (!intent.trim() || !profileSaved) return;
    setLoading(true);
    onSubmit({ intent });
  }

  const inputStyle = {
    background: "var(--bg-secondary)",
    border: "1px solid var(--border-primary)",
    color: "var(--text-primary)",
    borderRadius: 8,
    padding: "8px 12px",
    fontSize: "calc(13px + var(--font-bump))",
    width: "100%",
    outline: "none",
    fontFamily: "inherit",
  };

  return (
    <motion.div key="checkout-config" variants={PAGE} initial="initial" animate="animate" exit="exit">
      {/* Tab toggle */}
      <div className="flex items-center gap-1 p-1 rounded-xl mb-5 mx-auto" style={{ background: "var(--bg-tertiary)", width: "fit-content" }}>
        {[
          { k: "intent", label: "Mission", icon: <ShoppingCart className="h-3.5 w-3.5" /> },
          { k: "profile", label: "Payment Profile", icon: <CreditCard className="h-3.5 w-3.5" /> },
        ].map(({ k, label, icon }) => (
          <button key={k} onClick={() => setTab(k)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-mono transition-all"
            style={{
              background: tab === k ? "var(--neon-amber)" : "transparent",
              color: tab === k ? "#FFFFFF" : "var(--text-muted)",
              fontWeight: tab === k ? 700 : 400,
            }}
          >
            {icon}{label}
            {k === "profile" && profileSaved && (
              <CheckCircle2 className="h-3 w-3" style={{ color: tab === k ? "#FFFFFF" : "var(--accent-primary)" }} />
            )}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {tab === "intent" ? (
          <motion.div key="intent-tab" variants={PAGE} initial="initial" animate="animate" exit="exit"
            className="max-w-xl mx-auto space-y-4">
            {/* Voice/text input */}
            <div
              className="rounded-xl p-4"
              style={{ background: "rgba(255,140,66,0.04)", border: "1px solid rgba(255,140,66,0.2)" }}
            >
              <label className="block text-xs font-mono tracking-widest uppercase mb-2" style={{ color: "var(--neon-amber)" }}>
                What should Rex buy for you?
              </label>
              <div className="relative">
                <textarea
                  value={intent}
                  onChange={e => setIntent(e.target.value)}
                  placeholder={`"Buy me Sony WH-1000XM5 under $280"\n"Get the cheapest iPhone 15 case"\n"Find me AirPods Pro at Amazon"`}
                  rows={3}
                  className="w-full resize-none"
                  style={{ ...inputStyle, paddingRight: 40 }}
                />
                <VoiceInputButton onTranscript={t => setIntent(prev => prev + t)} />
              </div>
              <p className="mt-2 text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                Natural language — Rex understands budget, brand, retailer preference
              </p>
            </div>

            {!profileSaved && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2"
                style={{ background: "rgba(255,140,66,0.08)", border: "1px solid rgba(255,140,66,0.2)" }}>
                <AlertCircle className="h-4 w-4 flex-shrink-0" style={{ color: "var(--neon-amber)" }} />
                <span className="text-xs font-mono" style={{ color: "var(--neon-amber)" }}>
                  Payment profile required — set it up in the Payment Profile tab
                </span>
              </div>
            )}

            {profileSaved && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2"
                style={{ background: "rgba(255,92,0,0.06)", border: "1px solid rgba(255,92,0,0.2)" }}>
                <CheckCircle2 className="h-4 w-4 flex-shrink-0" style={{ color: "var(--accent-primary)" }} />
                <span className="text-xs font-mono" style={{ color: "var(--accent-primary)" }}>
                  Payment profile loaded — Rex will auto-fill checkout
                </span>
              </div>
            )}

            <button
              onClick={handleSubmit}
              disabled={loading || !intent.trim() || !profileSaved}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold font-mono transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ background: "var(--neon-amber)", color: "#FFFFFF" }}
            >
              {loading
                ? <><Loader2 className="h-4 w-4 animate-spin" />Rex is launching...</>
                : <><ShoppingCart className="h-4 w-4" />Deploy Rex — Autonomous Checkout<ChevronRight className="h-4 w-4" /></>
              }
            </button>
          </motion.div>
        ) : (
          <motion.div key="profile-tab" variants={PAGE} initial="initial" animate="animate" exit="exit"
            className="max-w-2xl mx-auto space-y-4">
            <div
              className="rounded-xl p-4"
              style={{ background: "rgba(255,140,66,0.04)", border: "1px solid rgba(255,140,66,0.2)" }}
            >
              <p className="text-xs font-mono mb-4" style={{ color: "var(--text-muted)" }}>
                Saved once. Rex uses these details to auto-fill checkout forms on any retailer.
                Use test card <span style={{ color: "var(--neon-amber)" }}>4242 4242 4242 4242</span> for demo.
              </p>
              <div className="grid gap-3" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <ProfileField icon={<User className="h-3.5 w-3.5" />} label="Full Name" value={profile.cardholder_name} onChange={pf("cardholder_name")} placeholder="Jane Smith" />
                <ProfileField icon={<Mail className="h-3.5 w-3.5" />} label="Email" value={profile.email} onChange={pf("email")} placeholder="jane@example.com" />
                <ProfileField icon={<MapPin className="h-3.5 w-3.5" />} label="Phone" value={profile.phone} onChange={pf("phone")} placeholder="+1 555 000 0000" />
                <ProfileField icon={<MapPin className="h-3.5 w-3.5" />} label="Street Address" value={profile.address} onChange={pf("address")} placeholder="123 Main St" />
                <ProfileField icon={<MapPin className="h-3.5 w-3.5" />} label="City" value={profile.city} onChange={pf("city")} placeholder="San Francisco" />
                <div className="grid gap-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <ProfileField label="State" value={profile.state} onChange={pf("state")} placeholder="CA" />
                  <ProfileField label="ZIP" value={profile.zip_code} onChange={pf("zip_code")} placeholder="94102" />
                </div>
                <ProfileField icon={<Lock className="h-3.5 w-3.5" />} label="Card Number" value={profile.card_number} onChange={pf("card_number")} placeholder="4242 4242 4242 4242" />
                <ProfileField label="Expiry" value={profile.card_expiry} onChange={pf("card_expiry")} placeholder="12/26" />
              </div>
            </div>
            <button
              onClick={saveProfile}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold font-mono"
              style={{ background: "var(--neon-amber)", color: "#FFFFFF" }}
            >
              <CreditCard className="h-4 w-4" />
              Save Payment Profile
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function ProfileField({ icon, label, value, onChange, placeholder }) {
  return (
    <div>
      <label className="flex items-center gap-1 mb-1 text-xs font-mono" style={{ color: "var(--text-muted)" }}>
        {icon && <span style={{ color: "var(--neon-amber)" }}>{icon}</span>}
        {label}
      </label>
      <input
        type="text" value={value} onChange={onChange} placeholder={placeholder}
        className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none font-mono"
        style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }}
      />
    </div>
  );
}

function VoiceInputButton({ onTranscript }) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  function toggle() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = e => onTranscript(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.start();
    recognitionRef.current = rec;
    setListening(true);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="absolute right-2 top-2 p-1.5 rounded-lg transition-all"
      style={{
        background: listening ? "rgba(255,140,66,0.2)" : "var(--bg-tertiary)",
        border: `1px solid ${listening ? "var(--neon-amber)" : "var(--border-primary)"}`,
        color: listening ? "var(--neon-amber)" : "var(--text-muted)",
      }}
      title={listening ? "Stop listening" : "Speak your request"}
    >
      {listening
        ? <motion.div animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 0.5, repeat: Infinity }}><Mic className="h-3.5 w-3.5" /></motion.div>
        : <MicOff className="h-3.5 w-3.5" />
      }
    </button>
  );
}

// ── Checkout Active ───────────────────────────────────────────────

function CheckoutActiveView({ status, product, checkoutScreenshot, verifyScreenshot, orderId, checkoutLogs, checkoutPrices, browserFrames = [] }) {
  // Steps match the exact order the backend broadcasts them
  const statusSteps = ["SEARCHING", "AWAITING_CONFIRMATION", "FILLING", "CONFIRMED"];
  const STEP_LABELS = { SEARCHING: "SEARCHING", AWAITING_CONFIRMATION: "CONFIRM EMAIL", FILLING: "CHECKOUT", CONFIRMED: "ORDER PLACED" };
  const currentIdx = statusSteps.indexOf(status);
  const logEndRef = React.useRef(null);

  // Auto-scroll log to bottom
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [checkoutLogs?.length]);

  async function handleVerify() {
    try {
      await fetch(`${API_URL}/rex/checkout/${orderId}/verify`, { method: "POST" });
    } catch (err) {
      console.error("Verify failed:", err);
    }
  }

  const isActive = status === "SEARCHING" || status === "AWAITING_CONFIRMATION" || status === "FILLING";
  const RANK_COLORS = ["var(--accent-primary)", "var(--neon-blue)", "var(--neon-purple)", "var(--neon-amber)"];

  return (
    <motion.div key="checkout-active" variants={PAGE} initial="initial" animate="animate" exit="exit">
      {/* Status stepper */}
      <div className="flex items-center gap-0 mb-5">
        {statusSteps.map((s, i) => {
          const isLast  = i === statusSteps.length - 1;
          const done    = currentIdx > i;
          const active  = currentIdx === i;
          const placed  = isLast && status === "CONFIRMED";   // last step complete → green
          const bgColor = placed ? "var(--accent-primary)"
                        : done   ? "var(--accent-primary)"
                        : active ? "var(--neon-amber)"
                        : "var(--bg-tertiary)";
          const borderColor = placed || done ? "var(--accent-primary)"
                            : active ? "var(--neon-amber)"
                            : "var(--border-primary)";
          const labelColor = placed || done ? "var(--accent-primary)"
                           : active ? "var(--neon-amber)"
                           : "var(--text-muted)";
          return (
            <React.Fragment key={s}>
              <div className="flex flex-col items-center gap-1">
                <motion.div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold font-mono"
                  animate={
                    placed ? { boxShadow: ["0 0 0px #16a34a", "0 0 14px #16a34a", "0 0 0px #16a34a"] }
                  : active ? { boxShadow: ["0 0 0px #FF8C42", "0 0 12px #FF8C42", "0 0 0px #FF8C42"] }
                  : {}
                  }
                  transition={{ duration: 1.5, repeat: Infinity }}
                  style={{
                    background: bgColor,
                    border: `1px solid ${borderColor}`,
                    color: placed || done || active ? "#FFFFFF" : "var(--text-muted)",
                  }}
                >
                  {done || placed ? "✓" : i + 1}
                </motion.div>
                <span className="font-mono" style={{ color: labelColor, fontSize: "calc(9px + var(--font-bump))" }}>
                  {STEP_LABELS[s]}
                </span>
              </div>
              {i < statusSteps.length - 1 && (
                <div className="flex-1 h-px mx-1 mb-4"
                  style={{ background: done || placed ? "var(--accent-primary)" : "var(--border-primary)", transition: "background 0.4s" }} />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Live browser feed — shown during FILLING */}
      <AnimatePresence>
        {status === "FILLING" && (
          <motion.div
            key="live-browser"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3 }}
            className="mb-5"
          >
            <div className="text-xs font-mono tracking-widest uppercase mb-2 flex items-center gap-2"
              style={{ color: "var(--accent-primary)" }}>
              <motion.div className="w-2 h-2 rounded-full" style={{ background: "var(--neon-red)" }}
                animate={{ opacity: [1, 0.2, 1] }} transition={{ duration: 0.8, repeat: Infinity }} />
              REX LIVE — NAVIGATING CHECKOUT
            </div>
            <LiveBrowserPanel frames={browserFrames} isActive={true} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: "1.25rem", alignItems: "start" }}>

        {/* Left: ops log terminal */}
        <div className="hud-panel rounded-xl overflow-hidden flex flex-col"
          style={{
            background: "var(--bg-primary)",
            border: isActive ? "1px solid rgba(255,140,66,0.25)" : "1px solid var(--border-primary)",
            boxShadow: isActive ? "0 0 20px rgba(255,140,66,0.08)" : "none",
          }}>
          <span className="c-tl" style={{ "--corner-color": "var(--neon-amber)" }} />
          <span className="c-tr" style={{ "--corner-color": "var(--neon-amber)" }} />
          <span className="c-bl" style={{ "--corner-color": "var(--neon-amber)" }} />
          <span className="c-br" style={{ "--corner-color": "var(--neon-amber)" }} />

          {/* Terminal header */}
          <div className="flex items-center justify-between px-4 py-2.5 flex-shrink-0"
            style={{ borderBottom: "1px solid var(--border-primary)", background: "var(--bg-tertiary)" }}>
            <div className="flex items-center gap-2">
              <div className="flex gap-1">
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#ff5f57" }} />
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#febc2e" }} />
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#28c840" }} />
              </div>
              <span className="text-xs font-mono tracking-widest uppercase ml-2" style={{ color: "var(--text-muted)" }}>
                REX MISSION LOG
              </span>
            </div>
            {isActive && (
              <div className="flex items-center gap-1.5">
                <motion.div className="w-1.5 h-1.5 rounded-full"
                  style={{ background: "var(--neon-amber)" }}
                  animate={{ opacity: [1, 0.2, 1] }}
                  transition={{ duration: 0.8, repeat: Infinity }} />
                <span className="text-xs font-mono" style={{ color: "var(--neon-amber)" }}>RUNNING</span>
              </div>
            )}
          </div>

          {/* Log lines */}
          <div className="flex-1 overflow-y-auto p-4 space-y-1 font-mono text-xs"
            style={{ minHeight: 280, maxHeight: 380, background: "var(--bg-secondary)" }}>
            {(!checkoutLogs || checkoutLogs.length === 0) ? (
              <div className="flex items-center gap-2 py-8 justify-center">
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--neon-amber)", opacity: 0.5 }} />
                <span style={{ color: "var(--text-muted)" }}>Initializing Rex...</span>
              </div>
            ) : (
              checkoutLogs.map((line, i) => {
                const isLatest = i === checkoutLogs.length - 1;
                const isFail = line.status === "FAILED" || line.message?.startsWith("✗");
                const isDone = line.status === "CONFIRMED" || line.message?.startsWith("✓");
                const isEmail = line.status === "AWAITING_CONFIRMATION" || line.message?.startsWith("📧");
                const color = isFail ? "var(--neon-red)" : isDone ? "var(--accent-primary)" : isEmail ? "var(--accent-primary)" : isLatest ? "var(--text-secondary)" : "var(--text-muted)";
                return (
                  <motion.div
                    key={line.id}
                    initial={isLatest ? { opacity: 0, x: -4 } : false}
                    animate={{ opacity: 1, x: 0 }}
                    className="leading-relaxed"
                    style={{ color }}
                  >
                    <span style={{ color: "rgba(255,140,66,0.3)", marginRight: 8, userSelect: "none" }}>$</span>
                    {line.message}
                    {isLatest && isActive && (
                      <motion.span
                        animate={{ opacity: [1, 0] }}
                        transition={{ duration: 0.5, repeat: Infinity }}
                        style={{ color: "var(--neon-amber)", marginLeft: 4 }}
                      >▮</motion.span>
                    )}
                  </motion.div>
                );
              })
            )}
            <div ref={logEndRef} />
          </div>

          {/* Price comparison table — appears when Firecrawl results arrive */}
          {checkoutPrices && checkoutPrices.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              style={{ borderTop: "1px solid var(--border-primary)" }}
            >
              <div className="px-4 pt-3 pb-1">
                <div className="text-xs font-mono tracking-widest uppercase mb-2" style={{ color: "var(--text-muted)" }}>
                  PRICE COMPARISON — {checkoutPrices.length} RETAILERS
                </div>
                <div className="space-y-1.5">
                  {checkoutPrices.map((p, i) => {
                    const color = RANK_COLORS[i] || "var(--text-muted)";
                    const isBest = i === 0;
                    return (
                      <div key={p.retailer} className="flex items-center gap-3 rounded px-3 py-2"
                        style={{
                          background: isBest ? "rgba(255,92,0,0.05)" : "var(--bg-tertiary)",
                          border: `1px solid ${isBest ? "rgba(255,92,0,0.15)" : "var(--border-primary)"}`,
                        }}>
                        <span className="w-4 h-4 rounded flex items-center justify-center text-xs font-bold flex-shrink-0"
                          style={{ background: `${color}18`, color, border: `1px solid ${color}33`, fontSize: "calc(9px + var(--font-bump))" }}>
                          {i + 1}
                        </span>
                        <span className="flex-1 text-xs font-mono capitalize truncate" style={{ color: "var(--text-secondary)" }}>
                          {p.retailer.replace(".com", "")}
                        </span>
                        <span className="text-xs font-mono font-bold" style={{ color }}>${p.price.toFixed(2)}</span>
                        {isBest && (
                          <span className="text-xs font-mono px-1.5 rounded" style={{ background: "rgba(255,92,0,0.1)", color: "var(--accent-primary)", border: "1px solid rgba(255,92,0,0.2)", fontSize: "calc(8px + var(--font-bump))" }}>
                            BEST
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </div>

        {/* Right: product card + screenshots + actions */}
        <div className="space-y-4">
          {/* Product card */}
          {product && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              className="hud-panel rounded-xl p-4"
              style={{ background: "var(--bg-secondary)", border: "1px solid rgba(255,140,66,0.2)" }}>
              <span className="c-tl" style={{ "--corner-color": "var(--neon-amber)" }} />
              <span className="c-tr" style={{ "--corner-color": "var(--neon-amber)" }} />
              <div className="text-xs font-mono uppercase tracking-widest mb-2" style={{ color: "var(--text-muted)" }}>
                PRODUCT FOUND
              </div>
              <div className="text-sm font-bold leading-tight mb-3" style={{ color: "var(--text-primary)" }}>
                {product.name}
              </div>
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs font-mono capitalize" style={{ color: "var(--text-muted)" }}>{product.retailer}</span>
                <span className="text-2xl font-bold font-mono tabular-nums" style={{ color: "var(--neon-amber)" }}>
                  {product.price != null ? `$${product.price.toFixed(2)}` : "—"}
                </span>
              </div>
              {product.savings > 0 && (
                <div className="flex items-center gap-2 rounded px-2 py-1.5"
                  style={{ background: "rgba(255,92,0,0.08)", border: "1px solid rgba(255,92,0,0.2)" }}>
                  <span className="text-xs font-mono" style={{ color: "var(--accent-primary)" }}>
                    UNDER BUDGET BY ${product.savings.toFixed(2)}
                  </span>
                </div>
              )}
            </motion.div>
          )}

          {/* Confirmation screenshot */}
          {checkoutScreenshot && (
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
              className="rounded-xl overflow-hidden"
              style={{ border: "1px solid rgba(255,140,66,0.3)", boxShadow: "none" }}>
              <div className="px-3 py-2 text-xs font-mono flex items-center justify-between"
                style={{ background: "rgba(255,140,66,0.08)", borderBottom: "1px solid rgba(255,140,66,0.15)" }}>
                <span style={{ color: "var(--neon-amber)" }}>CHECKOUT FORM FILLED</span>
                <span className="status-dot warning" />
              </div>
              <img src={checkoutScreenshot} alt="Filled checkout" className="w-full" style={{ display: "block" }} />
            </motion.div>
          )}

          {/* Verify screenshot */}
          {verifyScreenshot && (
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
              className="rounded-xl overflow-hidden"
              style={{ border: "1px solid rgba(255,92,0,0.3)", boxShadow: "none" }}>
              <div className="px-3 py-2 text-xs font-mono flex items-center gap-2"
                style={{ background: "rgba(255,92,0,0.06)", borderBottom: "1px solid rgba(255,92,0,0.15)" }}>
                <CheckCircle2 className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
                <span style={{ color: "var(--accent-primary)" }}>ORDER VERIFIED IN GMAIL</span>
              </div>
              <img src={verifyScreenshot} alt="Gmail confirmation" className="w-full" style={{ display: "block" }} />
            </motion.div>
          )}

          {/* Awaiting email confirmation */}
          {status === "AWAITING_CONFIRMATION" && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-xl p-5 text-center"
              style={{ background: "rgba(200,75,234,0.05)", border: "1px solid rgba(200,75,234,0.3)", boxShadow: "0 0 24px rgba(200,75,234,0.06)" }}
            >
              <motion.div
                animate={{ scale: [1, 1.1, 1], opacity: [0.7, 1, 0.7] }}
                transition={{ duration: 2, repeat: Infinity }}
                className="text-4xl mb-3"
              >
                📧
              </motion.div>
              <div className="text-sm font-bold font-mono mb-2" style={{ color: "var(--accent-primary)" }}>
                CHECK YOUR INBOX
              </div>
              <p className="text-xs font-mono leading-relaxed mb-3" style={{ color: "var(--text-secondary)" }}>
                Rex found the best price and sent you a confirmation email.
                Click the <span style={{ color: "var(--accent-primary)" }}>CONFIRM — Place This Order</span> button in the email to authorise the purchase.
              </p>
              <div className="rounded-lg px-3 py-2"
                style={{ background: "rgba(255,140,66,0.06)", border: "1px solid rgba(255,140,66,0.2)" }}>
                <p className="text-xs font-mono" style={{ color: "var(--neon-amber)" }}>
                  ⏱ Link expires in 30 minutes. Rex will wait.
                </p>
              </div>
            </motion.div>
          )}

          {/* Failed state */}
          {status === "FAILED" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="rounded-xl p-4 text-center"
              style={{ background: "rgba(232,54,107,0.06)", border: "1px solid rgba(232,54,107,0.3)" }}>
              <div className="text-sm font-bold font-mono mb-1" style={{ color: "var(--neon-red)" }}>MISSION FAILED</div>
              <p className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>Check logs for details</p>
            </motion.div>
          )}

          {/* Verify button */}
          {status === "CONFIRMED" && !verifyScreenshot && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              {/* What CONFIRMED means */}
              <div className="rounded-lg px-3 py-2.5"
                style={{ background: "rgba(255,140,66,0.06)", border: "1px solid rgba(255,140,66,0.2)" }}>
                <p className="text-xs font-mono leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  <span style={{ color: "var(--neon-amber)" }}>⚠ Rex has filled the checkout form but has NOT placed the order.</span>
                  {" "}Review the screenshot above, then manually submit on the retailer's site if you're happy with the price.
                </p>
              </div>
              <button onClick={handleVerify} className="game-btn w-full py-3 text-sm flex items-center justify-center gap-2">
                <CheckCircle2 className="h-4 w-4" />
                Check Gmail for Recent Orders
              </button>
              <p className="text-xs font-mono text-center" style={{ color: "var(--text-muted)" }}>
                Opens Gmail and screenshots any recent order confirmation emails
              </p>
            </motion.div>
          )}

          {status === "VERIFIED" && (
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
              className="rounded-xl p-4 text-center"
              style={{ background: "rgba(255,92,0,0.06)", border: "1px solid rgba(255,92,0,0.3)" }}>
              <CheckCircle2 className="h-8 w-8 mx-auto mb-2" style={{ color: "var(--accent-primary)" }} />
              <div className="text-base font-bold font-mono" style={{ color: "var(--accent-primary)" }}>
                GMAIL CHECKED
              </div>
              <p className="text-xs font-mono mt-1" style={{ color: "var(--text-muted)" }}>
                Screenshot above shows what Rex found in your inbox
              </p>
            </motion.div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Intel Config (Google Maps pipeline) ──────────────────────────

function IntelConfig({ onBack, onSubmit }) {
  const [query, setQuery] = useState("");
  const [mapsLinks, setMapsLinks] = useState([""]);
  const [userName, setUserName] = useState("");
  const [userPhone, setUserPhone] = useState("");
  const [loading, setLoading] = useState(false);

  const validLinks = mapsLinks.filter(l => l.trim());

  async function handleSubmit() {
    if (!query.trim() || validLinks.length === 0) return;
    setLoading(true);
    onSubmit({ query, mapsLinks: validLinks, userName, userPhone });
  }

  return (
    <motion.div key="intel-config" variants={PAGE} initial="initial" animate="animate" exit="exit">
      <div className="space-y-5" style={{ "--local-accent": "#C84BEA" }}>
        <div>
          <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>What are you looking for?</label>
          <input
            type="text" value={query} onChange={e => setQuery(e.target.value)}
            placeholder="e.g. 2BR/2BA apartment near downtown, best gym with pool, catering for 50 people..."
            className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
            style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }}
          />
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            Rex will scrape each Google Maps listing, extract info from their website, generate tailored questions, and call each business.
          </p>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>Google Maps Links</label>
          <div className="space-y-2">
            {mapsLinks.map((link, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-xs font-display w-5 shrink-0 text-right" style={{ color: "var(--text-muted)" }}>{i + 1}.</span>
                <div className="flex-1 flex items-center rounded-lg overflow-hidden" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}>
                  <span className="px-2 flex items-center" style={{ color: "var(--text-muted)" }}>
                    <MapPin className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="url" value={link}
                    onChange={e => setMapsLinks(ls => ls.map((old, j) => j === i ? e.target.value : old))}
                    placeholder="https://maps.google.com/..."
                    className="flex-1 px-2 py-2 text-sm focus:outline-none bg-transparent"
                    style={{ color: "var(--text-primary)" }}
                  />
                </div>
                {mapsLinks.length > 1 && (
                  <button onClick={() => setMapsLinks(ls => ls.filter((_, j) => j !== i))} style={{ color: "var(--color-danger)" }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            <button onClick={() => setMapsLinks(ls => [...ls, ""])} className="flex items-center gap-1.5 text-xs font-display" style={{ color: "#C84BEA" }}>
              <Plus className="h-3.5 w-3.5" />Add another location
            </button>
          </div>
        </div>

        <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div>
            <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>Your name (optional)</label>
            <input type="text" value={userName} onChange={e => setUserName(e.target.value)} placeholder="Your name"
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>Your phone (optional)</label>
            <input type="tel" value={userPhone} onChange={e => setUserPhone(e.target.value)} placeholder="+1 555 000 0000"
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)", color: "var(--text-primary)" }} />
          </div>
        </div>

        <button
          onClick={handleSubmit}
          disabled={loading || !query.trim() || validLinks.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          style={{ background: "#C84BEA" }}
        >
          {loading
            ? <><Loader2 className="h-4 w-4 animate-spin" />Launching {validLinks.length} browser session{validLinks.length !== 1 ? "s" : ""}...</>
            : <><Globe className="h-4 w-4" />Scrape &amp; Call {validLinks.length} location{validLinks.length !== 1 ? "s" : ""}<ChevronRight className="h-4 w-4" /></>}
        </button>
      </div>
    </motion.div>
  );
}

// ── Intel Active (phased: scrape → questions → call → compare) ──

const PHASE_LABELS = {
  pending:  { label: "Queued",   color: "var(--text-muted)" },
  maps:     { label: "Maps",     color: "var(--neon-blue)" },
  website:  { label: "Website",  color: "var(--neon-purple)" },
  questions:{ label: "Questions", color: "var(--neon-amber)" },
  calling:  { label: "Calling",  color: "#C84BEA" },
  done:     { label: "Done",     color: "var(--color-success)" },
  error:    { label: "Error",    color: "var(--color-danger)" },
};

function IntelTargetCard({ idx, scrapeInfo, questionsInfo, callData }) {
  const name = questionsInfo?.business_name || scrapeInfo?.business_name || `Business #${idx + 1}`;
  const rating = scrapeInfo?.rating || "";

  let currentPhase = "pending";
  if (callData?.status && callData.status !== "QUEUED" && callData.status !== "CALLING") {
    currentPhase = "done";
  } else if (callData?.status === "CALLING") {
    currentPhase = "calling";
  } else if (questionsInfo) {
    currentPhase = "calling";
  } else if (scrapeInfo?.phase === "website" && scrapeInfo?.status === "done") {
    currentPhase = "questions";
  } else if (scrapeInfo?.phase === "website") {
    currentPhase = "website";
  } else if (scrapeInfo?.phase === "maps" && scrapeInfo?.status === "done") {
    currentPhase = "website";
  } else if (scrapeInfo?.phase === "maps") {
    currentPhase = "maps";
  } else if (scrapeInfo?.phase === "error") {
    currentPhase = "error";
  }

  const phases = ["maps", "website", "questions", "calling", "done"];
  const phaseIdx = phases.indexOf(currentPhase);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, delay: idx * 0.06 }}
      className="rounded-xl p-4"
      style={{ background: "var(--glass-bg)", border: "1px solid var(--border-primary)" }}
    >
      <div className="flex items-center justify-between mb-3">
        <div>
          <h4 className="text-sm font-semibold font-display" style={{ color: "var(--text-primary)" }}>{name}</h4>
          {rating && <span className="text-xs" style={{ color: "var(--neon-amber)" }}>★ {rating}</span>}
        </div>
        <span
          className="text-xs font-display px-2 py-0.5 rounded-full"
          style={{ background: `${PHASE_LABELS[currentPhase]?.color}18`, color: PHASE_LABELS[currentPhase]?.color, border: `1px solid ${PHASE_LABELS[currentPhase]?.color}30` }}
        >
          {PHASE_LABELS[currentPhase]?.label}
        </span>
      </div>

      {/* Phase progress dots */}
      <div className="flex items-center gap-1 mb-3">
        {phases.map((p, i) => (
          <div key={p} className="flex items-center gap-1">
            <div
              className="h-2 w-2 rounded-full transition-colors"
              style={{
                background: i <= phaseIdx ? (PHASE_LABELS[p]?.color || "var(--text-muted)") : "var(--bg-tertiary)",
                boxShadow: i === phaseIdx ? `0 0 6px ${PHASE_LABELS[p]?.color}60` : "none",
              }}
            />
            {i < phases.length - 1 && (
              <div className="w-4 h-px" style={{ background: i < phaseIdx ? "var(--accent-primary)" : "var(--bg-tertiary)" }} />
            )}
          </div>
        ))}
      </div>

      {/* Status message */}
      <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
        {scrapeInfo?.message || "Waiting to start..."}
      </p>

      {/* Questions preview */}
      {questionsInfo?.questions && (
        <div className="mt-2 space-y-1">
          {Object.entries(questionsInfo.questions).slice(0, 3).map(([cat, q]) => (
            <div key={cat} className="flex items-start gap-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              <CheckCircle2 className="h-3 w-3 mt-0.5 shrink-0" style={{ color: "var(--color-success)" }} />
              <span className="truncate">{q}</span>
            </div>
          ))}
          {Object.keys(questionsInfo.questions).length > 3 && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>+{Object.keys(questionsInfo.questions).length - 3} more</span>
          )}
        </div>
      )}

      {/* Call transcript chunks */}
      {callData?.transcriptChunks?.length > 0 && (
        <div className="mt-2 text-xs rounded-lg p-2 max-h-20 overflow-y-auto" style={{ background: "var(--bg-tertiary)", color: "var(--text-secondary)" }}>
          {callData.transcriptChunks.slice(-3).map((c, i) => <p key={i} className="truncate">{c}</p>)}
        </div>
      )}
    </motion.div>
  );
}

function IntelActiveView({ targets, callMap, batchComplete, batchQuestions, intelScrapeMap, intelQuestionsMap }) {
  const [view, setView] = useState("live");

  const scrapeEntries = Object.keys(intelScrapeMap || {});
  const total = Math.max(scrapeEntries.length, targets.length, 1);
  const callsDone = Object.values(callMap).filter(c => c.status && c.status !== "CALLING" && c.status !== "QUEUED").length;

  useEffect(() => {
    if (batchComplete) setView("table");
  }, [batchComplete]);

  return (
    <motion.div key="intel-active" variants={PAGE} initial="initial" animate="animate" exit="exit">
      {/* Progress + toggle */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex-1 mr-6">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-display" style={{ color: "var(--text-muted)" }}>
              {callsDone} / {total} complete
            </span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--bg-tertiary)" }}>
            <motion.div
              className="h-full rounded-full"
              style={{ background: "#C84BEA" }}
              animate={{ width: total ? `${(callsDone / total) * 100}%` : "0%" }}
              transition={{ type: "spring", stiffness: 60 }}
            />
          </div>
        </div>
        {batchComplete && (
          <div className="flex items-center gap-1 rounded-lg p-1" style={{ background: "var(--bg-tertiary)" }}>
            {[{ k: "live", Icon: LayoutGrid, label: "Live" }, { k: "table", Icon: Table2, label: "Compare" }].map(({ k, Icon, label }) => (
              <button key={k} onClick={() => setView(k)}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-display transition-colors"
                style={{ background: view === k ? "#C84BEA" : "transparent", color: view === k ? "#FFFFFF" : "var(--text-muted)" }}>
                <Icon className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence mode="wait">
        {view === "live" ? (
          <motion.div key="live-grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
              {scrapeEntries.length > 0
                ? scrapeEntries.map(idxStr => {
                    const i = parseInt(idxStr);
                    const scrapeInfo = intelScrapeMap[i];
                    const questionsInfo = intelQuestionsMap?.[i];
                    const bName = questionsInfo?.business_name || scrapeInfo?.business_name || "";
                    const cd = bName ? callMap[bName] : undefined;
                    return <IntelTargetCard key={i} idx={i} scrapeInfo={scrapeInfo} questionsInfo={questionsInfo} callData={cd} />;
                  })
                : targets.map((t, i) => (
                    <CallCard key={t.name} targetName={t.name} callData={callMap[t.name]} index={i} />
                  ))
              }
            </div>
          </motion.div>
        ) : (
          <motion.div key="compare" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <ComparisonTable
              questions={batchComplete.category_questions || batchComplete.questions}
              results={batchComplete.results}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── Main UnifiedRexPanel ─────────────────────────────────────────

const STAGE_TITLES = {
  mission_select:       { title: null, sub: null },
  price_fight_config:   { title: "Price Fight", sub: "Browser Use will navigate your order history" },
  price_fight_scanning: { title: "Scanning Orders", sub: "Browser Use is live" },
  price_fight_ready:    { title: "Orders Scanned", sub: "Select an eligible product to fight for" },
  battle_active:        { title: "Rex Is Fighting", sub: "Live negotiation in progress" },
  battle_done:          { title: "Battle Complete", sub: "Check your results below" },
  intel_config:         { title: "Intel Gathering", sub: "Paste Google Maps links — Rex scrapes, researches, and calls" },
  intel_scraping:       { title: "Scraping & Researching", sub: "Browser Use is extracting business info from Maps and websites" },
  intel_active:         { title: "Calls In Progress", sub: "Vapi is calling each business with tailored questions" },
  intel_done:           { title: "Intel Complete", sub: "All businesses compared — review the results" },
  checkout_config:      { title: "Autonomous Buy", sub: "Rex finds, negotiates, and fills checkout" },
  checkout_active:      { title: "Rex Is Shopping", sub: "Live browser automation in progress" },
  checkout_done:        { title: "Checkout Complete", sub: "Verify purchase in Gmail" },
};

export default function UnifiedRexPanel() {
  const { state, dispatch } = usePriceWar();
  const {
    rexProducts, rexStatus, battleFeed, scanProgressLog, browserFrames,
    batchStatus, batchCallMap, batchTargets, batchComplete, batchQuestions,
    checkoutStatus, checkoutProduct, checkoutScreenshot, verifyScreenshot,
    activeCheckoutId, paymentProfile, activityFeed, checkoutLogs, checkoutPrices,
  } = state;

  const [stage, setStage] = useState("mission_select");
  const [loadedProfile, setLoadedProfile] = useState(null);

  // Load payment profile on mount
  useEffect(() => {
    fetch(`${API_URL}/rex/payment-profile`)
      .then(r => r.json())
      .then(d => { if (d.exists) setLoadedProfile(d); })
      .catch(() => {});
  }, []);

  // Drive stage transitions
  useEffect(() => {
    if (stage === "price_fight_scanning" && rexProducts.length > 0) setStage("price_fight_ready");
  }, [rexProducts.length, stage]);

  useEffect(() => {
    if ((stage === "price_fight_ready" || stage === "price_fight_scanning") && rexStatus === "active") setStage("battle_active");
  }, [rexStatus, stage]);

  useEffect(() => {
    if (stage === "battle_active" && rexStatus === "done") setStage("battle_done");
  }, [rexStatus, stage]);

  useEffect(() => {
    if (stage === "intel_scraping" && Object.keys(state.intelQuestionsMap || {}).length > 0) setStage("intel_active");
  }, [stage, state.intelQuestionsMap]);

  useEffect(() => {
    if ((stage === "intel_active" || stage === "intel_scraping") && batchStatus === "done") setStage("intel_done");
  }, [batchStatus, stage]);

  useEffect(() => {
    if (stage === "checkout_active" && (checkoutStatus === "CONFIRMED" || checkoutStatus === "VERIFIED" || checkoutStatus === "FAILED") && checkoutStatus !== "AWAITING_CONFIRMATION") {
      setStage("checkout_done");
    }
  }, [checkoutStatus, stage]);

  const isActiveMission = stage.includes("scanning") || stage.includes("active") || stage === "intel_scraping";

  async function startPriceFight({ retailer, orderUrl }) {
    dispatch({ type: "REX_SCAN_LOG_RESET" });
    setStage("price_fight_scanning");
    try {
      await fetch(`${API_URL}/rex/history`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retailer, order_urls: [orderUrl] }),
      });
    } catch (err) {
      console.error("Scan failed:", err);
    }
  }

  async function startIntel({ query, mapsLinks, userName, userPhone }) {
    setStage("intel_scraping");
    try {
      await fetch(`${API_URL}/rex/intel-gather`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, maps_links: mapsLinks, user_name: userName || "our customer", user_phone: userPhone }),
      });
    } catch (err) {
      console.error("Intel start failed:", err);
    }
  }

  async function startCheckout({ intent }) {
    try {
      const res = await fetch(`${API_URL}/rex/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.detail || "Failed to start checkout. Make sure a payment profile is saved.");
        return;
      }
      dispatch({ type: "SET_ACTIVE_CHECKOUT", payload: { order_id: data.order_id, intent } });
      setStage("checkout_active");
    } catch (err) {
      console.error("Checkout start failed:", err);
      alert("Network error — is the backend running?");
    }
  }

  function goBack() {
    setStage("mission_select");
  }

  const { title, sub } = STAGE_TITLES[stage] || STAGE_TITLES.mission_select;

  return (
    <div
      className={`glass-panel rounded-2xl overflow-hidden transition-shadow duration-500 ${isActiveMission ? "battle-active-border" : ""}`}
      style={{
        border: isActiveMission ? undefined : "1px solid var(--border-primary)",
      }}
    >
      {/* Header — hidden on mission_select */}
      {stage !== "mission_select" && (
        <div
          className="holo-header flex items-center justify-between px-6 py-4"
          style={{
            borderBottom: "1px solid var(--border-primary)",
            background: "var(--glass-bg)",
            backdropFilter: "blur(var(--glass-blur))",
          }}
        >
          <div className="flex items-center gap-3">
            <button
              onClick={goBack}
              className="flex items-center gap-1 text-xs rounded-lg px-2 py-1.5 transition-opacity hover:opacity-70"
              style={{ color: "var(--text-muted)", border: "1px solid var(--border-primary)" }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Swords className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
                <span className="text-xs font-display uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Rex</span>
                {isActiveMission && (
                  <div className="flex items-center gap-1.5 ml-1">
                    <span className="h-1.5 w-1.5 rounded-full animate-pulse" style={{ background: "var(--color-success)" }} />
                    <span className="text-xs font-display" style={{ color: "var(--color-success)" }}>LIVE</span>
                  </div>
                )}
              </div>
              <h2 className="font-bold text-lg leading-tight">{title}</h2>
              {sub && <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>{sub}</p>}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {(stage.startsWith("price") || stage.startsWith("battle")) && (
              <span className="text-xs font-mono px-2.5 py-1 rounded" style={{ background: "rgba(255,92,0,0.08)", color: "var(--accent-primary)", border: "1px solid rgba(255,92,0,0.2)" }}>
                PRICE FIGHT
              </span>
            )}
            {stage.startsWith("checkout") && (
              <span className="text-xs font-mono px-2.5 py-1 rounded" style={{ background: "rgba(255,140,66,0.08)", color: "var(--neon-amber)", border: "1px solid rgba(255,140,66,0.2)" }}>
                AUTONOMOUS BUY
              </span>
            )}
            {stage.startsWith("intel") && (
              <span className="text-xs font-mono px-2.5 py-1 rounded" style={{ background: "rgba(232,54,107,0.08)", color: "var(--neon-purple)", border: "1px solid rgba(232,54,107,0.2)" }}>
                INTEL GATHERING
              </span>
            )}
          </div>
        </div>
      )}

      {/* Body */}
      <div className={stage === "mission_select" ? "p-6 pt-5" : "p-6"} style={{ minHeight: stage === "mission_select" ? 0 : 260 }}>
        <AnimatePresence mode="sync">
          {stage === "mission_select" && (
            <MissionSelect key="select" paymentProfile={loadedProfile}
              onSelect={m => setStage(
                m === "price_fight" ? "price_fight_config"
                : m === "checkout"  ? "checkout_config"
                : "intel_config"
              )} />
          )}

          {stage === "price_fight_config" && (
            <PriceFightConfig key="pf-config" onBack={goBack} onSubmit={startPriceFight} />
          )}

          {(stage === "price_fight_scanning" || stage === "price_fight_ready") && (
            <PriceFightActive key="pf-active" scanLogs={scanProgressLog} products={rexProducts} isScanning={stage === "price_fight_scanning"} browserFrames={browserFrames} />
          )}

          {(stage === "battle_active" || stage === "battle_done") && (
            <BattleActiveView key="battle" products={rexProducts} scanLogs={scanProgressLog} browserFrames={browserFrames} isActive={stage === "battle_active"} />
          )}

          {stage === "checkout_config" && (
            <CheckoutConfig key="checkout-config" onBack={goBack} onSubmit={startCheckout} existingProfile={loadedProfile} />
          )}

          {(stage === "checkout_active" || stage === "checkout_done") && (
            <CheckoutActiveView
              key="checkout-active"
              status={checkoutStatus}
              product={checkoutProduct}
              checkoutScreenshot={checkoutScreenshot}
              verifyScreenshot={verifyScreenshot}
              orderId={activeCheckoutId}
              checkoutLogs={checkoutLogs}
              checkoutPrices={checkoutPrices}
              browserFrames={browserFrames}
            />
          )}

          {stage === "intel_config" && (
            <IntelConfig key="intel-config" onBack={goBack} onSubmit={startIntel} />
          )}

          {(stage === "intel_scraping" || stage === "intel_active" || stage === "intel_done") && (
            <IntelActiveView
              key="intel-active"
              targets={batchTargets}
              callMap={batchCallMap}
              batchComplete={batchComplete}
              batchQuestions={batchQuestions}
              intelScrapeMap={state.intelScrapeMap}
              intelQuestionsMap={state.intelQuestionsMap}
            />
          )}

        </AnimatePresence>
      </div>

      {/* "Start new mission" footer when done */}
      {(stage === "battle_done" || stage === "intel_done" || stage === "checkout_done") && (
        <div className="px-6 pb-5">
          <button
            onClick={goBack}
            className="text-xs font-display transition-opacity hover:opacity-70"
            style={{ color: "var(--text-muted)" }}
          >
            ← Start a new mission
          </button>
        </div>
      )}
    </div>
  );
}
