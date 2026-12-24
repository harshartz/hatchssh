/**
 * Hatch mark: an outlined hatch with its lid swung open and a terminal prompt inside; no background.
 *
 * `motion`:
 * - "none" (default): static.
 * - "open": the lid swings open once, with a little bounce (home screen, vault unlock).
 * - "connecting": the lid keeps lifting and settling and the cursor blinks, while a session connects.
 * - "close": the lid swings shut and stays shut (vault lock).
 */
export function Logo({
  className = "h-7 w-7",
  motion = "none",
}: {
  className?: string;
  motion?: "none" | "open" | "connecting" | "close";
}) {
  const lidMotion = {
    none: "",
    open: "hatch-lid-open",
    connecting: "hatch-lid-connecting",
    close: "hatch-lid-close",
  }[motion];
  return (
    <svg viewBox="85 78 340 340" className={className} fill="none" aria-hidden="true">
      <g transform="translate(0, 8)">
        <rect
          x="128"
          y="176"
          width="256"
          height="208"
          rx="44"
          strokeWidth="28"
          className="stroke-nex-primary"
        />
        <g transform="rotate(-13 130 166)">
          {/* Animated in index.css; it pivots on the lid's bottom-left corner (the hinge). */}
          <rect x="110" y="146" width="288" height="40" rx="20" className={`hatch-lid fill-nex-accent ${lidMotion}`} />
        </g>
        <path
          d="M194 244l46 38-46 38"
          strokeWidth="28"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="hatch-chevron stroke-nex-primary"
        />
        <path
          d="M262 320h56"
          strokeWidth="28"
          strokeLinecap="round"
          className={`hatch-cursor stroke-nex-accent ${motion === "connecting" ? "hatch-cursor-blink" : ""}`}
        />
      </g>
    </svg>
  );
}
