import React, { useState } from "react";
import { motion } from "framer-motion";
import { Package } from "lucide-react";

export default function PriceCard({ price, rank, productName }) {
  const [hovered, setHovered] = useState(false);
  const isLowest = rank === 1;

  const rankColors = [
    "var(--accent-primary)", "#C84BEA", "#E8366B", "var(--neon-amber)",
  ];
  const rankColor = rankColors[rank - 1] || "var(--text-muted)";
  const rankGlows = ["--glow-green", "--glow-blue", "--glow-purple", "--glow-amber"];
  const rankGlow = rankGlows[rank - 1] || null;

  return (
    <motion.div
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      className="relative rounded-xl p-4 overflow-hidden"
      style={{
        background: isLowest ? "rgba(255,92,0,0.04)" : "var(--bg-tertiary)",
        border: isLowest
          ? "1px solid rgba(255,92,0,0.25)"
          : hovered ? "1px solid var(--bg-hover)" : "1px solid var(--border-primary)",
        transition: "border-color 0.2s, box-shadow 0.2s",
        boxShadow: hovered && rankGlow ? `var(${rankGlow})` : "none",
      }}
    >
      {/* Rank badge */}
      <div
        className="absolute top-3 left-3 w-5 h-5 rounded flex items-center justify-center text-xs font-bold font-mono"
        style={{
          color: rankColor,
          background: `${rankColor}18`,
          border: `1px solid ${rankColor}33`,
        }}
      >
        {rank}
      </div>

      {isLowest && (
        <div
          className="absolute top-3 right-3 px-2 py-0.5 rounded text-xs font-mono font-bold"
          style={{
            color: "var(--accent-primary)",
            background: "rgba(255,92,0,0.1)",
            border: "1px solid rgba(255,92,0,0.3)",
          }}
        >
          BEST
        </div>
      )}

      <div className="ml-7 flex items-start justify-between">
        <div className="flex-1 min-w-0 pr-3">
          <div className="flex items-center gap-2 flex-wrap">
            {price.url ? (
              <a
                href={price.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-bold capitalize transition-opacity"
                style={{ color: hovered ? rankColor : "var(--text-primary)", textDecoration: "none" }}
                onMouseEnter={(e) => e.currentTarget.style.textDecoration = "underline"}
                onMouseLeave={(e) => e.currentTarget.style.textDecoration = "none"}
              >
                {price.retailer}
              </a>
            ) : (
              <span
                className="text-sm font-bold capitalize"
                style={{ color: hovered ? rankColor : "var(--text-primary)" }}
              >
                {price.retailer}
              </span>
            )}
            {!price.in_stock && (
              <span
                className="text-xs font-mono px-1.5 py-0.5 rounded"
                style={{ color: "#E8366B", background: "rgba(232,54,107,0.1)", border: "1px solid rgba(232,54,107,0.2)" }}
              >
                OUT OF STOCK
              </span>
            )}
            {price.in_stock && (
              <div className="flex items-center gap-1 text-xs font-mono" style={{ color: "var(--accent-primary)" }}>
                <Package className="h-3 w-3" />
                STOCK
              </div>
            )}
          </div>
          <p className="mt-0.5 text-xs font-mono truncate" style={{ color: "var(--text-muted)" }}>
            {price.product_name}
          </p>
        </div>

        <div className="text-right flex-shrink-0">
          <div
            className="text-xl font-bold font-mono tabular-nums"
            style={{
              color: rankColor,
            }}
          >
            ${price.price.toFixed(2)}
          </div>
          <div className="text-xs font-mono mt-0.5" style={{ color: "var(--text-muted)" }}>
            Ship: {price.shipping}
          </div>
        </div>
      </div>

    </motion.div>
  );
}
