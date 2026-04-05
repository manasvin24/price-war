import React, { useRef, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Phone, PhoneCall, PhoneOff, Loader2, ChevronDown, ChevronUp } from "lucide-react";

const STATUS_CONFIG = {
  CALLING:    { label: "Calling...",  color: "var(--color-warning)",  Icon: Loader2,   spin: true  },
  COMPLETED:  { label: "Done",        color: "var(--color-success)",  Icon: PhoneCall, spin: false },
  DONE:       { label: "Done",        color: "var(--color-success)",  Icon: PhoneCall, spin: false },
  FAILED:     { label: "Failed",      color: "var(--color-danger)",   Icon: PhoneOff,  spin: false },
  NO_ANSWER:  { label: "No Answer",   color: "var(--color-danger)",   Icon: PhoneOff,  spin: false },
  VOICEMAIL:  { label: "Voicemail",   color: "var(--color-warning)",  Icon: Phone,     spin: false },
  ERROR:      { label: "Error",       color: "var(--color-danger)",   Icon: PhoneOff,  spin: false },
};

export default function CallCard({ targetName, callData, index }) {
  const { status = "CALLING", transcriptChunks = [], transcript = "", call_id } = callData || {};
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.CALLING;
  const StatusIcon = config.Icon;
  const [expanded, setExpanded] = useState(false);

  // Live feed: show chunks while calling, full transcript when done
  const liveText = transcript || transcriptChunks.join("\n");
  const feedRef = useRef(null);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [transcriptChunks.length, transcript]);

  const isDone = status !== "CALLING";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="rounded-xl overflow-hidden"
      style={{ border: `1px solid ${config.color}22`, background: "var(--bg-secondary)" }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 cursor-pointer"
        style={{ borderBottom: "1px solid var(--border-primary)" }}
        onClick={() => isDone && setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-2.5">
          <StatusIcon
            className={`h-4 w-4 ${config.spin ? "animate-spin" : ""}`}
            style={{ color: config.color }}
          />
          <span className="text-sm font-semibold">{targetName}</span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="text-xs font-display px-2 py-0.5 rounded-full"
            style={{ background: `${config.color}22`, color: config.color }}
          >
            {config.label}
          </span>
          {isDone && liveText && (
            expanded
              ? <ChevronUp className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
              : <ChevronDown className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
          )}
        </div>
      </div>

      {/* Live transcript feed */}
      <div
        ref={feedRef}
        className="px-4 py-3 font-display text-xs overflow-y-auto"
        style={{
          maxHeight: expanded ? "320px" : "140px",
          minHeight: "60px",
          color: "var(--text-secondary)",
          lineHeight: "1.6",
          transition: "max-height 0.3s ease",
        }}
      >
        {liveText ? (
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
            {liveText}
          </pre>
        ) : (
          <div className="flex items-center gap-2" style={{ color: "var(--text-muted)" }}>
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Waiting for connection...</span>
          </div>
        )}
        {status === "CALLING" && liveText && (
          <span className="animate-pulse ml-0.5">▎</span>
        )}
      </div>
    </motion.div>
  );
}
