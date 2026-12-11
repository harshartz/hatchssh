import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { showAppWindow } from "./lib/windowShown";
import "./index.css";

// Apply the saved theme before the first render, so a light-theme user doesn't see a dark frame first.
try {
  if (localStorage.getItem("nexssh.theme") === "light") {
    document.documentElement.classList.replace("dark", "light");
  }
} catch {
  // Storage unavailable: keep the default dark theme until settings load.
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Make sure the window is on screen (a no-op when it already is), then start-up animations may play.
showAppWindow();
