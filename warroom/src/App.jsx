import React, { useEffect, Suspense } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2 } from "lucide-react";
import { useWebSocket } from "./hooks/useWebSocket";
import { usePriceWar } from "./context/PriceWarContext";
import Header from "./components/layout/Header";
import ActivityTicker from "./components/layout/ActivityTicker";
import AgentSidebar from "./components/layout/AgentSidebar";
import UnifiedRexPanel from "./components/rex/UnifiedRexPanel";

// Lazy-load 3D components (separate chunks, non-blocking)
const SceneBackground = React.lazy(() =>
  import("./components/3d/SceneBackground")
);
const RexBot = React.lazy(() => import("./components/3d/RexBot"));

// Error boundary so a 3D WebGL crash never kills the whole app
class ThreeBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    if (this.state.crashed) return null; // silently hide on crash
    return this.props.children;
  }
}

function ConfirmedToast({ toast, onDismiss }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 6000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  const retailer = (toast.retailer || "").replace(".com", "").replace(".co.uk", "");
  const price = toast.price != null ? `$${Number(toast.price).toFixed(2)}` : "";

  return (
    <motion.div
      initial={{ opacity: 0, y: -20, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -16, scale: 0.95 }}
      transition={{ type: "spring", stiffness: 340, damping: 28 }}
      onClick={onDismiss}
      style={{
        position: "fixed", top: 20, left: "50%", transform: "translateX(-50%)",
        zIndex: 9999, cursor: "pointer", minWidth: 320, maxWidth: 480,
        background: "#fff", border: "1px solid #e7e7e7", borderRadius: 6,
        boxShadow: "0 4px 24px rgba(0,0,0,0.13)", padding: "14px 20px",
        display: "flex", alignItems: "center", gap: 14,
      }}
    >
      <CheckCircle2 style={{ color: "#007600", flexShrink: 0, width: 24, height: 24 }} />
      <div>
        <div style={{ fontSize: "calc(14px + var(--font-bump))", fontWeight: 700, color: "#111", marginBottom: 2 }}>
          Order confirmed — Rex is placing it now
        </div>
        <div style={{ fontSize: "calc(13px + var(--font-bump))", color: "#555" }}>
          {[toast.product_name, retailer && `at ${retailer}`, price].filter(Boolean).join(" · ")}
        </div>
      </div>
    </motion.div>
  );
}

export default function App() {
  useWebSocket();
  const { state, dispatch } = usePriceWar();
  const { rexStatus, orderConfirmedToast } = state;
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const product = params.get("product");
    const price = params.get("price");
    const retailer = params.get("retailer");

    if (product) dispatch({ type: "SET_FOCUSED_PRODUCT", payload: product });

    // Only re-trigger a scan if we don't already have cached results for
    // the same product (avoids a redundant Firecrawl round-trip).
    const cached = state.scoutData;
    const alreadyHaveData = cached && cached.prices?.length > 0 &&
      product && cached.product_name?.toLowerCase().includes(product.split(" ")[0]?.toLowerCase());

    if (product && price && retailer && !alreadyHaveData) {
      fetch("http://localhost:8000/scout/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer pw-ext-static-key-2025",
        },
        body: JSON.stringify({
          product_name: product,
          current_price: parseFloat(price),
          retailer,
        }),
      }).catch(() => {});
    }

    // Clean the URL bar after reading params
    if (window.location.search) {
      const clean = new URL(window.location.href);
      clean.search = "";
      window.history.replaceState({}, "", clean.toString());
    }
  }, [dispatch]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-screen relative" style={{ background: "transparent", color: "var(--text-primary)" }}>

      {/* ── Confirmation toast ── */}
      <AnimatePresence>
        {orderConfirmedToast && (
          <ConfirmedToast
            toast={orderConfirmedToast}
            onDismiss={() => dispatch({ type: "DISMISS_CONFIRMED_TOAST" })}
          />
        )}
      </AnimatePresence>

      {/* ── Ambient edge glow when mission active ── */}
      <AnimatePresence>
        {rexStatus === "active" && (
          <motion.div
            key="edge-glow"
            className="mission-edge-glow"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2 }}
          />
        )}
      </AnimatePresence>

      {/* ── Layer 0: 3D immersive background ── */}
      <ThreeBoundary>
        <Suspense fallback={null}>
          <SceneBackground rexStatus={rexStatus} />
        </Suspense>
      </ThreeBoundary>

      {/* ── Layer 1: Radial color depth overlays ── */}
      <div className="bg-radial" />
      <div className="grain-overlay" />

      {/* ── Layer 2: Full UI ── */}
      <div className="relative" style={{ zIndex: 10 }}>
        <Header />
        <ActivityTicker />
        <main className="mx-auto max-w-[1440px] px-6 pb-10 pt-5">
          <div className="flex gap-5 items-start">
            <AgentSidebar />
            <div className="flex-1 min-w-0">
              <UnifiedRexPanel />
            </div>
          </div>
        </main>
      </div>

      {/* ── Layer 3: Rex 3D companion (bottom-right) ── */}
      <ThreeBoundary>
        <Suspense fallback={null}>
          <RexBot />
        </Suspense>
      </ThreeBoundary>

    </div>
  );
}
