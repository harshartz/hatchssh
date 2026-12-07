import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type ContextMenuEntry = ContextMenuItem | "separator";

interface ContextMenuProps {
  /** Viewport coordinates of the pointer that opened the menu. */
  x: number;
  y: number;
  items: ContextMenuEntry[];
  onClose: () => void;
}

/** Small right-click menu rendered at the pointer, kept inside the window. */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [active, setActive] = useState(-1);

  const actionable = items
    .map((item, i) => (item !== "separator" && !item.disabled ? i : -1))
    .filter((i) => i !== -1);

  // Flip/clamp so the menu never spills off-screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const pad = 6;
    setPos({
      left: Math.max(pad, Math.min(x, window.innerWidth - width - pad)),
      top: y + height + pad > window.innerHeight ? Math.max(pad, y - height) : y,
    });
    el.focus();
  }, [x, y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const onBlur = () => onClose();
    window.addEventListener("mousedown", close, true);
    window.addEventListener("contextmenu", close, true);
    window.addEventListener("resize", onBlur);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("contextmenu", close, true);
      window.removeEventListener("resize", onBlur);
      window.removeEventListener("blur", onBlur);
    };
  }, [onClose]);

  const select = (item: ContextMenuItem) => {
    onClose();
    item.onSelect();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (actionable.length === 0) return;
      const at = actionable.indexOf(active);
      const next =
        e.key === "ArrowDown"
          ? actionable[(at + 1) % actionable.length]
          : actionable[(at - 1 + actionable.length) % actionable.length];
      setActive(next);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const item = items[active];
      if (item && item !== "separator" && !item.disabled) select(item);
    }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-[70] min-w-[190px] origin-top-left animate-menu-in rounded-lg border border-nex-border bg-nex-card p-1 text-xs text-nex-text shadow-xl shadow-black/30 focus:outline-none"
    >
      {items.map((item, i) =>
        item === "separator" ? (
          <div key={`sep-${i}`} className="my-1 h-px bg-nex-border" role="separator" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onMouseEnter={() => setActive(i)}
            onClick={() => select(item)}
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left active:!scale-100 disabled:cursor-default disabled:opacity-40 ${
              active === i && !item.disabled
                ? item.danger
                  ? "bg-nex-error/15 text-nex-error"
                  : "bg-nex-primary/15 text-nex-text"
                : item.danger
                  ? "text-nex-error"
                  : ""
            }`}
          >
            {item.icon && <item.icon className="h-3.5 w-3.5 shrink-0 opacity-80" />}
            <span className="flex-1">{item.label}</span>
            {item.shortcut && <span className="font-mono text-[11px] text-nex-muted">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>,
    document.body
  );
}
