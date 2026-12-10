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
/** Where the pointer last was, for effects that start "where you clicked". */
let lastPointer: { x: number; y: number; at: number } | null = null;

/**
 * Track the pointer: the last session card (any element with `data-session-card`) the
 * user pressed, so the terminal it opens can zoom out of it, and the last pointer
 * position. Returns a cleanup function.
 */
export function trackSessionCardClicks(): () => void {
  const onPointerDown = (e: PointerEvent) => {
    const el = e.target instanceof Element ? e.target.closest("[data-session-card]") : null;
    if (el instanceof HTMLElement) lastCard = { el, at: performance.now() };
  };
  const onPointer = (e: PointerEvent) => {
    lastPointer = { x: e.clientX, y: e.clientY, at: performance.now() };
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("pointerup", onPointer, true);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("pointerup", onPointer, true);
  };
}

/** The pointer position if it moved within `maxAgeMs`, else null. */
function recentPointer(maxAgeMs: number): { x: number; y: number } | null {
  return lastPointer && performance.now() - lastPointer.at <= maxAgeMs ? lastPointer : null;
}

/** A small "Copied" label that floats up from the pointer and fades. Plain DOM: it outlives any React tree. */
export function flashCopied(label = "Copied"): void {
  if (prefersReducedMotion()) return;
  const at = recentPointer(1500) ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const pill = document.createElement("div");
  pill.className = "copied-pill";
  pill.textContent = label;
  pill.setAttribute("aria-hidden", "true");
  pill.style.left = `${at.x}px`;
  pill.style.top = `${at.y}px`;
  pill.addEventListener("animationend", () => pill.remove());
  document.body.appendChild(pill);
  // Safety net if the animation never runs (e.g. the window is hidden).
  window.setTimeout(() => pill.remove(), 1500);
}

/**
 * Switch the theme with a circle that spreads out from where the user clicked
 * (or the top-right corner, where the theme button lives, for keyboard use).
 */
export function themeTransition(update: () => void): void {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    update();
    return;
  }
  const at = recentPointer(1500) ?? { x: window.innerWidth - 40, y: 20 };
  const radius = Math.hypot(Math.max(at.x, window.innerWidth - at.x), Math.max(at.y, window.innerHeight - at.y));
  const root = document.documentElement;
  // Snapshot the whole window as one piece so the circle reveals everything at once.
  root.classList.add("theme-transition");
  const transition = doc.startViewTransition(() => flushSync(update)) as ViewTransition & { ready: Promise<void> };
  void transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${at.x}px ${at.y}px)`, `circle(${radius}px at ${at.x}px ${at.y}px)`] },
        { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    })
    .catch(() => undefined);
  void transition.finished.finally(() => root.classList.remove("theme-transition"));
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
