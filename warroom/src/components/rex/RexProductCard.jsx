import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Swords, CheckCircle, XCircle, Clock, Loader2, Phone, FileText, Store, Send, ExternalLink } from "lucide-react";
import Badge from "../shared/Badge";

const API_URL = "http://localhost:8000";

const STATUS_CONFIG = {
  ELIGIBLE: { color: "green", label: "Eligible", Icon: CheckCircle },
  NOT_ELIGIBLE: { color: "muted", label: "Not Eligible", Icon: XCircle },
  REX_ACTIVE: { color: "accent", label: "Rex Fighting", Icon: Swords },
  SUCCESS: { color: "green", label: "Won!", Icon: CheckCircle },
  FAILED: { color: "red", label: "Failed", Icon: XCircle },
  CLAIM_PENDING: { color: "warning", label: "Claim Pending", Icon: Clock },
  CLAIM_SUBMITTED: { color: "green", label: "Claim Submitted", Icon: Send },
  CLAIM_FAILED: { color: "red", label: "Claim Failed", Icon: XCircle },
};

function isCostco(retailer) {
  return (retailer || "").toLowerCase().replace(/\s/g, "").includes("costco");
}

// Returns a retailer search URL for the product name so users can verify the current price.
function getSearchUrl(product_name, retailer) {
  const q = encodeURIComponent(product_name || "");
  const r = (retailer || "").toLowerCase();
  if (r.includes("costco"))   return `https://www.costco.com/s?keyword=${q}`;
  if (r.includes("amazon"))   return `https://www.amazon.com/s?k=${q}`;
  if (r.includes("bestbuy") || r.includes("best buy")) return `https://www.bestbuy.com/site/searchpage.jsp?st=${q}`;
  if (r.includes("target"))   return `https://www.target.com/s?searchTerm=${q}`;
  if (r.includes("walmart"))  return `https://www.walmart.com/search?q=${q}`;
  if (r.includes("newegg"))   return `https://www.newegg.com/p/pl?d=${q}`;
  return null;
}

// Retailers where a voice call to their customer-service line can succeed.
// Costco warehouse adjustments are done in-person/chat — not by phone.
const PHONE_ELIGIBLE_RETAILERS = ["amazon", "bestbuy", "best buy", "target", "walmart",
  "newegg", "staples", "lowes", "homedepot", "home depot",
  "nordstrom", "dicks", "dick's", "apple"];

function supportsVoiceCall(retailer) {
  const r = (retailer || "").toLowerCase().replace(/\s/g, "");
  return PHONE_ELIGIBLE_RETAILERS.some(s => r.includes(s.replace(/\s/g, "")));
}

// Statuses that mean the action is fully finished (success or fail).
const TERMINAL_STATUSES = new Set(["SUCCESS", "FAILED", "CLAIM_SUBMITTED", "CLAIM_FAILED", "NOT_ELIGIBLE"]);

