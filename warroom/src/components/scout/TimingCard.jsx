import React from "react";
import { motion } from "framer-motion";
import { Clock, TrendingDown, ArrowDown, AlertTriangle, Zap } from "lucide-react";

export default function TimingCard({ timing }) {
  const isBuy = timing.recommendation === "buy_now";

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="hud-panel rounded-xl p-4 overflow-hidden"
      style={{
        background: "var(--bg-tertiary)",
        border: `1px solid ${isBuy ? "rgba(0,255,136,0.2)" : "rgba(255,170,0,0.2)"}`,
      }}
    >
      <span className="c-tl" style={{ "--corner-color": isBuy ? "var(--accent-primary)" : "var(--neon-amber)" }} />
      <span className="c-tr" style={{ "--corner-color": isBuy ? "var(--accent-primary)" : "var(--neon-amber)" }} />
      <span className="c-bl" style={{ "--corner-color": isBuy ? "var(--accent-primary)" : "var(--neon-amber)" }} />
      <span className="c-br" style={{ "--corner-color": isBuy ? "var(--accent-primary)" : "var(--neon-amber)" }} />

      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5" style={{ color: "var(--neon-amber)" }} />
          <span className="text-xs font-mono tracking-widest uppercase" style={{ color: "var(--text-muted)" }}>
            TIMING INTEL
          </span>
        </div>
        <div
          className="flex items-center gap-1.5 px-2 py-1 rounded text-xs font-mono font-bold"
          style={{
            color: isBuy ? "var(--accent-primary)" : "var(--neon-amber)",
            background: isBuy ? "rgba(0,255,136,0.1)" : "rgba(255,170,0,0.1)",
            border: `1px solid ${isBuy ? "rgba(0,255,136,0.25)" : "rgba(255,170,0,0.25)"}`,
            textShadow: isBuy ? "var(--glow-green)" : "var(--glow-amber)",
          }}
        >
          {isBuy ? <Zap className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          {isBuy ? "BUY NOW" : "WAIT FOR DROP"}
        </div>
      </div>

      <p className="mb-3 text-xs leading-relaxed font-mono" style={{ color: "var(--text-secondary)" }}>
        {timing.reason}
      </p>

      {/* Stats grid */}
      <div className="grid grid-cols-3 gap-2">
        {timing.all_time_low != null && (
          <StatCell
            icon={<ArrowDown className="h-3 w-3" />}
            label="ALL-TIME LOW"
            value={`$${timing.all_time_low.toFixed(2)}`}
            color="var(--accent-primary)"
          />
        )}
        {timing.avg_price != null && (
          <StatCell
            icon={<TrendingDown className="h-3 w-3" />}
            label="AVG PRICE"
            value={`$${timing.avg_price.toFixed(2)}`}
            color="var(--neon-blue)"
          />
        )}
        {timing.predicted_drop_in_days != null && (
          <StatCell
            icon={<AlertTriangle className="h-3 w-3" />}
            label="DROP IN"
            value={`~${timing.predicted_drop_in_days}d`}
            color="var(--neon-amber)"
          />
        )}
      </div>

      {timing.is_at_low && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-3 rounded-lg p-2 text-center text-xs font-mono font-bold"
          style={{
            background: "rgba(0,255,136,0.06)",
            border: "1px solid rgba(0,255,136,0.2)",
            color: "var(--accent-primary)",
            textShadow: "var(--glow-green)",
          }}
        >
          ▲ CURRENTLY AT OR NEAR ALL-TIME LOW
        </motion.div>
      )}
    </motion.div>
  );
}

function StatCell({ icon, label, value, color }) {
  return (
    <div
      className="rounded-lg px-2 py-2 text-center"
      style={{ background: "var(--bg-secondary)", border: `1px solid ${color}22` }}
    >
      <div className="flex items-center justify-center gap-1 mb-1" style={{ color }}>
        {icon}
        <span className="text-xs font-mono" style={{ color: "var(--text-muted)", fontSize: "calc(9px + var(--font-bump))" }}>{label}</span>
      </div>
      <div className="text-sm font-bold font-mono" style={{ color }}>
        {value}
      </div>
    </div>
  );
}
