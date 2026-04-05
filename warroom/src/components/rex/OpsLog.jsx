import React, { useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Globe, FileSearch, TrendingDown, FileText, Brain, Database, CheckCircle2, Loader2,
} from "lucide-react";

const STEP_ICONS = {
  navigate_orders:      Globe,
  extract_orders:       FileSearch,
  scrape_prices:        TrendingDown,
  check_policy:         FileText,
  evaluate_eligibility: Brain,
  persist_results:      Database,
  scan_complete:        CheckCircle2,
};

const STEP_COLORS = {
  navigate_orders:      "var(--accent-primary)",
  extract_orders:       "var(--accent-primary)",
  scrape_prices:        "var(--color-warning)",
  check_policy:         "var(--color-warning)",
  evaluate_eligibility: "#C84BEA",
  persist_results:      "var(--text-muted)",
  scan_complete:        "var(--color-success)",
};

export default function OpsLog({ logs = [], isActive = false }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs.length]);

  return (
    <div
      className="rounded-xl overflow-hidden ops-log-container"
      style={{
        border: "1px solid var(--border-primary)",
        background: "var(--bg-secondary)",
        height: "100%",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-2.5 shrink-0"
        style={{ borderBottom: "1px solid var(--border-primary)", background: "var(--bg-tertiary)" }}
      >
        <span className="text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
          BROWSER USE — OPS LOG
        </span>
        {isActive && (
          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full animate-pulse" style={{ background: "var(--color-success)" }} />
            <span className="text-xs font-display" style={{ color: "var(--color-success)" }}>LIVE</span>
          </div>
        )}
      </div>

      {/* Log body */}
      <div className="flex-1 overflow-y-auto p-4 font-display text-xs space-y-2" style={{ lineHeight: "1.6" }}>
        {logs.length === 0 ? (
          <div className="flex items-center gap-2" style={{ color: "var(--text-muted)" }}>
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Initializing Browser Use session...</span>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {logs.map((log, i) => {
              const Icon = STEP_ICONS[log.step] || Globe;
              const color = STEP_COLORS[log.step] || "var(--text-secondary)";
              const isLast = i === logs.length - 1;

              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-start gap-2.5 ops-log-line"
                >
                  <Icon
                    className="h-3.5 w-3.5 shrink-0 mt-0.5"
                    style={{ color }}
                  />
                  <span style={{ color: isLast && isActive ? "var(--text-primary)" : "var(--text-secondary)" }}>
                    {log.message}
                  </span>
                  {isLast && isActive && log.step !== "scan_complete" && (
                    <span className="cursor-blink ml-0.5" style={{ color: "var(--accent-primary)" }}>▎</span>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