export default function RexProductCard({ product, index }) {
  const [fighting, setFighting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const config = STATUS_CONFIG[product.status] || STATUS_CONFIG.NOT_ELIGIBLE;
  const StatusIcon = config.Icon;
  const isEligible = product.status === "ELIGIBLE";
  const isActive = product.status === "REX_ACTIVE";
  const costco = isCostco(product.retailer);
  const isWarehouse = product.source === "warehouse";
  const isOnline = product.source === "online";
  const searchUrl = getSearchUrl(product.product_name, product.retailer);

  // Reset local busy states as soon as the product reaches a terminal status
  // (driven by WebSocket → context → prop update).
  useEffect(() => {
    if (TERMINAL_STATUSES.has(product.status)) {
      setClaiming(false);
      setFighting(false);
    }
  }, [product.status]);

  async function handleFight() {
    setFighting(true);
    try {
      await fetch(`${API_URL}/rex/negotiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.product_id,
          retailer: product.retailer,
          price_paid: product.price_paid,
          current_price: product.current_price,
          price_gap: product.price_paid - product.current_price,
          order_url: product.order_url || "",
        }),
      });
    } catch (err) {
      console.error("Rex negotiate request failed:", err);
    }
  }

  async function handleClaim() {
    setClaiming(true);
    try {
      await fetch(`${API_URL}/rex/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.product_id,
          product_name: product.product_name,
          retailer: product.retailer,
          price_paid: product.price_paid,
          current_price: product.current_price,
          savings: product.savings || (product.price_paid - product.current_price),
          order_date: product.order_date || "",
          order_url: product.order_url || "",
          source: product.source || "",
        }),
      });
    } catch (err) {
      console.error("Rex claim request failed:", err);
    }
  }

  const borderStyle = isActive
    ? "1px solid var(--border-accent)"
    : product.status === "SUCCESS" || product.status === "CLAIM_SUBMITTED"
    ? "1px solid var(--border-accent)"
    : product.status === "FAILED" || product.status === "CLAIM_FAILED"
    ? "1px solid var(--color-danger)"
    : product.status === "CLAIM_PENDING"
    ? "1px solid var(--color-warning)"
    : isEligible
    ? "1px solid var(--border-accent)"
    : "1px solid var(--border-primary)";

  const bgStyle = isActive
    ? "var(--accent-muted)"
    : product.status === "SUCCESS" || product.status === "CLAIM_SUBMITTED"
    ? "var(--accent-muted)"
    : "var(--bg-secondary)";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      className={`rounded-xl p-4 ${isActive ? "animate-pulse-glow" : ""}`}
      style={{ background: bgStyle, border: borderStyle, opacity: product.status === "NOT_ELIGIBLE" ? 0.6 : 1 }}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <StatusIcon className="h-4 w-4" style={{ color: `var(--color-${config.color === "accent" ? "success" : config.color === "muted" ? "warning" : config.color})` }} />
            <span className="text-sm font-semibold">{product.product_name}</span>
            <Badge variant={config.color}>{config.label}</Badge>
          </div>
          {/* Search link — lets user click through to verify the live price */}
          {searchUrl && product.current_price != null && (
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 text-xs"
              style={{ color: "var(--color-success)", textDecoration: "none" }}
              title="Verify current price"
            >
              <ExternalLink className="h-2.5 w-2.5" />
              Verify ${product.current_price.toFixed(2)} on site
            </a>
          )}
          <div className="mt-1 flex items-center gap-2">
            <p className="text-xs capitalize" style={{ color: "var(--text-muted)" }}>{product.retailer}</p>
            {costco && product.source && (
              <span
                className="inline-flex items-center gap-1 text-xs font-mono px-1.5 py-0.5 rounded"
                style={{
                  background: isWarehouse ? "rgba(255,140,66,0.08)" : "rgba(200,75,234,0.08)",
                  color: isWarehouse ? "var(--neon-amber)" : "var(--color-purple)",
                  border: `1px solid ${isWarehouse ? "rgba(255,140,66,0.15)" : "rgba(200,75,234,0.15)"}`,
                  fontSize: "calc(10px + var(--font-bump))",
                }}
              >
                {isWarehouse ? <Store className="h-2.5 w-2.5" /> : <FileText className="h-2.5 w-2.5" />}
                {isWarehouse ? "Warehouse" : "Online"}
              </span>
            )}
          </div>
        </div>

        <div className="text-right">
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Paid: <span className="font-medium" style={{ color: "var(--text-primary)" }}>${product.price_paid.toFixed(2)}</span>
          </div>
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Now: <span className="font-medium" style={{ color: "var(--color-success)" }}>${product.current_price.toFixed(2)}</span>
          </div>
          {product.savings > 0 && (
            <div className="mt-1 text-lg font-bold font-display" style={{ color: "var(--color-success)" }}>
              ${product.savings.toFixed(2)}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {product.days_remaining != null && product.days_remaining > 0 && (
            <div className="flex items-center gap-1 text-xs" style={{ color: "var(--color-warning)" }}>
              <Clock className="h-3 w-3" />
              {product.days_remaining}d left
            </div>
          )}
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>{product.reason}</p>
        </div>

        {/* Costco-specific claim buttons */}
        {costco && isEligible && !claiming && isOnline && (
          <button
            onClick={handleClaim}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
            style={{ background: "var(--accent-primary)" }}
          >
            <FileText className="h-3.5 w-3.5" />
            Claim Online
          </button>
        )}

        {costco && isEligible && !claiming && isWarehouse && (
          <button
            onClick={handleClaim}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
            style={{ background: "rgba(255,140,66,0.1)", color: "var(--neon-amber)", border: "1px solid rgba(255,140,66,0.2)" }}
          >
            <Store className="h-3.5 w-3.5" />
            Claim Adjustment
          </button>
        )}

        {/* Non-Costco fight button */}
        {!costco && isEligible && !fighting && (
          <button
            onClick={handleFight}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
            style={{ background: "var(--accent-primary)" }}
          >
            <Swords className="h-3.5 w-3.5" />
            Let Rex Fight
          </button>
        )}

        {/* Busy spinner — only while action is genuinely in-flight (not if already terminal) */}
        {(fighting || isActive || claiming) && !TERMINAL_STATUSES.has(product.status) && (
          <div className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
               style={{ background: "var(--accent-muted)", color: "var(--accent-primary)" }}>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {claiming ? "Claiming..." : "Fighting..."}
          </div>
        )}

        {/* Claim status messages */}
        {product.status === "CLAIM_PENDING" && (
          <div className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            style={{ background: "rgba(255,140,66,0.08)", color: "var(--neon-amber)", border: "1px solid rgba(255,140,66,0.15)" }}>
            <Loader2 className="h-3 w-3 animate-spin" />
            Claim in Progress
          </div>
        )}

        {product.status === "CLAIM_SUBMITTED" && (
          <div className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            style={{ background: "rgba(255,92,0,0.08)", color: "var(--accent-primary)", border: "1px solid rgba(255,92,0,0.2)" }}>
            <CheckCircle className="h-3 w-3" />
            Claim Submitted — 5-10 business days
          </div>
        )}

        {/* Voice call retry — only for retailers where phone negotiation makes sense */}
        {product.status === "FAILED" && supportsVoiceCall(product.retailer) && (
          <button
            onClick={handleFight}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            style={{ border: "1px solid var(--border-primary)", color: "var(--text-secondary)" }}
          >
            <Phone className="h-3 w-3" />
            Try Voice Call
          </button>
        )}

        {product.status === "CLAIM_FAILED" && (
          <button
            onClick={handleClaim}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            style={{ border: "1px solid var(--color-danger)", color: "var(--color-danger)" }}
          >
            <FileText className="h-3 w-3" />
            Retry Claim
          </button>
        )}
      </div>
    </motion.div>
  );
}
