/** Médaille « Bêta-testeur » accordée par l'administration à certains comptes. */
export function BetaBadge({ size = 'sm', title }: { size?: 'xs' | 'sm' | 'md'; title?: string }) {
  const px = size === 'xs' ? 16 : size === 'sm' ? 20 : 28;
  const label = title ?? 'Bêta-testeur';
  return (
    <span title={label} aria-label={label} role="img" data-testid="beta-badge" className="inline-flex shrink-0 drop-shadow-sm">
      <svg width={px} height={px} viewBox="0 0 24 24" aria-hidden>
        <path d="M7 1.5h4l2.2 7H9.2z" fill="#7c3aed" />
        <path d="M13 1.5h4l-2.2 7h-4z" fill="#c026d3" />
        <circle cx="12" cy="15" r="7.2" fill="url(#beta-gold)" stroke="#a16207" strokeWidth="1" />
        <circle cx="12" cy="15" r="5.2" fill="none" stroke="#fde68a" strokeWidth=".8" />
        <text x="12" y="18.2" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#713f12" fontFamily="Georgia, serif">β</text>
        <defs>
          <linearGradient id="beta-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fde047" /><stop offset=".55" stopColor="#facc15" /><stop offset="1" stopColor="#ca8a04" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}
