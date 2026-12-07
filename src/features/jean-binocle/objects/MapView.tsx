// Carte fictive de Paris annotée par Jean : secteurs A–H × 1–6, lieux découverts.
import { useState } from 'react';
import { Anchor, Building2, Car, Store, Warehouse } from 'lucide-react';
import { useHunt } from '../ctx';
import { Hints, useSolve } from '../Puzzle';
import { play } from '../sound';

const COLS = 'ABCDEFGH'.split('');
const TYPE_ICON: Record<string, typeof Anchor> = { boat: Anchor, building: Building2, parking: Car, shop: Store, warehouse: Warehouse };
const SEINE = 'M-10 300 C 80 250, 150 240, 230 290 S 360 420, 470 470 S 640 540, 820 560';

export function MapView() {
  const h = useHunt();
  const lieux = h.children('o_carte').filter((n) => n.kind === 'lieu' && n.open);
  const [sel, setSel] = useState<string | null>(null);
  const [sector, setSector] = useState<string | null>(null);
  const s = useSolve('p_lieu');
  const p = h.node('p_lieu');
  const solved = h.isDone('p_lieu');
  const cur = lieux.find((l) => l.key === sel);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="relative">
        <svg viewBox="0 0 800 600" className="jb-map" role="img" aria-label="Carte de Paris annotée">
          <defs><pattern id="jb-street" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M0 20h40M20 0v40" stroke="#d6ceb6" strokeWidth="2" /></pattern></defs>
          <rect width="800" height="600" fill="url(#jb-street)" />
          <path d={SEINE} stroke="#7fb3d9" strokeWidth="46" fill="none" strokeLinecap="round" />
          <path d={SEINE} stroke="#a7cbe8" strokeWidth="30" fill="none" strokeLinecap="round" />
          <text x="610" y="530" fontSize="16" fontStyle="italic" fill="#3b6d96" transform="rotate(8 610 530)">La Seine</text>
          {COLS.map((c, i) => Array.from({ length: 6 }, (_, j) => {
            const id = `${c}${j + 1}`;
            return <rect key={id} x={i * 100} y={j * 100} width="100" height="100" fill={sector === id ? 'rgba(242,179,61,.25)' : 'transparent'} stroke="#9c8f72" strokeDasharray="4 6"
              onClick={() => setSector(sector === id ? null : id)} style={{ cursor: 'pointer' }} />;
          }))}
          {COLS.map((c, i) => <text key={c} x={i * 100 + 50} y="16" textAnchor="middle" fontSize="13" fontWeight="700" fill="#6b5a3e">{c}</text>)}
          {[1, 2, 3, 4, 5, 6].map((r) => <text key={r} x="8" y={(r - 1) * 100 + 56} fontSize="13" fontWeight="700" fill="#6b5a3e">{r}</text>)}
          <text x="560" y="90" fontSize="11" fill="#c0262d" fontFamily="cursive" transform="rotate(-6 560 90)">« Ne pas se fier aux pigeons » — J.</text>
          {lieux.map((l) => {
            const c = l.content as { x: number; y: number; type: string };
            const on = sel === l.key;
            return (
              <g key={l.key} className={`jb-pin ${on ? 'jb-pin-on' : ''}`} onClick={() => { setSel(l.key); setSector(String(l.content.sector)); play('click'); s.setMsg(null); }}
                role="button" aria-label={l.title}>
                <path d={`M${c.x} ${c.y} l-11 -20 a13 13 0 1 1 22 0 z`} fill={on ? '#d4213d' : c.type === 'boat' ? '#1f6f8b' : '#475569'} stroke="#fff" strokeWidth="2" />
                <circle cx={c.x} cy={c.y - 28} r="5" fill="#fff" />
              </g>
            );
          })}
        </svg>
        {sector && <span className="jb-chip absolute left-2 top-2 !bg-[#0d1527]/90">Secteur {sector}</span>}
      </div>
      <div className="flex flex-col gap-3">
        <div className="jb-card text-sm">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--jb-muted)]">Lieux repérés ({lieux.length})</p>
          <ul className="max-h-48 space-y-1 overflow-auto">
            {lieux.map((l) => {
              const I = TYPE_ICON[String(l.content.type)] ?? Building2;
              return <li key={l.key}><button type="button" onClick={() => { setSel(l.key); setSector(String(l.content.sector)); s.setMsg(null); }}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left ${sel === l.key ? 'bg-[#22304f]' : 'hover:bg-[#18223a]'}`}>
                <I className="h-4 w-4 shrink-0 text-[var(--jb-amber)]" /><span className="flex-1 truncate">{l.title}</span><span className="text-[11px] text-[var(--jb-muted)]">{String(l.content.sector)}</span></button></li>;
            })}
          </ul>
        </div>
        {cur && (
          <div key={s.shake} className={`jb-card text-sm ${s.shake ? 'jb-shake' : ''}`}>
            <p className="font-semibold">{cur.title}</p>
            <p className="text-xs text-[var(--jb-muted)]">Secteur {String(cur.content.sector)}</p>
            <p className="mt-2">{String(cur.content.desc)}</p>
            {p?.open && !solved && (
              <button type="button" className="jb-btn jb-btn-red mt-3 w-full" disabled={s.busy} onClick={() => void s.submit(cur.key)}>Jean est retenu ici</button>
            )}
            {s.msg && <p className={`mt-2 ${s.msg.ok ? 'text-[var(--jb-green)]' : 'text-[#ff8095]'}`}>{s.msg.text}</p>}
          </div>
        )}
        {solved ? <div className="jb-card text-sm text-[var(--jb-green)]">{p?.solve_text}</div>
          : p?.open ? <div className="jb-card"><p className="text-sm">{String(p.content.prompt)}</p><Hints k="p_lieu" /></div>
          : <p className="text-xs text-[var(--jb-muted)]">Il vous manque encore des informations pour localiser Jean (le registre du port ?).</p>}
      </div>
    </div>
  );
}
