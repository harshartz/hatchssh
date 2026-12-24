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

const THEME_FADE_MS = 300;
/** The palette in index.css; every colour in the interface comes from these. */
const THEME_VARS = [
  "bg", "sidebar", "card", "border", "primary", "secondary", "accent",
  "success", "warning", "error", "text", "muted", "scroll",
].map((name) => `--nex-${name}`);

/** Called with how far the fade is, from 0 (old theme) to 1 (new theme). */
type ThemeStep = (progress: number) => void;
let themeFade: { steps: Set<ThemeStep>; stop: () => void } | null = null;

const mix = (from: number, to: number, progress: number) => Math.round(from + (to - from) * progress);

/** The colour `progress` of the way between two #RRGGBB (or two #RRGGBBAA) colours. */
export function mixHex(from: string, to: string, progress: number): string {
  let out = "#";
  for (let i = 1; i < to.length; i += 2) {
    const channel = mix(parseInt(from.slice(i, i + 2), 16), parseInt(to.slice(i, i + 2), 16), progress);
    out += channel.toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * For colours CSS can't reach (the terminal's): run `step` in time with the theme
 * fade, or once with 1 when nothing is fading. Returns a function that stops it.
 */
export function followTheme(step: ThemeStep): () => void {
  const fade = themeFade;
  step(fade ? 0 : 1);
  fade?.steps.add(step);
  return () => void fade?.steps.delete(step);
}

/**
 * Switch the theme with a soft colour fade. One clock moves every colour: on each
 * frame the palette and everything in `followTheme` are the same share of the way
 * to the new theme, so backgrounds and text (the terminal's too) change together.
 */
export function themeTransition(update: () => void): void {
  const root = document.documentElement;
  const palette = () => {
    const style = getComputedStyle(root);
    return THEME_VARS.map((name) => style.getPropertyValue(name).trim().split(/\s+/).map(Number));
  };
  // Mid-fade this is what is on screen now, so switching back quickly doesn't jump.
  const from = palette();
  themeFade?.stop();
  if (prefersReducedMotion()) {
    update();
    return;
  }

  const steps = new Set<ThemeStep>();
  let frame = 0;
  let timer: number | undefined;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    for (const name of THEME_VARS) root.style.removeProperty(name);
    root.classList.remove("theme-switching");
    themeFade = null;
  };
  themeFade = { steps, stop };
  root.classList.add("theme-switching");
  flushSync(update);
  const to = palette();

  const show = (progress: number) => {
    THEME_VARS.forEach((name, i) => {
      root.style.setProperty(name, to[i].map((v, c) => mix(from[i][c] ?? v, v, progress)).join(" "));
    });
    for (const step of steps) step(progress);
  };
  const finish = () => {
    show(1);
    stop();
  };
  show(0);
  let start: number | undefined;
  const tick = (now: number) => {
    start ??= now;
    const t = Math.min(1, (now - start) / THEME_FADE_MS);
    if (t === 1) return finish();
    show(t * t * (3 - 2 * t));
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  // Frames stop while the window is hidden; finish anyway.
  timer = window.setTimeout(finish, THEME_FADE_MS + 700);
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
