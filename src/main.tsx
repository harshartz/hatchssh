import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { showAppWindow } from "./lib/windowShown";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// The window starts hidden with a dark background (tauri.conf.json); show it straight away.
// Don't wait for animation frames here: a hidden webview doesn't run them.
showAppWindow();
