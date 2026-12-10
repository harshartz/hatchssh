import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App";
import { isTauriRuntime } from "./lib/tauri";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// The window starts hidden (tauri.conf.json) so the empty webview never flashes on screen.
// Show it once the first frame, with the launch splash, has been painted.
if (isTauriRuntime()) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      void getCurrentWindow()
        .show()
        .catch(() => undefined);
    })
  );
}
