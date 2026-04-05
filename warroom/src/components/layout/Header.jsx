import React, { useState, useEffect } from "react";
import { Shield, WifiOff, Swords, Radio, Target } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { usePriceWar } from "../../context/PriceWarContext";

export default function Header() {
  const { state } = usePriceWar();
  const [clock, setClock] = useState(formatTime());
  const [date, setDate] = useState(formatDate());

  useEffect(() => {
    const id = setInterval(() => {
      setClock(formatTime());
      setDate(formatDate());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const rexActive   = state.rexStatus === "active";
  const rexDone     = state.rexStatus === "done";
  const rexLabel    = rexActive ? "FIGHTING" : rexDone ? "DONE" : "IDLE";
  const rexColor    = rexActive ? "var(--color-amber)" : rexDone ? "var(--color-success)" : "var(--text-muted)";
  const rexDotClass = rexActive ? "warning" : rexDone ? "online" : "offline";

  return (
    <header className="header-glass sticky top-0 z-50 holo-header">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-3">

        {/* ── LOGO ── */}
        <div className="flex items-center gap-3">
          <div className="relative flex items-center justify-center" style={{ width: 44, height: 44 }}>
            <div
              className="absolute rounded-full spin-slow"
              style={{ width: 44, height: 44, border: "1px solid rgba(255,92,0,0.2)" }}
            />
            <div
              className="absolute rounded-full spin-slow-reverse"
              style={{ width: 33, height: 33, border: "1px dashed rgba(200,75,234,0.2)" }}
            />
            <div
              className="relative z-10 flex items-center justify-center rounded-full"
              style={{
                width: 26, height: 26,
                background: "rgba(255,92,0,0.08)",
                border: "1px solid rgba(255,92,0,0.3)",
              }}
            >
              <Shield className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h1
                className="font-display"
                style={{
                  color: "var(--accent-primary)",
                  letterSpacing: "-2px",
                  fontSize: "calc(24px + var(--font-bump))",
                  fontWeight: 900,
                }}
              >
                PriceWar
              </h1>
              <span
                className="text-xs px-1.5 py-0.5 rounded"
                style={{
                  background: "rgba(255,92,0,0.08)",
                  color: "var(--accent-primary)",
                  border: "1px solid rgba(255,92,0,0.2)",
                  fontWeight: 600,
                }}
              >
                v3
              </span>
            </div>
            <div
              className="text-xs tracking-wide"
              style={{ color: "var(--text-muted)", fontSize: "calc(10px + var(--font-bump))" }}
            >
              PRICE INTELLIGENCE WARROOM
            </div>
          </div>
        </div>

        {/* ── CENTER: Agent status chips ── */}
        <div className="hidden md:flex items-center gap-3">
          <AgentChip
            icon={<Target className="h-3 w-3" />}
            label="SCOUT"
            status={state.scoutData ? "online" : "offline"}
            value={state.scoutData ? "LOCKED" : "SCAN"}
            color="var(--color-purple)"
          />
          <div style={{ width: 1, height: 20, background: "var(--border-primary)" }} />
          <AgentChip
            icon={<Shield className="h-3 w-3" />}
            label="SHIELD"
            status={state.shieldResults ? "online" : "offline"}
            value={state.shieldResults ? "ACTIVE" : "STANDBY"}
            color="var(--color-pink)"
          />
          <div style={{ width: 1, height: 20, background: "var(--border-primary)" }} />
          <AgentChip
            icon={<Swords className="h-3 w-3" />}
            label="REX"
            status={rexDotClass}
            value={rexLabel}
            color={rexColor}
          />
        </div>

        {/* ── RIGHT: Connection + Clock ── */}
        <div className="flex items-center gap-4">

          <AnimatePresence mode="wait">
            {state.connected ? (
              <motion.div key="live" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1.5">
                <motion.div
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: "var(--color-success)" }}
                  animate={{ opacity: [1, 0.3, 1] }}
                  transition={{ duration: 1.4, repeat: Infinity }}
                />
                <Radio className="h-3.5 w-3.5" style={{ color: "var(--color-success)" }} />
                <span className="text-xs font-medium" style={{ color: "var(--color-success)" }}>LIVE</span>
              </motion.div>
            ) : (
              <motion.div key="offline" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1.5">
                <WifiOff className="h-3.5 w-3.5" style={{ color: "var(--color-danger)" }} />
                <span className="text-xs font-medium" style={{ color: "var(--color-danger)" }}>OFFLINE</span>
              </motion.div>
            )}
          </AnimatePresence>

          <div style={{ width: 1, height: 24, background: "var(--border-primary)" }} />

          <div className="text-right">
            <div className="text-sm tabular-nums font-semibold" style={{ color: "var(--text-primary)", letterSpacing: "0.02em" }}>
              {clock}
            </div>
            <div className="text-xs" style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>
              {date}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom gradient line */}
      <motion.div
        className="h-px w-full"
        style={{ background: "linear-gradient(90deg, transparent 0%, rgba(255,92,0,0.3) 30%, rgba(232,54,107,0.4) 50%, rgba(200,75,234,0.3) 70%, transparent 100%)" }}
        animate={{ opacity: [0.3, 0.7, 0.3] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
      />
    </header>
  );
}

function AgentChip({ icon, label, status, value, color }) {
  const isActive = status === "online" || status === "warning";

  return (
    <motion.div
      whileHover={{ scale: 1.03 }}
      className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs"
      style={{
        background: isActive ? `${color}0a` : "rgba(0,0,0,0.02)",
        border: `1px solid ${isActive ? color + "20" : "var(--border-primary)"}`,
        transition: "all 0.2s",
      }}
    >
      <span style={{ color: isActive ? color : "var(--text-muted)" }}>{icon}</span>
      <span style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))", letterSpacing: "0.12em", fontWeight: 600 }}>{label}</span>
      <span
        className="font-bold"
        style={{ color: isActive ? color : "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))", letterSpacing: "0.08em" }}
      >
        {value}
      </span>
      <div className="relative flex items-center justify-center" style={{ width: 6, height: 6 }}>
        {isActive && [0, 1].map(i => (
          <span key={i} className="sonar-ring" style={{ color, width: 6, height: 6, animationDelay: `${i * 0.8}s`, animationDuration: "1.8s" }} />
        ))}
        <motion.div
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: isActive ? color : "var(--text-muted)", position: "relative", zIndex: 1 }}
          animate={isActive ? { opacity: [1, 0.4, 1] } : {}}
          transition={isActive ? { duration: 1.5, repeat: Infinity } : {}}
        />
      </div>
    </motion.div>
  );
}

function formatTime() {
  return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function formatDate() {
  return new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit" }).toUpperCase();
}
