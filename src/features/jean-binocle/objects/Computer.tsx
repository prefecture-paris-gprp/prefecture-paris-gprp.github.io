import { useState } from 'react';
import { ArrowLeft, FileWarning, FolderLock, FolderOpen, Globe, Mail, Trash2 } from 'lucide-react';
import { useHunt } from '../ctx';
import { Paper } from '../DocView';
import { Puzzle } from '../Puzzle';
import { useViewed } from '../useViewed';
import type { Doc } from '../api';

const ICON: Record<string, typeof Mail> = { d_courriels: Mail, d_historique: Globe, d_corbeille: Trash2 };

/** Poste de Jean : faux bureau avec applications et dossiers. */
export function Computer() {
  const h = useHunt();
  const [app, setApp] = useState<string | null>(null);
  const docs = h.children('o_ordinateur').filter((n) => n.kind === 'document');
  const preuves = h.node('d_preuves');
  const icons = [
    ...docs.filter((d) => d.key !== 'd_preuves').map((d) => ({ key: d.key, label: d.title, I: ICON[d.key] ?? Mail, fresh: !d.done })),
    { key: 'p_complice', label: 'Signalement.exe', I: FileWarning, fresh: !h.isDone('p_complice') },
    ...(preuves ? [{ key: preuves.open ? 'd_preuves' : 'p_preuves', label: 'PREUVES', I: preuves.open ? FolderOpen : FolderLock, fresh: preuves.open ? !preuves.done : false }] : []),
  ];
  return (
    <div className="jb-desk">
      <div className="mb-3 flex items-center justify-between text-[11px] text-white/70"><span>Session : jbinocle (stagiaire)</span><span>Fond d’écran : chat_lunettes_04.jpg</span></div>
      {app ? <App k={app} onBack={() => setApp(null)} /> : (
        <div className="flex flex-wrap gap-2">
          {icons.map(({ key, label, I, fresh }) => (
            <button key={key} type="button" className="jb-ico relative" onClick={() => setApp(key)}>
              {fresh && <span className="jb-dot" />}<I /><span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function App({ k, onBack }: { k: string; onBack: () => void }) {
  const h = useHunt();
  const n = h.node(k);
  useViewed(n?.kind === 'document' ? k : null);
  return (
    <div className="overflow-hidden rounded-lg border border-white/20 bg-[#eef1f6] text-[#1d2433] shadow-2xl">
      <div className="flex items-center gap-2 bg-[#cfd6e3] px-2 py-1.5 text-xs">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-white/60"><ArrowLeft className="h-3.5 w-3.5" />Bureau</button>
        <span className="font-semibold">{k === 'p_preuves' ? 'PREUVES — verrouillé' : n?.title}</span>
      </div>
      <div className="max-h-[60vh] overflow-auto p-3">
        {k === 'p_complice' || k === 'p_preuves' ? (
          <div className="text-[#1d2433]"><Puzzle k={k} dark={false} />{k === 'p_preuves' && h.isDone('p_preuves') && <p className="mt-2 text-sm">Revenez au bureau : le dossier est ouvert.</p>}</div>
        ) : n?.open ? <Paper doc={n.content as Doc} /> : null}
      </div>
    </div>
  );
}
