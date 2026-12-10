/** Hatch mark: an outlined hatch with its lid swung open and a terminal prompt inside; no background. */
export function Logo({ className = "h-7 w-7" }: { className?: string }) {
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
        <rect
          x="110"
          y="146"
          width="288"
          height="40"
          rx="20"
          transform="rotate(-13 130 166)"
          className="fill-nex-accent"
        />
        <path
          d="M194 244l46 38-46 38"
          strokeWidth="28"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-nex-primary"
        />
        <path d="M262 320h56" strokeWidth="28" strokeLinecap="round" className="stroke-nex-accent" />
      </g>
    </svg>
  );
}
