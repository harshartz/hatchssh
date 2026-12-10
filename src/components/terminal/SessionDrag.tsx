import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useSpring } from "motion/react";
import { ArrowLeftRight, GripVertical, PanelTop } from "lucide-react";

/**
 * Pointer-driven drag for sessions: reorder tabs in the header strip, or drop
 * a tab / pane title bar onto a pane to move it there. Pointer events instead
 * of HTML5 drag-and-drop, which the Tauri webview's file-drop handling can
 * swallow on some platforms.
 *
 * Drop targets are plain DOM markers, found under the pointer:
 *   [data-tab-strip]   the tab list; its children carry [data-tab-index]
 *   [data-pane-slot]   a pane cell in the workspace grid
 * Elements marked [data-no-drag] (buttons inside tabs) never start a drag.
 */

export type DropTarget = { kind: "tab"; index: number } | { kind: "pane"; slot: number } | null;

export interface SessionDragState {
  sessionId: string;
  label: string;
  x: number;
  y: number;
  target: DropTarget;
}

/** Pixels the pointer must travel before a press becomes a drag, so clicks still work. */
const DRAG_THRESHOLD = 5;

function findTarget(x: number, y: number): DropTarget {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const strip = el.closest<HTMLElement>("[data-tab-strip]");
  if (strip) {
    // Insertion point: how many tabs have their midpoint left of the pointer.
    const tabs = Array.from(strip.querySelectorAll<HTMLElement>("[data-tab-index]"));
    const index = tabs.filter((t) => {
      const r = t.getBoundingClientRect();
      return r.left + r.width / 2 < x;
    }).length;
    return { kind: "tab", index };
  }
  const pane = el.closest<HTMLElement>("[data-pane-slot]");
  if (pane) return { kind: "pane", slot: Number(pane.dataset.paneSlot) };
  return null;
}

export function useSessionDrag({
  onReorder,
  onMoveToPane,
}: {
  onReorder: (sessionId: string, toIndex: number) => void;
  onMoveToPane: (sessionId: string, slot: number) => void;
}) {
  const [drag, setDrag] = useState<SessionDragState | null>(null);
  const handlers = useRef({ onReorder, onMoveToPane });
  handlers.current = { onReorder, onMoveToPane };
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const startDrag = useCallback((e: React.PointerEvent, sessionId: string, label: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-no-drag]")) return;
    cleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const source = e.currentTarget as Element;
    const pointerId = e.pointerId;
    let active = false;
    let current: DropTarget = null;

    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      document.body.style.removeProperty("user-select");
      document.body.style.removeProperty("cursor");
      if (source.hasPointerCapture?.(pointerId)) source.releasePointerCapture(pointerId);
      cleanupRef.current = null;
      if (!active) return;
      setDrag(null);
      // The press ends in a click on the tab; swallow it so a drop doesn't also select.
      const swallow = (ev: MouseEvent) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      if (!commit || !current) return;
      if (current.kind === "tab") handlers.current.onReorder(sessionId, current.index);
      else handlers.current.onMoveToPane(sessionId, current.slot);
    };

    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        active = true;
        // Capture only once dragging, so a plain click still reaches the tab's button.
        // Keeps pointerup arriving even if it is released outside the window.
        try {
          source.setPointerCapture(pointerId);
        } catch {
          // Element gone or pointer already released: the drag still works inside the window.
        }
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        window.getSelection()?.removeAllRanges();
      }
      current = findTarget(ev.clientX, ev.clientY);
      setDrag({ sessionId, label, x: ev.clientX, y: ev.clientY, target: current });
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && active) {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    cleanupRef.current = () => finish(false);
  }, []);

  return { drag, startDrag };
}

/** Floating label that follows the pointer and says what dropping will do. */
export function DragGhost({ drag, hint }: { drag: SessionDragState; hint: string }) {
  const Icon = drag.target?.kind === "pane" ? PanelTop : drag.target?.kind === "tab" ? ArrowLeftRight : GripVertical;
  // Tilt with horizontal speed, like a card held at one corner, and settle back when still.
  const rotate = useSpring(0, { stiffness: 260, damping: 18 });
  const lastX = useRef(drag.x);
  useEffect(() => {
    const dx = drag.x - lastX.current;
    lastX.current = drag.x;
    rotate.set(Math.max(-12, Math.min(12, dx * 0.9)));
    const settle = window.setTimeout(() => rotate.set(0), 90);
    return () => window.clearTimeout(settle);
  }, [drag.x, rotate]);
  return createPortal(
    <motion.div
      className="pointer-events-none fixed z-[100] flex max-w-[260px] origin-top-left items-center gap-2 rounded-lg bg-nex-card px-2.5 py-1.5 text-xs shadow-2xl ring-1 ring-nex-primary/50"
      style={{ left: drag.x + 14, top: drag.y + 10, rotate }}
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: drag.target ? 1.04 : 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-nex-primary" />
      <span className="min-w-0">
        <span className="block truncate font-medium text-nex-text">{drag.label}</span>
        <span className="block truncate text-[11px] text-nex-muted">{hint}</span>
      </span>
    </motion.div>,
    document.body
  );
}
