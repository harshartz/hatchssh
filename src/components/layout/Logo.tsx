export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <path
        d="M32 6L54 19V45L32 58L10 45V19L32 6Z"
        strokeWidth="4"
        className="fill-nex-card stroke-nex-accent"
      />
      <path
        d="M21 25L30 32L21 39M33 39H43"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-nex-text"
      />
    </svg>
  );
}
