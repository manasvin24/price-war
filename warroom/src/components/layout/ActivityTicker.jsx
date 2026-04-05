import React, { useRef, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Crosshair, ShieldAlert, Swords, CreditCard, Activity } from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";

const AGENT_CONFIG = {
  scout:    { color: "var(--neon-blue)",    icon: Crosshair,   label: "SCOUT"    },
  shield:   { color: "var(--neon-purple)",  icon: ShieldAlert, label: "SHIELD"   },
  rex:      { color: "var(--accent-primary)", icon: Swords,    label: "REX"      },
  checkout: { color: "var(--neon-amber)",   icon: CreditCard,  label: "CHECKOUT" },
};

export default function ActivityTicker() {
  const { state } = usePriceWar();
  const { activityFeed, rexStatus, checkoutStatus, connected } = state;

  const latest = activityFeed[0];
  const [flashKey, setFlashKey] = useState(null);
  const flashColor = latest ? (AGENT_CONFIG[latest.agent] || AGENT_CONFIG.rex).color : null;

  useEffect(() => {
    if (!latest) return;
    setFlashKey(latest.id);
    const t = setTimeout(() => setFlashKey(null), 600);
    return () => clearTimeout(t);
  }, [latest?.id]);

  return (
    <div
      className="ticker-glass sticky top-[57px] z-40"
    >
      <div className="mx-auto max-w-[1440px] flex items-center gap-0 px-6 py-0" style={{ height: 36 }}>

        {/* ── Left: Status pills ── */}
        <div className="flex items-center gap-2 flex-shrink-0 pr-4" style={{ borderRight: "1px solid var(--border-primary)" }}>
          <StatusPill
            label="REX"
            status={rexStatus === "active" ? "FIGHTING" : checkoutStatus === "FILLING" ? "CHECKOUT" : "IDLE"}
            active={rexStatus === "active" || checkoutStatus === "FILLING"}
            color={rexStatus === "active" ? "var(--accent-primary)" : checkoutStatus === "FILLING" ? "var(--neon-amber)" : null}
          />
          <StatusPill
            label="WS"
            status={connected ? "LIVE" : "OFF"}
            active={connected}
            color={connected ? "var(--accent-primary)" : "var(--neon-red)"}
          />
        </div>

        {/* ── Center: Live event ticker ── */}
        <div className="flex-1 overflow-hidden px-4 relative">
          {/* Per-agent color flash on new message */}
          <AnimatePresence>
            {flashKey && flashColor && (
              <motion.div
                key={flashKey}
                initial={{ opacity: 0.35 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: "easeOut" }}
                style={{
                  position: "absolute", inset: 0,
                  background: `${flashColor}22`,
                  borderRadius: 2,
                  pointerEvents: "none",
                  zIndex: 0,
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence mode="wait">
            {latest ? (
              <motion.div
                key={latest.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="flex items-center gap-2"
                style={{ position: "relative", zIndex: 1 }}
              >
                <TickerEntry entry={latest} />
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex items-center gap-2"
              >
                <Activity className="h-3 w-3 flex-shrink-0" style={{ color: "var(--text-muted)" }} />
                <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                  Awaiting agent activity...
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ── Right: Recent feed dots ── */}
        <div className="flex items-center gap-4 flex-shrink-0 pl-4" style={{ borderLeft: "1px solid var(--border-primary)" }}>
          <div className="flex items-center gap-1">
            {activityFeed.slice(0, 6).map((entry, i) => {
              const cfg = AGENT_CONFIG[entry.agent] || AGENT_CONFIG.rex;
              return (
                <motion.div
                  key={entry.id}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  title={entry.message}
                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                  style={{ background: cfg.color, opacity: 1 - i * 0.15 }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function TickerEntry({ entry }) {
  const cfg = AGENT_CONFIG[entry.agent] || AGENT_CONFIG.rex;
  const Icon = cfg.icon;
  return (
    <>
      <div
        className="flex items-center gap-1 px-1.5 py-0.5 rounded flex-shrink-0"
        style={{ background: `${cfg.color}15`, border: `1px solid ${cfg.color}30` }}
      >
        <Icon className="h-2.5 w-2.5" style={{ color: cfg.color }} />
        <span className="text-xs font-mono font-bold" style={{ color: cfg.color, fontSize: "calc(9px + var(--font-bump))" }}>
          {cfg.label}
        </span>
      </div>
      <span className="text-xs font-mono truncate" style={{ color: "var(--text-secondary)" }}>
        {entry.message}
      </span>
      <span className="text-xs font-mono flex-shrink-0" style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>
        {formatRelative(entry.timestamp)}
      </span>
    </>
  );
}

function StatusPill({ label, status, active, color }) {
  const activeColor = color || "var(--accent-primary)";
  return (
    <div
      className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono"
      style={{
        background: active ? `${activeColor}12` : "transparent",
        border: `1px solid ${active ? activeColor + "33" : "var(--border-primary)"}`,
      }}
    >
      <motion.div
        className="w-1.5 h-1.5 rounded-full"
        style={{ background: active ? activeColor : "var(--text-muted)" }}
        animate={active ? { opacity: [1, 0.3, 1] } : { opacity: 0.4 }}
        transition={active ? { duration: 1.5, repeat: Infinity } : {}}
      />
      <span style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>{label}</span>
      <span
        className="font-bold"
        style={{ color: active ? activeColor : "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}
      >
        {status}
      </span>
    </div>
  );
}

function formatRelative(ts) {
  const diff = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (diff < 5) return "now";
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  return `${Math.floor(diff / 3600)}h`;
}
