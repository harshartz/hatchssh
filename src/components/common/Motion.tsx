import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion, useSpring, useTransform } from "motion/react";
import { prefersReducedMotion } from "@/lib/motion";

/**
 * Keeps a dialog mounted long enough to fade out after `show` turns false.
 *
 * Dialogs bring their own entrance (`.nex-modal` in index.css). The wrapper only
 * animates opacity: a transform here would become the containing block of the
 * dialog's `position: fixed` backdrop and shrink it to this zero-size box.
 */
export function FadePresence({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="presence"
          className="absolute h-0 w-0"
          initial={{ opacity: 1 }}
          // pointer-events applies at once, so a closing dialog never blocks clicks while it fades.
          exit={{ opacity: 0, pointerEvents: "none", transition: { duration: 0.14, ease: "easeIn" } }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A number that glides to each new value instead of jumping. */
export function AnimatedNumber({
  value,
  format = (v) => v.toFixed(0),
}: {
  value: number;
  format?: (v: number) => string;
}) {
  const spring = useSpring(value, { stiffness: 140, damping: 22, mass: 0.6 });
  useEffect(() => {
    if (prefersReducedMotion()) spring.jump(value);
    else spring.set(value);
  }, [spring, value]);
  const text = useTransform(spring, format);
  return <motion.span>{text}</motion.span>;
}
