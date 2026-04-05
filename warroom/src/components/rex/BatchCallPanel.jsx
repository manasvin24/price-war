import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Phone, Plus, Trash2, Loader2, ChevronRight, LayoutGrid, Table2 } from "lucide-react";
import { usePriceWar } from "../../context/PriceWarContext";
import CallCard from "./CallCard";
import ComparisonTable from "./ComparisonTable";

const API_URL = "http://localhost:8000";

const DEFAULT_QUESTIONS = [
  "What is the monthly rent / price?",
  "What is included (utilities, amenities)?",
  "Is it currently available?",
];

function TargetRow({ target, index, onChange, onRemove, canRemove }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="text-xs font-display w-5 text-center shrink-0"
        style={{ color: "var(--text-muted)" }}
      >
        {index + 1}
      </span>
      <input
        type="text"
        placeholder="Name (e.g. Sunset Apts)"
        value={target.name}
        onChange={(e) => onChange(index, "name", e.target.value)}
        className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
        style={{
          background: "var(--bg-tertiary)",
          border: "1px solid var(--border-primary)",
          color: "var(--text-primary)",
        }}
      />
      <input
        type="tel"
        placeholder="+1 555 000 0000"
        value={target.phone}
        onChange={(e) => onChange(index, "phone", e.target.value)}
        className="w-40 rounded-lg px-3 py-2 text-sm focus:outline-none"
        style={{
          background: "var(--bg-tertiary)",
          border: "1px solid var(--border-primary)",
          color: "var(--text-primary)",
        }}
      />
      {canRemove && (
        <button
          onClick={() => onRemove(index)}
          className="rounded-lg p-2 transition-opacity hover:opacity-70"
          style={{ color: "var(--color-danger)" }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export default function BatchCallPanel() {
  const { state } = usePriceWar();
  const { batchStatus, batchCallMap, batchTargets, batchQuestions, batchItem, batchComplete } = state;

  // Form state
  const [item, setItem] = useState("");
  const [questions, setQuestions] = useState([...DEFAULT_QUESTIONS]);
  const [targets, setTargets] = useState([
    { name: "", phone: "" },
    { name: "", phone: "" },
  ]);
  const [userName, setUserName] = useState("");
  const [userPhone, setUserPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState("calls"); // "calls" | "table"

  // Counts
  const doneCount = Object.values(batchCallMap).filter(
    (c) => c.status !== "CALLING"
  ).length;
  const totalCount = batchTargets.length;

  function addTarget() {
    setTargets((t) => [...t, { name: "", phone: "" }]);
  }

  function removeTarget(i) {
    setTargets((t) => t.filter((_, idx) => idx !== i));
  }

  function updateTarget(i, field, val) {
    setTargets((t) => t.map((row, idx) => idx === i ? { ...row, [field]: val } : row));
  }

  function updateQuestion(i, val) {
    setQuestions((q) => q.map((old, idx) => idx === i ? val : old));
  }

  function addQuestion() {
    setQuestions((q) => [...q, ""]);
  }

  function removeQuestion(i) {
    setQuestions((q) => q.filter((_, idx) => idx !== i));
  }

  async function handleStart() {
    const validTargets = targets.filter((t) => t.name.trim() && t.phone.trim());
    const validQuestions = questions.filter((q) => q.trim());
    if (!item.trim() || validTargets.length === 0 || validQuestions.length === 0) return;

    setLoading(true);
    try {
      await fetch(`${API_URL}/rex/batch-calls`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item: item.trim(),
          questions: validQuestions,
          targets: validTargets,
          user_name: userName.trim() || "our customer",
          user_phone: userPhone.trim(),
        }),
      });
      setView("calls");
    } catch (err) {
      console.error("Batch call request failed:", err);
    }
    setLoading(false);
  }

  const isRunning = batchStatus === "running";
  const isDone = batchStatus === "done";
  const showActivePanel = isRunning || isDone;

  return (
    <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border-primary)" }}>
      {/* Panel header */}
      <div
        className="flex items-center justify-between px-5 py-4"
        style={{ background: "var(--bg-secondary)", borderBottom: "1px solid var(--border-primary)" }}
      >
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-display" style={{ color: "var(--text-muted)" }}>
            <Phone className="h-3.5 w-3.5" />
            Rex — Parallel Intelligence Calls
          </div>
          <h2 className="mt-0.5 text-lg font-bold">
            {showActivePanel
              ? isRunning
                ? `Calling ${totalCount} targets simultaneously...`
                : `${batchItem} — all calls complete`
              : "Call multiple places at once, get answers side by side"}
          </h2>
        </div>

        {showActivePanel && isDone && (
          <div className="flex items-center gap-1 rounded-lg p-1" style={{ background: "var(--bg-tertiary)" }}>
            <button
              onClick={() => setView("calls")}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-display transition-colors"
              style={{
                background: view === "calls" ? "var(--accent-primary)" : "transparent",
                color: view === "calls" ? "#fff" : "var(--text-muted)",
              }}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Calls
            </button>
            <button
              onClick={() => setView("table")}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-display transition-colors"
              style={{
                background: view === "table" ? "var(--accent-primary)" : "transparent",
                color: view === "table" ? "#fff" : "var(--text-muted)",
              }}
            >
              <Table2 className="h-3.5 w-3.5" />
              Compare
            </button>
          </div>
        )}
      </div>

      <div className="p-5" style={{ background: "var(--bg-primary)" }}>
        <AnimatePresence mode="wait">
          {/* ── ACTIVE CALLS VIEW ── */}
          {showActivePanel && view === "calls" && (
            <motion.div
              key="calls"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {/* Progress bar */}
              {isRunning && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-display" style={{ color: "var(--text-muted)" }}>
                      {doneCount} / {totalCount} calls complete
                    </span>
                    <span className="text-xs font-display" style={{ color: "var(--accent-primary)" }}>
                      {batchItem}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--bg-tertiary)" }}>
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: "var(--accent-primary)" }}
                      animate={{ width: totalCount ? `${(doneCount / totalCount) * 100}%` : "0%" }}
                      transition={{ type: "spring", stiffness: 60 }}
                    />
                  </div>
                </div>
              )}

              {/* Call cards grid */}
              <div
                className="grid gap-3"
                style={{
                  gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
                }}
              >
                {batchTargets.map((t, i) => (
                  <CallCard
                    key={t.name}
                    targetName={t.name}
                    callData={batchCallMap[t.name]}
                    index={i}
                  />
                ))}
              </div>

              {/* New batch button when done */}
              {isDone && (
                <button
                  onClick={() => {
                    setItem("");
                    setQuestions([...DEFAULT_QUESTIONS]);
                    setTargets([{ name: "", phone: "" }, { name: "", phone: "" }]);
                  }}
                  className="mt-4 text-xs font-display"
                  style={{ color: "var(--text-muted)" }}
                >
                  + Start a new batch
                </button>
              )}
            </motion.div>
          )}

          {/* ── COMPARISON TABLE VIEW ── */}
          {showActivePanel && view === "table" && batchComplete && (
            <motion.div key="table" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <ComparisonTable
                questions={batchComplete.questions}
                results={batchComplete.results}
              />
            </motion.div>
          )}

          {/* ── FORM VIEW ── */}
          {!showActivePanel && (
            <motion.div
              key="form"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              {/* What are you asking about */}
              <div>
                <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
                  What are you asking about?
                </label>
                <input
                  type="text"
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  placeholder="e.g. 2BR/2BA apartment, Sony WH-1000XM5, catering for 50 people..."
                  className="w-full rounded-lg px-3 py-2.5 text-sm focus:outline-none"
                  style={{
                    background: "var(--bg-secondary)",
                    border: "1px solid var(--border-primary)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div className="grid gap-6" style={{ gridTemplateColumns: "1fr 1fr" }}>
                {/* Questions */}
                <div>
                  <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
                    Questions to ask
                  </label>
                  <div className="space-y-2">
                    {questions.map((q, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-xs font-display w-4 shrink-0 text-right" style={{ color: "var(--text-muted)" }}>
                          {i + 1}.
                        </span>
                        <input
                          type="text"
                          value={q}
                          onChange={(e) => updateQuestion(i, e.target.value)}
                          placeholder="Ask anything..."
                          className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                          style={{
                            background: "var(--bg-secondary)",
                            border: "1px solid var(--border-primary)",
                            color: "var(--text-primary)",
                          }}
                        />
                        {questions.length > 1 && (
                          <button onClick={() => removeQuestion(i)} style={{ color: "var(--color-danger)" }}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      onClick={addQuestion}
                      className="flex items-center gap-1.5 text-xs font-display mt-1 transition-opacity hover:opacity-70"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add question
                    </button>
                  </div>
                </div>

                {/* Your details (callback info) */}
                <div>
                  <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
                    Your details (for callbacks)
                  </label>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="Your name"
                      className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-primary)",
                        color: "var(--text-primary)",
                      }}
                    />
                    <input
                      type="tel"
                      value={userPhone}
                      onChange={(e) => setUserPhone(e.target.value)}
                      placeholder="Your phone number"
                      className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-primary)",
                        color: "var(--text-primary)",
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Targets */}
              <div>
                <label className="mb-1.5 block text-xs font-display font-semibold" style={{ color: "var(--text-muted)" }}>
                  Who to call
                </label>
                <div className="space-y-2">
                  {targets.map((t, i) => (
                    <TargetRow
                      key={i}
                      target={t}
                      index={i}
                      onChange={updateTarget}
                      onRemove={removeTarget}
                      canRemove={targets.length > 1}
                    />
                  ))}
                  <button
                    onClick={addTarget}
                    className="flex items-center gap-1.5 text-xs font-display mt-1 transition-opacity hover:opacity-70"
                    style={{ color: "var(--accent-primary)" }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add another target
                  </button>
                </div>
              </div>

              {/* Start button */}
              <button
                onClick={handleStart}
                disabled={
                  loading ||
                  !item.trim() ||
                  targets.filter((t) => t.name && t.phone).length === 0 ||
                  questions.filter((q) => q.trim()).length === 0
                }
                className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                style={{ background: "var(--accent-primary)" }}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Starting calls...
                  </>
                ) : (
                  <>
                    <Phone className="h-4 w-4" />
                    Start {targets.filter((t) => t.name && t.phone).length} simultaneous calls
                    <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
