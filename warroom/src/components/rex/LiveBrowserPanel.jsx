import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Monitor, Globe, ChevronRight, Maximize2, X } from "lucide-react";

/**
 * LiveBrowserPanel — real-time CCTV-style feed of Browser Use screenshots.
 * Each frame is a compressed JPEG sent over WebSocket as a data URI.
 */
export default function LiveBrowserPanel({ frames = [], isActive = false }) {
  const [selectedIdx, setSelectedIdx] = useState(null);
  const [flash, setFlash] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const prevLen = useRef(0);
  const filmRef = useRef(null);

  // Flash + auto-advance to latest frame when new one arrives
  useEffect(() => {
    if (frames.length > prevLen.current) {
      prevLen.current = frames.length;
      setSelectedIdx(null);   // always jump to latest
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
      // Scroll filmstrip to end
      if (filmRef.current) {
        filmRef.current.scrollLeft = filmRef.current.scrollWidth;
      }
    }
  }, [frames.length]);

  const displayFrame = selectedIdx !== null ? frames[selectedIdx] : frames[frames.length - 1];
  const stepNum = displayFrame?.step ?? 0;
  const totalSteps = frames.length;

  return (
    <>
      <div
        className="hud-panel rounded-xl overflow-hidden flex flex-col"
        style={{
          background: "var(--bg-primary)",
          border: isActive ? "1px solid rgba(255,92,0,0.25)" : "1px solid var(--border-primary)",
          boxShadow: isActive ? "var(--glow-green)" : "none",
          transition: "box-shadow 0.4s, border-color 0.4s",
        }}
      >
        {/* Corner brackets */}
        <span className="c-tl" style={{ "--corner-color": isActive ? "var(--accent-primary)" : "#C84BEA" }} />
        <span className="c-tr" style={{ "--corner-color": isActive ? "var(--accent-primary)" : "#C84BEA" }} />
        <span className="c-bl" style={{ "--corner-color": isActive ? "var(--accent-primary)" : "#C84BEA" }} />
        <span className="c-br" style={{ "--corner-color": isActive ? "var(--accent-primary)" : "#C84BEA" }} />

        {/* ── Header ── */}
        <div
          className="flex items-center justify-between px-3 py-2 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--border-primary)", background: "rgba(0,0,0,0.3)" }}
        >
          <div className="flex items-center gap-2">
            <div
              className="flex items-center justify-center rounded p-1"
              style={{ background: "rgba(200,75,234,0.1)", border: "1px solid rgba(200,75,234,0.2)" }}
            >
              <Monitor className="h-3 w-3" style={{ color: "#C84BEA" }} />
            </div>
            <span className="text-xs font-display tracking-widest uppercase" style={{ color: "var(--text-muted)" }}>
              LIVE BROWSER FEED
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Step counter */}
            {totalSteps > 0 && (
              <span className="text-xs font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>
                STEP{" "}
                <span style={{ color: "#C84BEA" }}>
                  {String(stepNum).padStart(2, "0")}
                </span>
                /{String(totalSteps).padStart(2, "0")}
              </span>
            )}

            {/* REC dot */}
            {isActive && (
              <div className="flex items-center gap-1.5">
                <motion.div
                  className="w-2 h-2 rounded-full"
                  style={{ background: "#E8366B" }}
                  animate={{ opacity: [1, 0.2, 1] }}
                  transition={{ duration: 1, repeat: Infinity }}
                />
                <span className="text-xs font-mono font-bold" style={{ color: "#E8366B" }}>
                  REC
                </span>
              </div>
            )}

            {/* Expand button */}
            {displayFrame && (
              <button
                onClick={() => setExpanded(true)}
                className="p-1 rounded transition-colors"
                style={{ color: "var(--text-muted)" }}
                title="Fullscreen"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* ── Main Viewport ── */}
        <div
          className="relative flex-1 overflow-hidden"
          style={{ background: "#000", aspectRatio: "16/9", minHeight: 160 }}
        >
          {/* Scanlines overlay */}
          <div
            className="absolute inset-0 pointer-events-none z-10"
            style={{
              background: "repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(0,0,0,0.07) 3px, rgba(0,0,0,0.07) 4px)",
            }}
          />

          {/* CRT vignette */}
          <div
            className="absolute inset-0 pointer-events-none z-10"
            style={{
              background: "radial-gradient(ellipse at center, transparent 60%, rgba(0,0,0,0.5) 100%)",
            }}
          />

          {/* Flash overlay */}
          <AnimatePresence>
            {flash && (
              <motion.div
                key="flash"
                className="absolute inset-0 z-20 pointer-events-none"
                initial={{ opacity: 0.4 }}
                animate={{ opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                style={{ background: "var(--accent-primary)" }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {displayFrame ? (
              <motion.img
                key={displayFrame.step + displayFrame.timestamp}
                src={displayFrame.screenshot}
                alt={`Browser step ${displayFrame.step}`}
                className="w-full h-full"
                style={{ objectFit: "cover", display: "block" }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              />
            ) : (
              <IdleViewport isActive={isActive} />
            )}
          </AnimatePresence>
        </div>

        {/* ── URL bar ── */}
        <div
          className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
          style={{ background: "rgba(0,0,0,0.5)", borderTop: "1px solid var(--border-primary)" }}
        >
          <Globe className="h-3 w-3 flex-shrink-0" style={{ color: "var(--text-muted)" }} />
          <span
            className="text-xs font-mono truncate flex-1"
            style={{ color: displayFrame ? "#C84BEA" : "var(--text-muted)" }}
          >
            {displayFrame?.url || "about:blank"}
          </span>
        </div>

        {/* ── Action text ── */}
        <div
          className="flex items-start gap-2 px-3 py-2 flex-shrink-0"
          style={{ background: "rgba(0,0,0,0.3)", borderTop: "1px solid rgba(255,255,255,0.04)", minHeight: 36 }}
        >
          <ChevronRight className="h-3 w-3 flex-shrink-0 mt-0.5" style={{ color: "var(--accent-primary)" }} />
          <AnimatePresence mode="wait">
            <motion.span
              key={displayFrame?.action}
              className="text-xs font-mono leading-relaxed"
              style={{ color: displayFrame?.action ? "var(--text-secondary)" : "var(--text-muted)" }}
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              {displayFrame?.action || (isActive ? "Waiting for next action..." : "No active session")}
            </motion.span>
          </AnimatePresence>
          {isActive && !displayFrame?.action && (
            <span className="cursor-blink text-xs font-mono" style={{ color: "var(--accent-primary)" }}>▮</span>
          )}
        </div>

        {/* ── Filmstrip ── */}
        {frames.length > 0 && (
          <div
            ref={filmRef}
            className="flex gap-1.5 px-3 pb-3 pt-2 overflow-x-auto flex-shrink-0"
            style={{ borderTop: "1px solid var(--border-primary)", background: "rgba(0,0,0,0.4)", scrollbarWidth: "none" }}
          >
            {frames.map((f, i) => {
              const isSelected = selectedIdx !== null ? selectedIdx === i : i === frames.length - 1;
              return (
                <button
                  key={f.step + i}
                  onClick={() => setSelectedIdx(isSelected && selectedIdx !== null ? null : i)}
                  className="flex-shrink-0 rounded overflow-hidden relative transition-all"
                  style={{
                    width: 52,
                    height: 34,
                    border: `1.5px solid ${isSelected ? "var(--accent-primary)" : "rgba(255,255,255,0.08)"}`,
                    boxShadow: isSelected ? "var(--glow-green)" : "none",
                    opacity: isSelected ? 1 : 0.55,
                    transition: "opacity 0.15s, border-color 0.15s",
                  }}
                  title={`Step ${f.step}: ${f.url}`}
                >
                  <img
                    src={f.screenshot}
                    alt={`Step ${f.step}`}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                  <div
                    className="absolute bottom-0 left-0 right-0 text-center"
                    style={{ background: "rgba(0,0,0,0.6)", fontSize: "calc(8px + var(--font-bump))", color: isSelected ? "var(--accent-primary)" : "#666", fontFamily: "monospace", lineHeight: "calc(14px + var(--font-bump))" }}
                  >
                    {f.step}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Fullscreen Modal ── */}
      <AnimatePresence>
        {expanded && displayFrame && (
          <motion.div
            key="fullscreen"
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
            style={{ background: "rgba(0,0,0,0.92)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setExpanded(false)}
          >
            <div className="absolute top-4 right-4 z-10">
              <button
                onClick={() => setExpanded(false)}
                className="flex items-center justify-center w-9 h-9 rounded-full"
                style={{ background: "rgba(255,255,255,0.08)", color: "#fff" }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-w-5xl w-full px-6" onClick={(e) => e.stopPropagation()}>
              {/* Scanlines on fullscreen too */}
              <div className="relative rounded-xl overflow-hidden"
                   style={{ border: "1px solid rgba(255,92,0,0.3)", boxShadow: "var(--glow-green)" }}>
                <div
                  className="absolute inset-0 pointer-events-none z-10"
                  style={{ background: "repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(0,0,0,0.05) 3px, rgba(0,0,0,0.05) 4px)" }}
                />
                <img
                  src={displayFrame.screenshot}
                  alt="Browser fullscreen"
                  className="w-full"
                  style={{ display: "block" }}
                />
              </div>
              <div className="mt-3 flex items-center gap-3">
                <Globe className="h-4 w-4 flex-shrink-0" style={{ color: "#C84BEA" }} />
                <span className="text-sm font-mono" style={{ color: "#C84BEA" }}>{displayFrame.url}</span>
                <span className="ml-auto text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                  STEP {String(displayFrame.step).padStart(2, "0")}
                </span>
              </div>
              {displayFrame.action && (
                <div className="mt-2 flex items-center gap-2">
                  <ChevronRight className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
                  <span className="text-sm font-mono" style={{ color: "var(--text-secondary)" }}>{displayFrame.action}</span>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function IdleViewport({ isActive }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
      {/* Pulsing circles */}
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          className="absolute rounded-full border"
          style={{
            width: 40 + i * 30,
            height: 40 + i * 30,
            borderColor: "rgba(200,75,234,0.12)",
          }}
          animate={{ opacity: [0.3, 0.7, 0.3], scale: [0.95, 1.05, 0.95] }}
          transition={{ duration: 2.5, delay: i * 0.5, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}

      <motion.div
        animate={{ opacity: [0.4, 1, 0.4] }}
        transition={{ duration: 2, repeat: Infinity }}
        className="relative z-10"
      >
        <Monitor className="h-8 w-8" style={{ color: "#C84BEA", opacity: 0.6 }} />
      </motion.div>

      <span
        className="relative z-10 text-xs font-display tracking-widest uppercase"
        style={{ color: "rgba(200,75,234,0.5)" }}
      >
        {isActive ? "INITIALIZING..." : "AWAITING FEED"}
      </span>

      {isActive && (
        <div className="flex gap-1 relative z-10 mt-1">
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              className="w-1 h-1 rounded-full"
              style={{ background: "#C84BEA" }}
              animate={{ opacity: [0.2, 1, 0.2] }}
              transition={{ duration: 0.8, delay: i * 0.2, repeat: Infinity }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
