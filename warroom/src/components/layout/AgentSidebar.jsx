import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Crosshair, Shield, ShieldCheck,
  ChevronDown, ChevronUp,
  Radar, AlertTriangle,
} from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";

export default function AgentSidebar() {
  return (
    <aside className="flex flex-col gap-3" style={{ width: 240, flexShrink: 0 }}>
      <MiniScout />
      <MiniShield />
    </aside>
  );
}

// ── Sparkline SVG ────────────────────────────────────────────────

function Sparkline({ data, color, width = 80, height = 22 }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => [
    (i / (data.length - 1)) * width,
    height - ((v - min) / range) * (height - 4) - 2,
  ]);
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const fill = line + ` L${width},${height} L0,${height} Z`;
  const uid = color.replace(/[^a-z0-9]/gi, "");
  return (
    <svg width={width} height={height} style={{ overflow: "visible", display: "block" }}>
      <defs>
        <linearGradient id={`sp-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.35} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={fill} fill={`url(#sp-${uid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      {/* Last point dot */}
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.5" fill={color} opacity={0.9} />
    </svg>
  );
}

// ── Mini Scout ───────────────────────────────────────────────────

function MiniScout() {
  const { state } = usePriceWar();
  const data = state.scoutData;
  const [open, setOpen] = useState(false);
  const priceHistory = useRef([]);

  // Track price history — keep last 12 data points
  useEffect(() => {
    if (data?.current_price != null) {
      priceHistory.current = [...priceHistory.current, data.current_price].slice(-12);
    }
  }, [data?.current_price]);

  const cheaperAlts = (data?.prices || []).filter(p => p.price < data?.current_price);
  const best = cheaperAlts.length > 0
    ? data.prices.reduce((a, b) => a.price < b.price ? a : b)
    : data?.prices?.[0];
  const savings = data && cheaperAlts.length > 0
    ? data.current_price - Math.min(...cheaperAlts.map(p => p.price))
    : 0;
  const alreadyBest = data && cheaperAlts.length === 0 && (data.prices?.length ?? 0) > 0;

  return (
    <MiniPanel
      color="var(--neon-blue)"
      glowVar="--glow-blue"
      icon={<Crosshair className="h-3.5 w-3.5" />}
      label="SCOUT"
      statusDot={data ? "online" : "offline"}
      statusText={data ? "TARGET LOCKED" : "SCANNING"}
      open={open}
      onToggle={() => setOpen(o => !o)}
      summary={
        data
          ? <span className="tabular-nums" style={{ color: alreadyBest ? "var(--neon-amber)" : "var(--neon-blue)" }}>
              {alreadyBest ? "BEST" : `$${Math.min(...(data.prices || []).map(p => p.price), data.current_price).toFixed(2)}`}
            </span>
          : <span style={{ color: "var(--text-muted)" }}>—</span>
      }
    >
      {data ? (
        <div className="space-y-2 px-3 pb-3">
          <p className="text-xs font-mono leading-tight" style={{ color: "var(--text-secondary)" }}>
            {data.product_name}
          </p>
          {/* Sparkline: price trend */}
          {priceHistory.current.length >= 2 && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono" style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>TREND</span>
              <Sparkline data={priceHistory.current} color="var(--neon-blue)" width={72} height={20} />
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>Current</span>
            <span className="text-xs font-mono font-bold" style={{ color: "var(--neon-red)" }}>
              ${data.current_price?.toFixed(2)}
            </span>
          </div>
          {savings > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>Best deal</span>
              <span className="text-xs font-mono font-bold" style={{ color: "var(--accent-primary)" }}>
                −${savings.toFixed(2)}
              </span>
            </div>
          )}
          {data.prices?.slice(0, 3).map((p, i) => {
            const isCheaper = p.price < data.current_price;
            const rowColors = ["var(--accent-primary)", "var(--neon-blue)", "var(--neon-purple)"];
            const color = isCheaper ? rowColors[i] : "var(--text-muted)";
            return (
              <div key={p.retailer} className="flex items-center gap-2 rounded px-2 py-1"
                style={{
                  background: isCheaper && i === 0 ? "rgba(255,92,0,0.05)" : "var(--bg-tertiary)",
                  border: `1px solid ${isCheaper && i === 0 ? "rgba(255,92,0,0.12)" : "var(--border-primary)"}`,
                }}>
                <span className="text-xs font-mono w-3 text-center" style={{ color }}>
                  {i + 1}
                </span>
                <span className="text-xs font-mono flex-1 truncate capitalize" style={{ color: "var(--text-secondary)" }}>
                  {p.retailer}
                </span>
                <span className="text-xs font-mono font-bold" style={{ color }}>
                  ${p.price?.toFixed(2)}
                </span>
                {!isCheaper && (
                  <span className="text-xs font-mono" style={{ color: "var(--neon-red)", fontSize: "calc(9px + var(--font-bump))" }}>▲</span>
                )}
              </div>
            );
          })}
          {data.win_probability?.headline_pct != null && (
            <div>
              <div className="flex justify-between text-xs font-mono mb-1" style={{ color: "var(--text-muted)" }}>
                <span>Win probability</span>
                <span style={{ color: "var(--neon-amber)" }}>{data.win_probability.headline_pct}%</span>
              </div>
              <div className="game-bar-track rounded-full">
                <motion.div
                  className="game-bar-fill rounded-full"
                  animate={{ width: `${data.win_probability.headline_pct}%` }}
                  style={{ background: "var(--neon-amber)" }}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="px-3 pb-3 flex flex-col items-center gap-2 py-2">
          <motion.div animate={{ rotate: 360 }} transition={{ duration: 4, repeat: Infinity, ease: "linear" }}>
            <Radar className="h-6 w-6" style={{ color: "rgba(200,75,234,0.3)" }} />
          </motion.div>
          <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>Browse a product to scan</span>
        </div>
      )}
    </MiniPanel>
  );
}

// ── Mini Shield ──────────────────────────────────────────────────

function MiniShield() {
  const { state } = usePriceWar();
  const data = state.shieldResults;
  const [open, setOpen] = useState(false);

  const isClean = data?.type === "shield_clean";
  const patterns = data?.patterns || [];
  const totalSaved = data?.total_saved || 0;
  const criticals = patterns.filter(p => p.severity === "critical" || p.severity === "high").length;

  const statusText = !data ? "STANDBY" : isClean ? "CLEAN" : `${patterns.length} THREATS`;
  const statusDot = !data ? "offline" : isClean ? "online" : "danger";
  const panelColor = !data ? "var(--neon-purple)" : isClean ? "var(--accent-primary)" : "var(--neon-red)";

  return (
    <MiniPanel
      color={panelColor}
      glowVar={isClean ? "--glow-green" : "--glow-red"}
      icon={<Shield className="h-3.5 w-3.5" />}
      label="SHIELD"
      statusDot={statusDot}
      statusText={statusText}
      open={open}
      onToggle={() => setOpen(o => !o)}
      summary={
        totalSaved > 0
          ? <span style={{ color: "var(--accent-primary)" }}>${totalSaved.toFixed(2)}</span>
          : null
      }
    >
      {data ? (
        <div className="px-3 pb-3 space-y-1.5">
          <div className="text-xs font-mono truncate" style={{ color: "var(--text-muted)" }}>
            {data.checkout_url?.split("/")[2] || "—"}
          </div>
          {isClean ? (
            <div className="flex items-center gap-1.5 rounded px-2 py-1.5"
              style={{ background: "rgba(22,163,74,0.05)", border: "1px solid rgba(22,163,74,0.12)" }}>
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: "var(--color-success)" }} />
              <span className="text-xs font-mono" style={{ color: "var(--color-success)" }}>No dark patterns</span>
            </div>
          ) : (
            patterns.slice(0, 3).map((p, i) => (
              <div key={i} className="flex items-center gap-1.5 rounded px-2 py-1"
                style={{ background: "var(--bg-tertiary)", border: "1px solid var(--border-primary)" }}>
                <AlertTriangle className="h-3 w-3 flex-shrink-0" style={{
                  color: p.severity === "critical" || p.severity === "high" ? "var(--neon-red)" : "var(--neon-amber)"
                }} />
                <span className="text-xs font-mono truncate capitalize flex-1" style={{ color: "var(--text-secondary)" }}>
                  {p.pattern_name.replace(/_/g, " ")}
                </span>
                {p.cost > 0 && (
                  <span className="text-xs font-mono flex-shrink-0" style={{ color: "var(--accent-primary)" }}>
                    ${p.cost.toFixed(2)}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="px-3 pb-3 flex flex-col items-center gap-2 py-2">
          <motion.div animate={{ opacity: [0.3, 0.8, 0.3] }} transition={{ duration: 2.5, repeat: Infinity }}>
            <Shield className="h-6 w-6" style={{ color: "rgba(232,54,107,0.3)" }} />
          </motion.div>
          <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>Go to checkout to activate</span>
        </div>
      )}
    </MiniPanel>
  );
}

// ── Shared Mini Panel wrapper ────────────────────────────────────

function MiniPanel({ color, glowVar, icon, label, statusDot, statusText, open, onToggle, summary, children }) {
  return (
    <div
      className="hud-panel glass-panel depth-tilt rounded-xl overflow-hidden"
      style={{
        border: `1px solid ${open ? color + "25" : "var(--border-primary)"}`,
        boxShadow: open ? `0 4px 16px rgba(0,0,0,0.06)` : "0 2px 8px rgba(0,0,0,0.04)",
        transition: "border-color 0.2s, box-shadow 0.2s",
      }}
    >
      <span className="c-tl" style={{ "--corner-color": color }} />
      <span className="c-tr" style={{ "--corner-color": color }} />
      <span className="c-bl" style={{ "--corner-color": color }} />
      <span className="c-br" style={{ "--corner-color": color }} />

      <button
        className="w-full flex items-center gap-2 px-3 py-2"
        onClick={onToggle}
      >
        <div className="flex items-center justify-center rounded p-1"
          style={{ background: `${color}12`, border: `1px solid ${color}25`, color }}>
          {icon}
        </div>
        <div className="flex-1 text-left min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-mono font-bold tracking-widest" style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>
              {label}
            </span>
            <span className={`status-dot ${statusDot}`} />
          </div>
          <div className="text-xs font-mono font-bold" style={{ color, fontSize: "calc(10px + var(--font-bump))" }}>
            {statusText}
          </div>
        </div>
        {summary && (
          <div className="text-xs font-mono font-bold flex-shrink-0">{summary}</div>
        )}
        <div style={{ color: "var(--text-muted)", flexShrink: 0 }}>
          {open
            ? <ChevronUp className="h-3 w-3" />
            : <ChevronDown className="h-3 w-3" />
          }
        </div>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            style={{ borderTop: `1px solid ${color}20`, overflow: "hidden" }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

