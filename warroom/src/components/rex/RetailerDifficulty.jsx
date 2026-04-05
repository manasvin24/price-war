import React from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { usePriceWar } from "../../context/PriceWarContext";

const DIFFICULTY_SCORES = {
  amazon: 85,
  "amazon.com": 85,
  walmart: 60,
  "walmart.com": 60,
  "best buy": 40,
  "bestbuy.com": 40,
  target: 45,
  "target.com": 45,
  newegg: 70,
  "newegg.com": 70,
};

function getDifficultyColor(score) {
  if (score >= 70) return "var(--color-danger)";
  if (score >= 50) return "var(--color-warning)";
  return "var(--color-success)";
}

export default function RetailerDifficulty() {
  const { state } = usePriceWar();

  const retailers = new Set();
  if (state.scoutData?.prices) {
    state.scoutData.prices.forEach((p) => retailers.add(p.retailer.toLowerCase()));
  }
  state.rexProducts.forEach((p) => retailers.add(p.retailer.toLowerCase()));

  if (retailers.size === 0) return null;

  const data = Array.from(retailers).map((r) => ({
    name: r.replace(".com", "").replace(/^\w/, (c) => c.toUpperCase()),
    difficulty: DIFFICULTY_SCORES[r] || 50,
  }));

  return (
    <div className="rounded-xl p-4" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}>
      <h3 className="text-sm font-semibold font-display mb-3" style={{ color: "var(--text-secondary)" }}>
        Retailer Difficulty
      </h3>
      <ResponsiveContainer width="100%" height={data.length * 40 + 20}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
          <XAxis type="number" domain={[0, 100]} hide />
          <YAxis
            type="category"
            dataKey="name"
            width={70}
            tick={{ fill: "var(--text-muted)", fontSize: "calc(12px + var(--font-bump))", fontFamily: "Satoshi, sans-serif" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "var(--bg-tertiary)",
              border: "1px solid var(--border-primary)",
              borderRadius: 8,
              color: "var(--text-primary)",
              fontSize: "calc(12px + var(--font-bump))",
            }}
            formatter={(v) => [`${v}/100`, "Difficulty"]}
          />
          <Bar dataKey="difficulty" radius={[0, 4, 4, 0]} barSize={16}>
            {data.map((entry, idx) => (
              <Cell key={idx} fill={getDifficultyColor(entry.difficulty)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
