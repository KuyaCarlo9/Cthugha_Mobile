import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/app.css";

export function registerPwaServiceWorker(): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return;
  }
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Offline service worker registration is best-effort in dev/test contexts
      });
    });
  }
}

registerPwaServiceWorker();

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
