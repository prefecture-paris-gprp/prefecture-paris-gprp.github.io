// Illustrations du jeu (SVG dessinés, aucune image externe).
export function Art({ art, plate, className = '' }: { art: string; plate?: string; className?: string }) {
  const c = `w-full h-auto ${className}`;
  if (art === 'van') return (
    <svg viewBox="0 0 320 200" className={c} role="img" aria-label="Fourgon blanc (photo floue)">
      <rect width="320" height="200" fill="#3a4456" /><rect y="150" width="320" height="50" fill="#262d3a" />
      <g style={{ filter: 'blur(1.2px)' }}>
        <path d="M40 70h150l40 30h50v55H40z" fill="#f2f2f2" /><path d="M195 74l32 26h-32z" fill="#9fc3e6" />
        <rect x="60" y="80" width="40" height="22" fill="#9fc3e6" /><circle cx="90" cy="158" r="18" fill="#111" /><circle cx="235" cy="158" r="18" fill="#111" />
        <rect x="245" y="118" width="62" height="20" rx="3" fill="#fff" stroke="#1d4ed8" strokeWidth="3" />
        <text x="276" y="133" textAnchor="middle" fontSize="12" fontFamily="monospace" fontWeight="700" fill="#111">{plate ?? 'GS-7?7-RD'}</text>
      </g>
    </svg>);
  if (art === 'boat') return (
    <svg viewBox="0 0 320 200" className={c} role="img" aria-label="Péniche">
      <rect width="320" height="200" fill="#1c2b45" /><rect y="120" width="320" height="80" fill="#2e5e8a" />
      <path d="M30 120h260l-20 30H50z" fill="#5b3a1e" /><rect x="80" y="92" width="140" height="28" fill="#e8dcc0" />
      <rect x="95" y="100" width="18" height="12" fill="#ffd166" /><rect x="125" y="100" width="18" height="12" fill="#ffd166" /><rect x="155" y="100" width="18" height="12" fill="#1c2b45" />
      <text x="160" y="140" textAnchor="middle" fontSize="9" fill="#e8dcc0" fontStyle="italic">La Ret… à la S…</text>
      <path d="M0 160q40-8 80 0t80 0 80 0 80 0" stroke="#7fb3d9" fill="none" />
    </svg>);
  if (art === 'cat') return (
    <svg viewBox="0 0 320 200" className={c} role="img" aria-label="Chat sur une imprimante">
      <rect width="320" height="200" fill="#e9e4d8" /><rect x="90" y="120" width="140" height="50" rx="6" fill="#9aa3b2" />
      <ellipse cx="160" cy="110" rx="55" ry="28" fill="#f29f3d" /><circle cx="205" cy="92" r="20" fill="#f29f3d" />
      <path d="M192 76l4-14 8 10zM212 74l8-12 2 14z" fill="#f29f3d" /><path d="M198 92h6M210 92h6" stroke="#222" strokeWidth="2" />
      <path d="M105 112q-25 10-15 30" stroke="#f29f3d" strokeWidth="8" fill="none" strokeLinecap="round" />
      <text x="200" y="40" fontSize="12" fill="#555">Zzz…</text><circle cx="120" cy="150" r="3" fill="#c9a25b" /><circle cx="135" cy="155" r="2" fill="#c9a25b" />
    </svg>);
  if (art === 'warehouse') return (
    <svg viewBox="0 0 320 200" className={c} role="img" aria-label="Entrepôt">
      <rect width="320" height="200" fill="#2b2f3a" /><path d="M40 90l120-50 120 50v90H40z" fill="#6b7280" />
      <rect x="120" y="120" width="80" height="60" fill="#3f4451" /><path d="M120 130h80M120 140h80M120 150h80M120 160h80M120 170h80" stroke="#545a68" />
      <rect x="90" y="96" width="140" height="16" fill="#e5e7eb" /><text x="160" y="108" textAnchor="middle" fontSize="10" fontWeight="700" fill="#111">FONCIÈRE RAVEL</text>
    </svg>);
  if (art === 'glasses') return (
    <svg viewBox="0 0 200 80" className={c} role="img" aria-label="Lunettes dessinées">
      <g stroke="#2b2116" strokeWidth="4" fill="none" strokeLinecap="round"><circle cx="60" cy="42" r="24" /><circle cx="140" cy="42" r="24" /><path d="M84 40q16-10 32 0M36 38L14 30M164 38l22-8" /></g>
      <circle cx="60" cy="42" r="10" fill="#2b2116" opacity=".15" /><circle cx="140" cy="42" r="10" fill="#2b2116" opacity=".15" />
    </svg>);
  return null;
}

