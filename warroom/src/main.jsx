import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { PriceWarProvider } from "./context/PriceWarContext";
import "./styles/globals.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <PriceWarProvider>
      <App />
    </PriceWarProvider>
  </React.StrictMode>
);
