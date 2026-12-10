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

// Make sure the window is on screen (a no-op when it already is), then start-up animations may play.
showAppWindow();
