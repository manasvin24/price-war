import React, { useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle, XCircle, MinusCircle, Download } from "lucide-react";

const CATEGORY_LABELS = {
  price: "Pricing",
  availability: "Availability",
  features: "Features & Amenities",
  policy: "Policies & Terms",
  contact: "Next Steps",
};

function AnswerCell({ answer, tooltip }) {
  const isNoAnswer = !answer || answer === "No answer found" || answer === "Could not parse" || answer === "Call failed" || answer === "No phone number available" || answer?.startsWith("Toll-free");
  const isError = answer === "Could not parse" || answer === "Call failed" || answer === "Error during call" || answer?.startsWith("Toll-free");

  return (
    <div
      className="flex items-start gap-1.5 text-xs group relative"
      style={{ color: isNoAnswer ? "var(--text-muted)" : "var(--text-primary)" }}
    >
      {isError ? (
        <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: "var(--color-danger)" }} />
      ) : isNoAnswer ? (
        <MinusCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: "var(--text-muted)" }} />
      ) : (
        <CheckCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: "var(--color-success)" }} />
      )}
      <span style={{ lineHeight: "1.5" }}>{isNoAnswer ? "—" : answer}</span>
      {tooltip && (
        <div
          className="absolute bottom-full left-0 mb-1 px-2 py-1 rounded text-xs opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10 max-w-xs"
          style={{ background: "var(--bg-primary)", border: "1px solid var(--border-primary)", color: "var(--text-secondary)", whiteSpace: "normal" }}
        >
          Q: {tooltip}
        </div>
      )}
    </div>
  );
}

export default function ComparisonTable({ questions, results }) {
  const [activeTranscript, setActiveTranscript] = useState(null);

  if (!results || results.length === 0) return null;

  const isCategoryMode = questions && typeof questions === "object" && !Array.isArray(questions);

  const rowEntries = isCategoryMode
    ? Object.entries(questions).map(([catKey, questionText]) => ({
        key: catKey,
        label: CATEGORY_LABELS[catKey] || catKey,
        questionText,
      }))
    : (Array.isArray(questions) ? questions : []).map((q, i) => ({
        key: String(i),
        label: q,
        questionText: q,
      }));

  function downloadCSV() {
    const headers = [isCategoryMode ? "Category" : "Question", ...results.map((r) => r.target_name)];
    const rows = rowEntries.map((row) => [
      `"${row.label.replace(/"/g, '""')}"`,
      ...results.map((r) => {
        const answer = isCategoryMode
          ? (r.answers?.[row.key] || "—")
          : (r.answers?.[row.questionText] || "—");
        return `"${answer.replace(/"/g, '""')}"`;
      }),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rex-intel-comparison.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl overflow-hidden"
      style={{ border: "1px solid var(--border-primary)", background: "var(--bg-secondary)" }}
    >
      {/* Table header */}
      <div
        className="flex items-center justify-between px-5 py-3"
        style={{ borderBottom: "1px solid var(--border-primary)", background: "var(--bg-tertiary)" }}
      >
        <span className="text-sm font-semibold font-display">Comparison</span>
        <button
          onClick={downloadCSV}
          className="flex items-center gap-1.5 text-xs rounded-lg px-3 py-1.5 transition-opacity hover:opacity-80"
          style={{ border: "1px solid var(--border-primary)", color: "var(--text-secondary)" }}
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Scrollable table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse" style={{ minWidth: `${results.length * 200 + 220}px` }}>
          <thead>
            <tr style={{ background: "var(--bg-tertiary)" }}>
              <th
                className="px-4 py-3 text-xs font-display font-semibold sticky left-0"
                style={{
                  color: "var(--text-muted)",
                  borderBottom: "1px solid var(--border-primary)",
                  background: "var(--bg-tertiary)",
                  minWidth: "200px",
                }}
              >
                {isCategoryMode ? "Category" : "Question"}
              </th>
              {results.map((r) => (
                <th
                  key={r.target_name}
                  className="px-4 py-3 text-xs font-display font-semibold"
                  style={{
                    color: "var(--accent-primary)",
                    borderBottom: "1px solid var(--border-primary)",
                    minWidth: "200px",
                  }}
                >
                  <div className="flex flex-col gap-0.5">
                    <span>{r.target_name}</span>
                    {r.phone && (
                      <span className="text-xs font-normal" style={{ color: "var(--text-muted)" }}>
                        {r.phone}
                      </span>
                    )}
                    {(r.status === "FAILED" || r.status === "NO_ANSWER" || r.status === "NO_PHONE" || r.status === "TOLL_FREE_SKIPPED") ? (
                      <span className="text-xs font-normal" style={{ color: "var(--color-danger)" }}>
                        {r.status === "NO_PHONE" ? "No Phone Found"
                          : r.status === "NO_ANSWER" ? "No Answer"
                          : r.status === "TOLL_FREE_SKIPPED" ? "Toll-free — VoIP blocked"
                          : "Call Failed"}
                      </span>
                    ) : r.transcript ? (
                      <button
                        onClick={() => setActiveTranscript(activeTranscript === r.target_name ? null : r.target_name)}
                        className="text-left text-xs font-normal hover:underline"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {activeTranscript === r.target_name ? "Hide transcript" : "View transcript"}
                      </button>
                    ) : null}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowEntries.map((row, qi) => (
              <tr
                key={row.key}
                style={{
                  background: qi % 2 === 0 ? "var(--bg-secondary)" : "var(--bg-tertiary)",
                  borderBottom: "1px solid var(--border-primary)",
                }}
              >
                <td
                  className="px-4 py-3 text-xs font-display sticky left-0"
                  style={{
                    color: "var(--text-secondary)",
                    background: qi % 2 === 0 ? "var(--bg-secondary)" : "var(--bg-tertiary)",
                    fontWeight: 500,
                    maxWidth: "220px",
                  }}
                >
                  <div>{row.label}</div>
                  {isCategoryMode && row.questionText && row.label !== row.questionText && (
                    <div className="text-xs mt-0.5 font-normal" style={{ color: "var(--text-muted)", fontStyle: "italic" }}>
                      {row.questionText}
                    </div>
                  )}
                </td>
                {results.map((r) => {
                  const answer = isCategoryMode
                    ? (r.answers?.[row.key] || "No answer found")
                    : (r.answers?.[row.questionText] || "No answer found");
                  const perBusinessQuestion = isCategoryMode
                    ? (r.questions?.[row.key] || row.questionText)
                    : null;
                  return (
                    <td key={r.target_name} className="px-4 py-3">
                      <AnswerCell answer={answer} tooltip={perBusinessQuestion} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Transcript drawer */}
      {activeTranscript && (() => {
        const r = results.find((x) => x.target_name === activeTranscript);
        return r?.transcript ? (
          <div
            className="px-5 py-4 font-display text-xs"
            style={{
              borderTop: "1px solid var(--border-primary)",
              background: "var(--bg-primary)",
              color: "var(--text-secondary)",
              maxHeight: "240px",
              overflowY: "auto",
              lineHeight: "1.6",
            }}
          >
            <div className="mb-2 font-semibold" style={{ color: "var(--accent-primary)" }}>
              Transcript — {activeTranscript}
            </div>
            <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
              {r.transcript}
            </pre>
          </div>
        ) : null;
      })()}
    </motion.div>
  );
}
