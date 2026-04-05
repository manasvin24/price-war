import React from "react";
import { Swords, LogIn } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { usePriceWar } from "../../context/PriceWarContext";
import BattleFeed from "./BattleFeed";
import RetailerDifficulty from "./RetailerDifficulty";

export default function RexPanel() {
  const { state } = usePriceWar();

  return (
    <div>
      <div className="mb-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-display"
             style={{ color: "var(--text-muted)" }}>
          <Swords className="h-3.5 w-3.5" />
          Rex — Negotiator
        </div>
        <h2 className="mt-1 text-xl font-bold">Price Fight Arena</h2>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          {state.rexStatus === "active"
            ? "Rex is negotiating a price match right now..."
            : state.rexStatus === "done"
            ? "Latest battle complete. Ready for the next fight."
            : "Let Rex negotiate price adjustments with retailers."}
        </p>
      </div>

      <AnimatePresence>
        {state.loginPrompt && (
          <motion.div
            key="login-prompt"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mb-4 rounded-xl p-4 flex items-start gap-3"
            style={{
              background: "rgba(255,140,66,0.08)",
              border: "1px solid rgba(255,140,66,0.35)",
            }}
          >
            <LogIn className="h-5 w-5 mt-0.5 shrink-0" style={{ color: "var(--neon-amber, #FF8C42)" }} />
            <div>
              <p className="text-sm font-semibold font-display" style={{ color: "var(--neon-amber, #FF8C42)" }}>
                Login Required — {state.loginPrompt.retailer}
              </p>
              <p className="mt-1 text-xs font-display" style={{ color: "var(--text-secondary)" }}>
                {state.loginPrompt.message}
              </p>
              <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
                Rex will automatically continue scanning your orders once you're logged in.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-4">
        <BattleFeed />
        <RetailerDifficulty />
      </div>
    </div>
  );
}
