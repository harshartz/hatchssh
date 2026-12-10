import { flushSync } from "react-dom";

/**
 * Motion helpers shared across the UI.
 *
 * Screen changes go through the browser's View Transitions API where it exists
 * (WebKitGTK 2.46+, WebView2, recent macOS WebKit); elsewhere they apply instantly
 * and the CSS fallback animations in index.css play instead.
 */

type ViewTransition = { finished: Promise<void> };
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransition;
};

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Name shared by the clicked session card and the terminal it opens, so one morphs into the other. */
const ZOOM_NAME = "session-zoom";
/** A click on a session card only counts toward the zoom if the session opens this soon after. */
const ZOOM_WINDOW_MS = 4000;

let lastCard: { el: HTMLElement; at: number } | null = null;

/**
 * Remember the last session card (any element with `data-session-card`) the user pressed,
 * so the terminal it opens can zoom out of it. Returns a cleanup function.
 */
export function trackSessionCardClicks(): () => void {
  const onPointerDown = (e: PointerEvent) => {
    const el = e.target instanceof Element ? e.target.closest("[data-session-card]") : null;
    if (el instanceof HTMLElement) lastCard = { el, at: performance.now() };
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  return () => document.removeEventListener("pointerdown", onPointerDown, true);
}

function takeRecentCard(): HTMLElement | null {
  const card = lastCard;
  lastCard = null;
  if (!card || performance.now() - card.at > ZOOM_WINDOW_MS || !card.el.isConnected) return null;
  return card.el;
}

/**
 * Apply a React state update as an animated view transition.
 *
 * `zoomTo` is the id of the element that should grow out of the session card the
 * user just clicked (if any).
 */
export function viewTransition(update: () => void, opts: { zoomTo?: string } = {}): void {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    update();
    return;
  }

  const from = opts.zoomTo ? takeRecentCard() : null;
  if (from) from.style.viewTransitionName = ZOOM_NAME;
  let to: HTMLElement | null = null;

  const transition = doc.startViewTransition(() => {
    flushSync(update);
    if (from && opts.zoomTo) {
      from.style.viewTransitionName = "";
      to = document.getElementById(opts.zoomTo);
      if (to) to.style.viewTransitionName = ZOOM_NAME;
    }
  });
  void transition.finished.finally(() => {
    if (from) from.style.viewTransitionName = "";
    if (to) to.style.viewTransitionName = "";
  });
}
