import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followTheme, mixHex, themeTransition } from "./motion";

const root = document.documentElement;

describe("theme fade", () => {
  let css: HTMLStyleElement;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    css = document.createElement("style");
    const names = ["bg", "sidebar", "card", "border", "primary", "secondary", "accent", "success", "warning", "error", "text", "muted", "scroll"];
    const palette = (v: number) => names.map((n) => `--nex-${n}: ${v} ${v} ${v};`).join("");
    css.textContent = `:root { ${palette(0)} } :root.light { ${palette(200)} }`;
    document.head.append(css);
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    css.remove();
    root.className = "";
  });

  it("mixes colours, with or without alpha", () => {
    expect(mixHex("#000000", "#C80A64", 0.5)).toBe("#640532");
    expect(mixHex("#00000000", "#FFFFFFFF", 1)).toBe("#ffffffff");
  });

  it("moves followers exactly as far as the background on every frame", () => {
    const seen: [number, number][] = [];
    themeTransition(() => {
      root.classList.add("light");
      followTheme((p) => seen.push([Math.round(200 * p), 0]));
    });
    const bg = () => Number(root.style.getPropertyValue("--nex-bg").split(" ")[0]);
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(16);
      expect(seen.at(-1)![0]).toBe(bg());
    }
    expect(bg()).toBeGreaterThan(0);
    expect(bg()).toBeLessThan(200);
    vi.advanceTimersByTime(400);
    expect(seen.at(-1)![0]).toBe(200);
    // Nothing is left behind once it is done.
    expect(root.style.getPropertyValue("--nex-bg")).toBe("");
    expect(root.classList.contains("theme-switching")).toBe(false);
  });

  it("switches back from the colours on screen, and applies at once when idle", () => {
    themeTransition(() => root.classList.add("light"));
    vi.advanceTimersByTime(160);
    const shown = root.style.getPropertyValue("--nex-bg");
    themeTransition(() => root.classList.remove("light"));
    expect(root.style.getPropertyValue("--nex-bg")).toBe(shown);
    vi.advanceTimersByTime(1500);
    const step = vi.fn();
    followTheme(step);
    expect(step.mock.calls).toEqual([[1]]);
  });
});
