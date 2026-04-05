import React, { useState } from "react";
import { motion } from "framer-motion";
import { ScanSearch, Loader2 } from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";
import RexProductCard from "./RexProductCard";

const API_URL = "http://localhost:8000";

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

export default function HistoryScanner() {
  const { state } = usePriceWar();
  const products = state.rexProducts;

  const [retailer, setRetailer] = useState("");
  const [orderUrl, setOrderUrl] = useState("");
  const [cookie, setCookie] = useState("");
  const [scanning, setScanning] = useState(false);

  function handleUrlChange(url) {
    setOrderUrl(url);
    const detected = detectRetailerFromUrl(url);
    if (detected) setRetailer(detected);
  }

  async function handleScan() {
    if (!orderUrl || !retailer) return;
    setScanning(true);
    try {
      await fetch(`${API_URL}/rex/history`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          retailer,
          order_urls: [orderUrl],
          session_cookie: cookie,
        }),
      });
    } catch (err) {
      console.error("Scan request failed:", err);
    }
    setScanning(false);
  }

  return (
    <div>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-xl p-5 mb-4"
        style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}
      >
        <div className="mb-4 flex items-center gap-2">
          <ScanSearch className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
          <h3 className="text-sm font-semibold font-display">Scan Order History</h3>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-display" style={{ color: "var(--text-muted)" }}>Order History URL</label>
            <input
              type="url"
              value={orderUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder={retailer ? undefined : "Paste your order history URL to auto-detect retailer"}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                background: "var(--bg-tertiary)",
                border: "1px solid var(--border-primary)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-display" style={{ color: "var(--text-muted)" }}>
              Retailer {retailer ? <span style={{ color: "var(--accent-primary)", fontWeight: 700 }}> — {RETAILERS.find(r => r.value === retailer)?.label || retailer} detected</span> : ""}
            </label>
            <select
              value={retailer}
              onChange={(e) => setRetailer(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                background: "var(--bg-tertiary)",
                border: "1px solid var(--border-primary)",
                color: "var(--text-primary)",
              }}
            >
              <option value="">Select retailer...</option>
              {RETAILERS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-display" style={{ color: "var(--text-muted)" }}>Session Cookie</label>
            <input
              type="password"
              value={cookie}
              onChange={(e) => setCookie(e.target.value)}
              placeholder="Paste your session token"
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                background: "var(--bg-tertiary)",
                border: "1px solid var(--border-primary)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <button
            onClick={handleScan}
            disabled={scanning || !orderUrl || !retailer}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ background: "var(--accent-primary)" }}
          >
            {scanning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Scanning...
              </>
            ) : (
              <>
                <ScanSearch className="h-4 w-4" />
                Scan Orders
              </>
            )}
          </button>
        </div>
      </motion.div>

      {products.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold font-display" style={{ color: "var(--text-muted)" }}>
            Scanned Products ({products.length})
          </h3>
          {products.map((p, i) => (
            <RexProductCard key={p.product_id} product={p} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}
