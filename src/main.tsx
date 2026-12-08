import React from "react";
import { createRoot } from "react-dom/client";
import { StoreProvider } from "@/state/store";
import { App } from "@/App";
import { demoBridge } from "@/lib/demo";
import "@/styles.css";

if (!window.gcreation) window.gcreation = demoBridge;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </React.StrictMode>,
);
