// Indices posés dans les pages du site (calque flottant, sans toucher aux pages).
import { useState, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import { useHunt } from './ctx';
import { TraceArt } from './Art';

const SPOTS: CSSProperties[] = [
  { right: 18, bottom: 96 }, { left: 18, bottom: 84 }, { right: 18, top: '42%' }, { left: '46%', bottom: 84 },
];

export function Traces() {
  const h = useHunt();
  const { pathname } = useLocation();
  const [busy, setBusy] = useState<string | null>(null);
  const here = (h.state.nodes ?? []).filter((n) => n.kind === 'trace' && n.open && !n.done && n.route === pathname);
  return (
    <>
      {here.map((t, i) => {
        const spot = SPOTS[(t.key.charCodeAt(2) + i) % SPOTS.length];
        return (
          <button key={t.key} type="button" className="jb-trace" style={spot} aria-label="Objet suspect" disabled={busy === t.key}
            onClick={async () => { setBusy(t.key); try { await h.discover(t.key); } finally { setBusy(null); } }}>
            <TraceArt art={String(t.content.art)} />
          </button>
        );
      })}
    </>
  );
}
