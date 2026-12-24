import { useEffect, useState } from "react";
import { Logo } from "@/components/layout/Logo";
import { prefersReducedMotion } from "@/lib/motion";
import { whenWindowShown } from "@/lib/windowShown";

/** The whole splash, including its fade-out (see `.launch-splash` in index.css). */
const TOTAL_MS = 1500;

/**
 * Startup moment: the closed hatch drops in and lands, its lid swings open and the
 * prompt pops up from inside, then it fades into the app.
 *
 * Removed by a timer, so the splash goes away on time even if an animation
 * never runs. It never blocks input (pointer-events: none) and is skipped
 * under reduced motion.
 */
export function LaunchSplash() {
  const [show, setShow] = useState(() => !prefersReducedMotion());
  // The animation waits until the window is actually on screen.
  const [playing, setPlaying] = useState(false);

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
    return () => window.clearTimeout(timer);
  }, [show, playing]);

  if (!show) return null;
  return (
    <div
      className={`launch-splash ${playing ? "is-playing" : ""} pointer-events-none fixed inset-0 z-[150] flex items-center justify-center bg-nex-bg`}
      aria-hidden="true"
    >
      <Logo className="launch-splash-logo h-24 w-24" />
    </div>
  );
}
