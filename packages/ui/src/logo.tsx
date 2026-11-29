/* The Linea mark: four hand-drawn tally marks crossed by a lime stroke.
   Tally marks only ever grow, like Linea's append-only operation log. */
export function LineaLogo({ size = 34, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <g stroke="#ecebe4" strokeWidth="2.6" strokeLinecap="round">
        <path d="M7.5 6 C 7.9 12, 7.1 19, 7.6 26" />
        <path d="M12.5 5.5 C 12.9 12.5, 12.2 19, 12.6 26.5" />
        <path d="M17.5 6 C 17.1 12, 17.8 19.5, 17.4 26" />
        <path d="M22.5 5.5 C 22.8 12, 22.2 19, 22.7 26.5" />
      </g>
      <path d="M3.5 21 C 11 18.5, 19 14, 28.5 9.5" stroke="#a6ff5e" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}
