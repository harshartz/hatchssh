import { useEffect, useState } from "react";
import { Logo } from "@/components/layout/Logo";
import { prefersReducedMotion } from "@/lib/motion";

/** The whole splash, including its zoom-out (see `.launch-splash` in index.css). */
const TOTAL_MS = 1450;

/**
 * Startup moment: the hatch lid opens and the view zooms through it into the app.
 *
 * Plain CSS animations, removed by a timer: the splash goes away on time even if an
 * animation never runs. It never blocks input (pointer-events: none) and is skipped
 * under reduced motion.
 */
export function LaunchSplash() {
  const [show, setShow] = useState(() => !prefersReducedMotion());
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(() => setShow(false), TOTAL_MS);
    return () => window.clearTimeout(timer);
  }, [show]);

  if (!show) return null;
  return (
    <div
      className="launch-splash pointer-events-none fixed inset-0 z-[150] flex flex-col items-center justify-center gap-4 bg-nex-bg"
      aria-hidden="true"
    >
      <div className="launch-splash-logo">
        <Logo className="h-24 w-24" motion="open" />
      </div>
      <span className="launch-splash-title text-2xl font-extrabold tracking-wide text-nex-text">Hatch</span>
    </div>
  );
}