/** Objets « posés » dans les pages du site. */
export function TraceArt({ art }: { art: string }) {
  const s = { width: 52, height: 52 };
  switch (art) {
    case 'postit': return (<svg viewBox="0 0 52 52" style={s}><path d="M6 6h40v30l-10 10H6z" fill="#ffe066" /><path d="M36 46V36h10" fill="#f4c430" /><path d="M12 16h26M12 23h22M12 30h16" stroke="#b8860b" strokeWidth="2" /></svg>);
    case 'agenda': return (<svg viewBox="0 0 52 52" style={s}><rect x="8" y="8" width="36" height="38" rx="4" fill="#7c2d12" /><rect x="12" y="12" width="28" height="30" fill="#fdf6e3" /><path d="M16 20h20M16 26h20M16 32h12" stroke="#94a3b8" strokeWidth="2" /><rect x="14" y="4" width="4" height="8" fill="#334155" /><rect x="34" y="4" width="4" height="8" fill="#334155" /></svg>);
    case 'mug': return (<svg viewBox="0 0 52 52" style={s}><path d="M10 16h26v22a8 8 0 0 1-8 8H18a8 8 0 0 1-8-8z" fill="#f8fafc" stroke="#475569" strokeWidth="2" /><path d="M36 22h4a6 6 0 0 1 0 12h-4" fill="none" stroke="#475569" strokeWidth="3" /><path d="M18 6q3 4 0 8M26 6q3 4 0 8" stroke="#94a3b8" strokeWidth="2" fill="none" /><text x="23" y="34" textAnchor="middle" fontSize="8" fontWeight="700" fill="#be123c">ODILE</text></svg>);
    case 'phone': return (<svg viewBox="0 0 52 52" style={s} className="jb-ring"><rect x="14" y="4" width="24" height="44" rx="5" fill="#111827" /><rect x="17" y="9" width="18" height="32" rx="2" fill="#2563eb" /><path d="M18 12l14 26" stroke="#fff" strokeOpacity=".5" /><circle cx="26" cy="44" r="1.6" fill="#9ca3af" /></svg>);
    case 'payslip': return (<svg viewBox="0 0 52 52" style={s}><path d="M10 4h32v44l-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3z" fill="#f1f5f9" stroke="#64748b" /><path d="M16 14h20M16 20h20M16 26h14" stroke="#94a3b8" strokeWidth="2" /><text x="26" y="40" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0f766e">3,14 €</text></svg>);
    case 'notebook': return (<svg viewBox="0 0 52 52" style={s}><rect x="10" y="6" width="32" height="40" rx="3" fill="#5b3a1e" /><rect x="10" y="6" width="6" height="40" fill="#3d2712" /><circle cx="30" cy="24" r="6" fill="none" stroke="#e8dcc0" strokeWidth="2" /><path d="M36 24h4" stroke="#e8dcc0" strokeWidth="2" /></svg>);
    case 'register': return (<svg viewBox="0 0 52 52" style={s}><rect x="6" y="10" width="40" height="32" rx="3" fill="#1e3a5f" /><rect x="10" y="14" width="32" height="24" fill="#f4ecd8" /><path d="M14 20h24M14 25h24M14 30h24" stroke="#b8a98a" /><path d="M24 4v10M20 8l4-4 4 4" stroke="#f2b33d" strokeWidth="2" fill="none" /></svg>);
    case 'notif': return (<svg viewBox="0 0 52 52" style={s} className="jb-ring"><path d="M26 6a12 12 0 0 1 12 12v10l4 8H10l4-8V18A12 12 0 0 1 26 6z" fill="#d4213d" /><circle cx="26" cy="42" r="4" fill="#d4213d" /></svg>);
    default: return null;
  }
}
