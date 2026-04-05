import React, { useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { usePriceWar } from "../../context/PriceWarContext";

export default function BattleFeed() {
  const { state } = usePriceWar();
  const messages = state.battleFeed;
  const feedRef = useRef(null);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  if (messages.length === 0) {
    return (
      <div className="rounded-xl p-4" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}>
        <div className="flex items-center gap-2 mb-3">
          <span className="text-sm font-semibold font-display" style={{ color: "var(--text-muted)" }}>
            Battle Feed
          </span>
        </div>
        <div className="text-xs font-display" style={{ color: "var(--text-muted)" }}>
          No active battles. Hit "Let Rex Fight" to start.
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl p-4" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-semibold font-display">Battle Feed</span>
        <span className="text-xs font-display" style={{ color: "var(--text-muted)" }}>Live</span>
        <span className="h-2 w-2 rounded-full animate-pulse" style={{ background: "var(--color-success)" }} />
      </div>

      <div ref={feedRef} className="overflow-y-auto max-h-64 font-display text-sm space-y-1"
           style={{ color: "var(--accent-primary)" }}>
        <AnimatePresence>
          {messages.map((msg, i) => (
            <motion.div
              key={msg.timestamp + i}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex gap-2"
            >
              <span style={{ color: "var(--text-muted)" }}>&gt;</span>
              <span className={msg.message.startsWith("[DONE]") ? "font-semibold" : ""}>
                {msg.message}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
        <span className="animate-pulse">▎</span>
      </div>
    </div>
  );
}
