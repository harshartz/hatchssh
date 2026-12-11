import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/layout/Logo";
import { prefersReducedMotion } from "@/lib/motion";
import { whenWindowShown } from "@/lib/windowShown";

/** The whole splash, including its fade-out (see `.launch-splash` in index.css). */
const TOTAL_MS = 2500;
/** Dots fly in over this long (each with a small random delay). */
const FLY_MS = 900;
/** Links between dots fade in from here. */
const LINK_FROM_MS = 500;
/** Dots and links fade out from here, as the drawn logo lights up. */
const DOTS_FADE_FROM_MS = 1150;
const DOTS_FADE_MS = 350;

/**
 * Startup moment: glowing dots fly in from the edges and link up into the
 * Hatch logo, the logo lights up, then everything fades into the app (and the
 * home screen's network background).
 *
 * Removed by a timer, so the splash goes away on time even if an animation
 * never runs. It never blocks input (pointer-events: none) and is skipped
 * under reduced motion.
 */
export function LaunchSplash() {
  const [show, setShow] = useState(() => !prefersReducedMotion());
  // The animation waits until the window is actually on screen.
  const [playing, setPlaying] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    void whenWindowShown().then(() => {
      if (!cancelled) setPlaying(true);
    });
    return () => {
      cancelled = true;
    };
  }, [show]);

  useEffect(() => {
    if (!show || !playing) return;
    const timer = window.setTimeout(() => setShow(false), TOTAL_MS);
    const canvas = canvasRef.current;
    const logo = logoRef.current;
    const stop = canvas && logo ? flyIntoLogo(canvas, logo) : undefined;
    return () => {
      window.clearTimeout(timer);
      stop?.();
    };
  }, [show, playing]);

  if (!show) return null;
  return (
    <div
      className={`launch-splash ${playing ? "is-playing" : ""} pointer-events-none fixed inset-0 z-[150] flex items-center justify-center bg-nex-bg`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div ref={logoRef} className="launch-splash-logo relative">
        <Logo className="h-24 w-24" />
      </div>
    </div>
  );
}

/** Points along the logo's shapes, in the Logo SVG's own coordinates (see Logo.tsx). */
function logoPoints(): [number, number][] {
  const pts: [number, number][] = [];
  // Body outline: x 128–384, y 176–384.
  const per = 2 * (256 + 208);
  for (let i = 0; i < 18; i++) {
    const d = (i / 18) * per;
    if (d < 256) pts.push([128 + d, 176]);
    else if (d < 464) pts.push([384, 176 + d - 256]);
    else if (d < 720) pts.push([384 - (d - 464), 384]);
    else pts.push([128, 384 - (d - 720)]);
  }
  // Lid, tilted -13° about (130, 166).
  const rad = (-13 * Math.PI) / 180;
  for (let i = 0; i < 6; i++) {
    const dx = 110 + i * 57.6 - 130;
    pts.push([130 + dx * Math.cos(rad), 166 + dx * Math.sin(rad)]);
  }
  // Prompt chevron and cursor.
  pts.push([194, 244], [217, 263], [240, 282], [217, 301], [194, 320], [262, 320], [290, 320], [318, 320]);
  // The Logo's inner group is shifted down by 8.
  return pts.map(([x, y]) => [x, y + 8]);
}

/** A theme colour ("88 101 242") as "88,101,242" for rgba(). */
function themeColor(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? v.split(/\s+/).join(",") : fallback;
}

/** Animate dots from the window's edges onto the logo. Returns a stop function. */
function flyIntoLogo(canvas: HTMLCanvasElement, logo: HTMLElement): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => undefined;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let W = 0;
  let H = 0;
  // Re-measured every frame: the window may still be maximizing as the splash starts.
  const measure = () => {
    if (canvas.clientWidth === W && canvas.clientHeight === H) return;
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  measure();

  // Map logo coordinates (viewBox 85 78 340 340) onto where the logo sits on screen.
  let box = logo.getBoundingClientRect();
  let scale = box.width / 340;
  const toScreen = ([x, y]: [number, number]): [number, number] => [
    box.left + (x - 85) * scale,
    box.top + (y - 78) * scale,
  ];

  const primary = themeColor("--nex-primary", "88,101,242");
  const accent = themeColor("--nex-accent", "0,194,255");
  const points = logoPoints();
  // Start positions are fractions of the window, so a resize keeps them at the edges.
  const dots = points.map((p, i) => {
    const angle = (i / points.length) * Math.PI * 2 + Math.random() * 0.4;
    return { p, ax: Math.cos(angle), ay: Math.sin(angle), delay: Math.random() * 220 };
  });
  const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
  const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

  const start = performance.now();
  let frame = 0;
  const draw = (now: number) => {
    const t = now - start;
    measure();
    box = logo.getBoundingClientRect();
    scale = box.width / 340;
    const reach = Math.max(W, H) * 0.75;
    const linkDistance = 46 * scale * 3.2;
    ctx.clearRect(0, 0, W, H);
    const fade = t < DOTS_FADE_FROM_MS ? 1 : clamp01(1 - (t - DOTS_FADE_FROM_MS) / DOTS_FADE_MS);
    const link = clamp01((t - LINK_FROM_MS) / 400);
    const pos = dots.map((d) => {
      const k = easeOut(clamp01((t - d.delay) / FLY_MS));
      const [tx, ty] = toScreen(d.p);
      const sx = W / 2 + d.ax * reach;
      const sy = H / 2 + d.ay * reach;
      return [sx + (tx - sx) * k, sy + (ty - sy) * k] as const;
    });
    ctx.lineWidth = 1;
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const dist = Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]);
        if (dist >= linkDistance) continue;
        ctx.strokeStyle = `rgba(${primary},${0.5 * link * fade * (1 - dist / linkDistance)})`;
        ctx.beginPath();
        ctx.moveTo(pos[i][0], pos[i][1]);
        ctx.lineTo(pos[j][0], pos[j][1]);
        ctx.stroke();
      }
    }
    ctx.fillStyle = `rgba(${accent},${0.95 * fade})`;
    for (const [x, y] of pos) {
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (t < DOTS_FADE_FROM_MS + DOTS_FADE_MS) frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(frame);
}
