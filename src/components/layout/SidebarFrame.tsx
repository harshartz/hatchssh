import type { ReactNode } from "react";
import { ChevronsLeft } from "lucide-react";

const OPEN_WIDTH = 288; // the sidebar's own w-72
const CLOSED_WIDTH = 16;
const EASE = "duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]";

interface SidebarFrameProps {
  open: boolean;
  /** Full screen: take no space at all, not even the strip with the button. */
  hidden: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * Animates the sidebar between full width and a slim strip. A round button straddles its right
 * edge near the bottom and rides along with it. The sidebar stays mounted while closed, keeping
 * its search text and scroll position.
 */
export function SidebarFrame({ open, hidden, onToggle, children }: SidebarFrameProps) {
  const showContent = open && !hidden;
  const label = open ? "Close sidebar" : "Open sidebar";
  return (
    <div
      className={`relative h-full shrink-0 transition-[width] ${EASE}`}
      style={{ width: hidden ? 0 : open ? OPEN_WIDTH : CLOSED_WIDTH }}
    >
      {/* Clipped separately, so the button can hang over the edge. */}
      <div className="h-full overflow-hidden bg-nex-sidebar">
        <div
          className={`h-full w-72 transition-[opacity,visibility] ${EASE}`}
          // visibility keeps the closed sidebar out of the tab order; it flips once the fade is over.
          style={{ opacity: showContent ? 1 : 0, visibility: showContent ? "visible" : "hidden" }}
        >
          {children}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-px bg-nex-border" />
      {!hidden && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={label}
          aria-expanded={open}
          title={`${label} (Ctrl+Shift+S)`}
          className="vt-sidebar-toggle absolute -right-[13px] bottom-16 z-20 flex h-[26px] w-[26px] items-center justify-center rounded-full border border-nex-primary bg-nex-sidebar text-nex-primary shadow-sm transition-colors hover:bg-nex-primary hover:text-white"
        >
          <ChevronsLeft className={`h-3.5 w-3.5 transition-transform ${EASE} ${open ? "" : "rotate-180"}`} />
        </button>
      )}
    </div>
  );
}
