import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Crosshair, Radar } from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";
import PriceCard from "./PriceCard";

export default function ScoutPanel() {
  const { state } = usePriceWar();
  const data = state.scoutData;
  const [scanLine, setScanLine] = useState(0);

  // Animate scan line on mount
  useEffect(() => {
    if (!data) return;
    const id = setInterval(() => setScanLine((v) => (v + 1) % 100), 40);
    return () => clearInterval(id);
  }, [data]);

  if (!data) {
    return (
      <IdleState />
    );
  }

  const priceCount = data.prices?.length ?? 0;

  return (
    <div
      id="scout-panel"
      className="hud-panel rounded-xl overflow-hidden"
      style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}
    >
      {/* Animated corner brackets */}
      <span className="c-tl" />
      <span className="c-tr" />
      <span className="c-bl" />
      <span className="c-br" />

      {/* Header */}
      <div
        className="px-5 pt-4 pb-3"
        style={{ borderBottom: "1px solid var(--border-primary)" }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="flex items-center justify-center rounded-lg p-1.5"
              style={{ background: "rgba(200,75,234,0.1)", border: "1px solid rgba(200,75,234,0.2)" }}
            >
              <Crosshair className="h-4 w-4" style={{ color: "#C84BEA" }} />
            </div>
            <div>
              <div className="text-xs font-display tracking-widest uppercase" style={{ color: "var(--text-muted)" }}>
                SCOUT · PRICE ANALYSIS
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="status-dot online" />
                <span className="text-xs font-display" style={{ color: "var(--accent-primary)" }}>
                  {priceCount} {priceCount === 1 ? "RETAILER" : "RETAILERS"} FOUND
                </span>
              </div>
            </div>
          </div>

          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="text-right">
            <div className="text-xs font-display" style={{ color: "var(--text-muted)" }}>PRICES</div>
            <div className="text-xl font-bold font-mono"
              style={{ color: "#C84BEA" }}>
              {priceCount}
            </div>
          </motion.div>
        </div>

        {/* Product name */}
        <div className="mt-3">
          <h2 className="text-lg font-bold leading-tight" style={{ color: "var(--text-primary)" }}>
            {data.product_name}
          </h2>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-sm font-display" style={{ color: "var(--text-secondary)" }}>
              Browsing on
            </span>
            <span className="text-sm font-bold font-display capitalize" style={{ color: "#C84BEA" }}>
              {data.current_retailer}
            </span>
          </div>
        </div>
      </div>

      {/* Price cards */}
      <div className="px-5 pb-5 space-y-2 mt-2">
        <AnimatePresence>
          {data.prices?.map((p, i) => (
            <motion.div
              key={p.retailer}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.07 }}
            >
              <PriceCard
                price={p}
                rank={i + 1}
                productName={data.product_name}
              />
            </motion.div>
          ))}
        </AnimatePresence>

      </div>
    </div>
  );
}

function IdleState() {
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setPulse((p) => (p + 1) % 3), 800);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      id="scout-panel"
      className="hud-panel relative flex flex-col items-center justify-center rounded-xl py-20 overflow-hidden"
      style={{
        border: "1px dashed var(--border-primary)",
        background: "var(--bg-secondary)",
        minHeight: 280,
      }}
    >
      <span className="c-tl" style={{ "--corner-color": "#C84BEA" }} />
      <span className="c-tr" style={{ "--corner-color": "#C84BEA" }} />
      <span className="c-bl" style={{ "--corner-color": "#C84BEA" }} />
      <span className="c-br" style={{ "--corner-color": "#C84BEA" }} />

      {/* Radar rings */}
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          className="absolute rounded-full border"
          style={{
            width: 80 + i * 60,
            height: 80 + i * 60,
            borderColor: "rgba(200,75,234,0.08)",
          }}
          animate={{ opacity: [0.3, 0.8, 0.3], scale: [0.95, 1.05, 0.95] }}
          transition={{ duration: 3, delay: i * 0.6, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}

      <div className="relative z-10 flex flex-col items-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
        >
          <Radar className="h-10 w-10 mb-4" style={{ color: "#C84BEA" }} />
        </motion.div>
        <h2
          className="text-base font-bold font-display tracking-widest uppercase"
          style={{ color: "#C84BEA" }}
        >
          SCOUT SCANNING
        </h2>
        <p className="mt-2 text-xs font-display text-center max-w-[220px]" style={{ color: "var(--text-muted)" }}>
          Browse a product page to trigger automatic price analysis
        </p>
        <div className="mt-4 flex gap-1">
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: "#C84BEA" }}
              animate={{ opacity: pulse === i ? 1 : 0.2 }}
              transition={{ duration: 0.1 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
