import React, { useRef, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { DollarSign, Swords, Flame, TrendingUp } from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";

export default function StatsBar() {
  const { state } = usePriceWar();

  const cards = [
    {
      icon: DollarSign, label: "RECOVERED",
      value: `$${Math.round(state.totalSaved).toLocaleString()}`, raw: state.totalSaved,
      accentColor: "var(--accent-primary)", borderColor: "rgba(255,92,0,0.1)",
    },
    {
      icon: Swords, label: "BATTLES",
      value: state.activeBattles.toString(), raw: state.activeBattles,
      accentColor: "var(--color-purple)", borderColor: "rgba(200,75,234,0.1)",
    },
    {
      icon: Flame, label: "WIN STREAK",
      value: state.winStreak > 0 ? `${state.winStreak}×` : "—", raw: state.winStreak,
      accentColor: "var(--color-amber)", borderColor: "rgba(255,140,66,0.1)",
    },
    {
      icon: TrendingUp, label: "WIN RATE",
      value: state.winRate > 0 ? `${state.winRate}%` : "—", raw: state.winRate,
      accentColor: "var(--color-pink)", borderColor: "rgba(232,54,107,0.1)",
    },
  ];

  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-3 px-6 py-4 md:grid-cols-4">
      {cards.map((card, i) => <StatCard key={card.label} card={card} delay={i * 0.07} />)}
    </div>
  );
}

function StatCard({ card, delay }) {
  const { icon: Icon, label, value, raw, accentColor, borderColor } = card;
  const prevRaw = useRef(raw);
  const [flicker, setFlicker] = useState(false);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (raw !== prevRaw.current) {
      prevRaw.current = raw;
      setFlicker(true);
      setTimeout(() => setFlicker(false), 500);
    }
  }, [raw]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, type: "spring", stiffness: 200, damping: 20 }}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      className="hud-panel relative overflow-hidden rounded-xl p-4 cursor-default"
      style={{
        background: hovered ? "var(--bg-hover)" : "var(--bg-secondary)",
        border: `1px solid ${hovered ? accentColor + "33" : "var(--border-primary)"}`,
        boxShadow: hovered ? `0 4px 16px ${borderColor}` : "none",
        transition: "background 0.2s, border-color 0.2s, box-shadow 0.2s",
      }}
    >
      <span className="c-tl" style={{ "--corner-color": accentColor }} />
      <span className="c-tr" style={{ "--corner-color": accentColor }} />
      <span className="c-bl" style={{ "--corner-color": accentColor }} />
      <span className="c-br" style={{ "--corner-color": accentColor }} />

      <motion.div
        className="absolute inset-0 rounded-xl pointer-events-none"
        animate={{ opacity: hovered ? 1 : 0 }}
        transition={{ duration: 0.2 }}
        style={{ background: `linear-gradient(135deg, ${borderColor} 0%, transparent 60%)` }}
      />

      <div className="relative flex items-center gap-3">
        <div
          className="flex items-center justify-center rounded-lg p-2 flex-shrink-0"
          style={{ background: borderColor, border: `1px solid ${accentColor}22` }}
        >
          <Icon className="h-4 w-4" style={{ color: accentColor }} />
        </div>
        <div className="min-w-0">
          <div className="text-xs tracking-widest uppercase mb-0.5" style={{ color: "var(--text-muted)", fontWeight: 600 }}>{label}</div>
          <div
            className={`text-2xl font-bold tabular-nums ${flicker ? "num-flicker" : ""}`}
            style={{ color: accentColor, lineHeight: 1 }}
          >
            {value}
          </div>
        </div>
      </div>

      <motion.div
        className="absolute bottom-0 left-0 h-px"
        style={{ background: accentColor, opacity: 0.3 }}
        animate={{ width: hovered ? "100%" : "0%" }}
        transition={{ duration: 0.3 }}
      />
    </motion.div>
  );
}
