import { useEffect, useRef, useCallback } from "react";
import { usePriceWar } from "../context/PriceWarContext";

const WS_URL = "ws://localhost:8000/ws";

export function useWebSocket() {
  const { dispatch } = usePriceWar();
  const ws = useRef(null);
  const reconnectTimeout = useRef(null);

  const connect = useCallback(() => {
    ws.current = new WebSocket(WS_URL);

    ws.current.onopen = () => {
      dispatch({ type: "WS_CONNECTED" });
      if (reconnectTimeout.current) {
        clearTimeout(reconnectTimeout.current);
        reconnectTimeout.current = null;
      }
    };

    ws.current.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        switch (data.type) {
          case "scout_complete":
            dispatch({ type: "SCOUT_COMPLETE", payload: data });
            break;
          case "shield_results":
            dispatch({ type: "SHIELD_RESULTS", payload: data });
            break;
          case "shield_clean":
            dispatch({ type: "SHIELD_CLEAN", payload: data });
            break;
          case "rex_scan_progress":
            dispatch({ type: "REX_SCAN_PROGRESS", payload: data });
            break;
          case "rex_browser_frame":
            dispatch({ type: "REX_BROWSER_FRAME", payload: data });
            break;
          case "scan_complete":
            dispatch({ type: "SCAN_COMPLETE", payload: data });
            break;
          case "rex_start":
            dispatch({ type: "REX_START", payload: data });
            break;
          case "rex_progress":
            dispatch({ type: "REX_PROGRESS", payload: data });
            break;
          case "rex_done":
            dispatch({ type: "REX_DONE", payload: data });
            break;
          case "batch_started":
            dispatch({ type: "BATCH_STARTED", payload: data });
            break;
          case "batch_call_started":
            dispatch({ type: "BATCH_CALL_STARTED", payload: data });
            break;
          case "batch_call_progress":
            dispatch({ type: "BATCH_CALL_PROGRESS", payload: data });
            break;
          case "batch_call_done":
            dispatch({ type: "BATCH_CALL_DONE", payload: data });
            break;
          case "batch_complete":
            dispatch({ type: "BATCH_COMPLETE", payload: data });
            break;
          case "intel_gather_started":
            dispatch({ type: "INTEL_GATHER_STARTED", payload: data });
            break;
          case "intel_scraping":
            dispatch({ type: "INTEL_SCRAPING", payload: data });
            break;
          case "intel_questions_ready":
            dispatch({ type: "INTEL_QUESTIONS_READY", payload: data });
            break;
          case "intel_complete":
            dispatch({ type: "INTEL_COMPLETE", payload: data });
            break;
          case "rex_checkout_update":
            dispatch({ type: "CHECKOUT_UPDATE", payload: data });
            break;
          case "rex_checkout_prices":
            dispatch({ type: "CHECKOUT_PRICES", payload: data });
            break;
          case "rex_order_confirmed":
            dispatch({ type: "ORDER_CONFIRMED_TOAST", payload: data });
            break;
          case "rex_login_required":
            dispatch({ type: "REX_LOGIN_REQUIRED", payload: data });
            break;
          case "rex_login_waiting":
            dispatch({ type: "REX_LOGIN_WAITING", payload: data });
            break;
          case "rex_login_complete":
            dispatch({ type: "REX_LOGIN_COMPLETE", payload: data });
            break;

          default:
            console.warn("Unknown WS event:", data.type);
        }
      } catch (e) {
        console.error("Failed to parse WS message:", e);
      }
    };

    ws.current.onclose = () => {
      dispatch({ type: "WS_DISCONNECTED" });
      reconnectTimeout.current = setTimeout(connect, 3000);
    };

    ws.current.onerror = () => ws.current?.close();
  }, [dispatch]);

  useEffect(() => {
    connect();
    return () => {
      ws.current?.close();
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
    };
  }, [connect]);

  return ws;
}
