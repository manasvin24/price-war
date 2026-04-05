import React, { useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Shield, ShieldCheck, ShieldAlert, ShieldOff,
  DollarSign, AlertTriangle, XCircle, Zap, Eye
} from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";
import Badge from "../shared/Badge";

const SEVERITY_CONFIG = {
  critical: { color: "#E8366B",    icon: XCircle,      label: "CRITICAL", glow: "--glow-red"    },
  high:     { color: "#E8366B",    icon: AlertTriangle, label: "HIGH",     glow: "--glow-red"    },
  medium:   { color: "#FF8C42",  icon: AlertTriangle, label: "MEDIUM",   glow: "--glow-amber"  },
  low:      { color: "var(--accent-primary)", icon: Shield,     label: "LOW",      glow: "--glow-green"  },
};

export default function ShieldPanel() {
  const { state } = usePriceWar();
  const data = state.shieldResults;
  const isClean = data?.type === "shield_clean";

  if (!data) return <IdleState />;

  if (isClean) {
    const meta = data.site_metadata;
    const showScam = meta && meta.is_scam === true && !meta.intel_failed;
    return (
      <div className="space-y-3">
        {meta && !meta.intel_failed && <SiteIntelBanner meta={meta} />}
        <div
          className="hud-panel rounded-xl p-5"
          style={{
            background: "var(--bg-secondary)",
            border: `1px solid ${showScam ? "#E8366B" : "var(--border-accent)"}`,
            boxShadow: showScam ? "var(--glow-red)" : "var(--glow-green)",
          }}
        >
          <span className="c-tl" style={{ "--corner-color": showScam ? "#E8366B" : "var(--accent-primary)" }} />
          <span className="c-tr" style={{ "--corner-color": showScam ? "#E8366B" : "var(--accent-primary)" }} />
          <span className="c-bl" style={{ "--corner-color": showScam ? "#E8366B" : "var(--accent-primary)" }} />
          <span className="c-br" style={{ "--corner-color": showScam ? "#E8366B" : "var(--accent-primary)" }} />

          <div className="flex items-start gap-3">
            <div
              className="flex items-center justify-center rounded-lg p-2 flex-shrink-0"
              style={{
                background: showScam ? "rgba(232,54,107,0.1)" : "rgba(255,92,0,0.1)",
                border: `1px solid ${showScam ? "rgba(232,54,107,0.25)" : "rgba(255,92,0,0.25)"}`,
              }}
            >
              {showScam
                ? <ShieldAlert className="h-6 w-6" style={{ color: "#E8366B" }} />
                : <ShieldCheck className="h-6 w-6" style={{ color: "var(--accent-primary)" }} />
              }
            </div>
            <div>
              <div
                className="text-lg font-bold font-display"
                style={{
                  color: showScam ? "#E8366B" : "var(--accent-primary)",
                }}
              >
                {showScam ? "HIGH-RISK STORE DETECTED" : "CHECKOUT CLEAN"}
              </div>
              <div className="text-xs font-mono mt-1 break-all" style={{ color: "var(--text-muted)" }}>
                {data.checkout_url}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const patterns = data?.patterns || [];
  const totalSaved = data?.total_saved || 0;

  const criticalCount = patterns.filter((p) => p.severity === "critical" || p.severity === "high").length;

  return (
    <div className="hud-panel rounded-xl overflow-hidden"
      style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}
    >
      <span className="c-tl" style={{ "--corner-color": criticalCount > 0 ? "#E8366B" : "#FF8C42" }} />
      <span className="c-tr" style={{ "--corner-color": criticalCount > 0 ? "#E8366B" : "#FF8C42" }} />
      <span className="c-bl" style={{ "--corner-color": criticalCount > 0 ? "#E8366B" : "#FF8C42" }} />
      <span className="c-br" style={{ "--corner-color": criticalCount > 0 ? "#E8366B" : "#FF8C42" }} />

      {/* Header */}
      <div className="px-5 pt-4 pb-3" style={{ borderBottom: "1px solid var(--border-primary)" }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="flex items-center justify-center rounded-lg p-1.5"
              style={{ background: "rgba(232,54,107,0.1)", border: "1px solid rgba(232,54,107,0.2)" }}
            >
              <ShieldAlert className="h-4 w-4" style={{ color: "#E8366B" }} />
            </div>
            <div>
              <div className="text-xs font-display tracking-widest uppercase" style={{ color: "var(--text-muted)" }}>
                SHIELD · THREAT DETECTION
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="status-dot danger" />
                <span className="text-xs font-mono" style={{ color: "#E8366B" }}>
                  {patterns.length} THREAT{patterns.length !== 1 ? "S" : ""} NEUTRALIZED
                </span>
              </div>
            </div>
          </div>

          {totalSaved > 0 && (
            <div
              className="text-right rounded-lg px-3 py-1.5"
              style={{ background: "rgba(255,92,0,0.08)", border: "1px solid rgba(255,92,0,0.2)" }}
            >
              <div className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>SAVED</div>
              <div
                className="text-lg font-bold font-mono"
                style={{ color: "var(--accent-primary)" }}
              >
                ${totalSaved.toFixed(2)}
              </div>
            </div>
          )}
        </div>

        {data?.checkout_url && (
          <div className="mt-2 text-xs font-mono truncate" style={{ color: "var(--text-muted)" }}>
            {data.checkout_url}
          </div>
        )}
      </div>

      {/* Site intel banner */}
      {data.site_metadata && !data.site_metadata.intel_failed && (
        <div className="px-5 pt-3">
          <SiteIntelBanner meta={data.site_metadata} />
        </div>
      )}

      {/* Severity summary pills */}
      {patterns.length > 0 && (
        <div className="px-5 pt-3 flex flex-wrap gap-2">
          {["critical", "high", "medium", "low"].map((sev) => {
            const count = patterns.filter((p) => p.severity === sev).length;
            if (!count) return null;
            const cfg = SEVERITY_CONFIG[sev];
            return (
              <div
                key={sev}
                className="px-2 py-1 rounded text-xs font-mono font-bold"
                style={{
                  color: cfg.color,
                  background: `${cfg.color}18`,
                  border: `1px solid ${cfg.color}44`,
                }}
              >
                {count} {cfg.label}
              </div>
            );
          })}
        </div>
      )}

      {/* Pattern cards */}
      <div className="px-5 pb-5 pt-3 space-y-2">
        <AnimatePresence>
          {patterns.map((pattern, i) => (
            <PatternCard key={pattern.pattern_name + i} pattern={pattern} index={i} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function IdleState() {
  return (
    <div
      className="hud-panel relative flex flex-col items-center justify-center rounded-xl py-16 overflow-hidden"
      style={{
        border: "1px dashed var(--border-primary)",
        background: "var(--bg-secondary)",
        minHeight: 180,
      }}
    >
      <span className="c-tl" style={{ "--corner-color": "#E8366B" }} />
      <span className="c-tr" style={{ "--corner-color": "#E8366B" }} />
      <span className="c-bl" style={{ "--corner-color": "#E8366B" }} />
      <span className="c-br" style={{ "--corner-color": "#E8366B" }} />

      <motion.div
        animate={{ opacity: [0.4, 1, 0.4] }}
        transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
      >
        <Shield className="h-9 w-9 mb-3" style={{ color: "#E8366B" }} />
      </motion.div>
      <h2 className="text-sm font-bold font-display tracking-widest uppercase" style={{ color: "#E8366B" }}>
        SHIELD STANDBY
      </h2>
      <p className="mt-2 text-xs font-mono text-center max-w-[220px]" style={{ color: "var(--text-muted)" }}>
        Navigate to a checkout page — Shield activates automatically
      </p>
    </div>
  );
}

function SiteIntelBanner({ meta }) {
  if (!meta || meta.intel_failed) return null;
  const isScam = meta.is_scam === true;
  return (
    <div
      className="rounded-lg px-3 py-2"
      style={{
        background: isScam ? "rgba(232,54,107,0.08)" : "var(--bg-tertiary)",
        border: `1px solid ${isScam ? "rgba(232,54,107,0.3)" : "var(--border-primary)"}`,
      }}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
        <Eye className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        <span style={{ color: isScam ? "#E8366B" : "var(--text-secondary)" }}>
          {meta.domain || "—"}
        </span>
        {meta.first_visit && (
          <span className="px-1.5 py-0.5 rounded text-xs font-mono" style={{ background: "rgba(200,75,234,0.1)", color: "#C84BEA", border: "1px solid rgba(200,75,234,0.2)" }}>
            FIRST SCAN
          </span>
        )}
        {isScam && (
          <span className="px-1.5 py-0.5 rounded text-xs font-mono" style={{ background: "rgba(232,54,107,0.1)", color: "#E8366B", border: "1px solid rgba(232,54,107,0.3)" }}>
            SCAM RISK
          </span>
        )}
        {!isScam && (
          <span className="px-1.5 py-0.5 rounded text-xs font-mono" style={{ background: "rgba(255,92,0,0.1)", color: "var(--accent-primary)", border: "1px solid rgba(255,92,0,0.2)" }}>
            STORE OK
          </span>
        )}
        {meta.confidence != null && (
          <span style={{ color: "var(--text-muted)" }}>
            {(meta.confidence * 100).toFixed(0)}% CONF
          </span>
        )}
      </div>
      {meta.summary && (
        <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {meta.summary}
        </p>
      )}
    </div>
  );
}

function PatternCard({ pattern, index }) {
  const cfg = SEVERITY_CONFIG[pattern.severity] || SEVERITY_CONFIG.medium;
  const SevIcon = cfg.icon;

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ delay: index * 0.06 }}
      className="rounded-xl p-3"
      style={{
        background: "var(--bg-tertiary)",
        border: `1px solid ${cfg.color}22`,
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <SevIcon className="h-4 w-4 flex-shrink-0 mt-0.5" style={{ color: cfg.color }} />
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-1.5 mb-1">
              <span className="text-sm font-semibold capitalize" style={{ color: "var(--text-primary)" }}>
                {pattern.pattern_name.replace(/_/g, " ")}
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-xs font-mono font-bold"
                style={{ color: cfg.color, background: `${cfg.color}18`, border: `1px solid ${cfg.color}33` }}
              >
                {cfg.label}
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-xs font-mono"
                style={{
                  color: pattern.removable ? "var(--accent-primary)" : "#FF8C42",
                  background: pattern.removable ? "rgba(255,92,0,0.08)" : "rgba(255,140,66,0.08)",
                  border: `1px solid ${pattern.removable ? "rgba(255,92,0,0.2)" : "rgba(255,140,66,0.2)"}`,
                }}
              >
                {pattern.removable ? "REMOVED" : "FLAGGED"}
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {pattern.explanation}
            </p>
            <div
              className="mt-2 rounded px-2 py-1.5 text-xs italic"
              style={{ background: "var(--bg-secondary)", color: "var(--text-muted)", borderLeft: `2px solid ${cfg.color}44` }}
            >
              &ldquo;{pattern.evidence}&rdquo;
            </div>
          </div>
        </div>

        {pattern.cost > 0 && (
          <div className="text-right flex-shrink-0">
            <div
              className="text-base font-bold font-mono"
              style={{ color: "var(--accent-primary)" }}
            >
              +${pattern.cost.toFixed(2)}
            </div>
            <div className="text-xs font-mono uppercase mt-0.5" style={{ color: "var(--text-muted)" }}>
              {pattern.action}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
