// Carnet de Jean : pages qui tournent, écriture manuscrite, miroir, César, symboles.
import { useState } from 'react';
import { ChevronLeft, ChevronRight, FlipHorizontal } from 'lucide-react';
import { useHunt } from '../ctx';
import { Blocks, BlockView } from '../DocView';
import { Puzzle } from '../Puzzle';
import { useViewed } from '../useViewed';
import { play } from '../sound';
import type { Block, Doc } from '../api';

function Mirror({ x }: { x: string }) {
  const [on, setOn] = useState(false);
  return (
    <div className="my-6 text-center">
      <p className="jb-hand text-xl"><span className={`jb-mirror ${on ? 'jb-mirror-on' : ''}`}>{x}</span></p>
      <button type="button" onClick={() => { setOn((v) => !v); play('click'); }}
        className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#b8a98a] px-3 py-1 text-xs hover:bg-black/5"><FlipHorizontal className="h-3.5 w-3.5" />{on ? 'Ranger le miroir' : 'Tenir devant un miroir'}</button>
    </div>
  );
}

export function Notebook() {
  const h = useHunt();
  const d = h.node('d_carnet');
  const torn = h.node('d_carnet_dechire');
  const [page, setPage] = useState(0);
  const [anim, setAnim] = useState<'' | 'next' | 'prev'>('');
  useViewed('d_carnet');
  useViewed(torn?.open && page === ((d?.content.pages as unknown[] | undefined)?.length ?? 0) - 1 ? 'd_carnet_dechire' : null);
  if (!d?.open) return null;
  const pages = (d.content.pages as { blocks: Block[] }[]);
  const go = (delta: number) => {
    const p = Math.max(0, Math.min(pages.length - 1, page + delta));
    if (p === page) return;
    setAnim(delta > 0 ? 'next' : 'prev'); setPage(p); play('click');
  };
  const render = (b: Block) => {
    if (b.t === 'mirror') return <Mirror x={String(b.x)} />;
    if (b.t === 'puzzle') return <Puzzle k={String(b.key)} dark={false} />;
    if (b.t === 'torn') {
      if (torn?.open) return (
        <div className="jb-glow rounded-md bg-[#fffdf4] p-3 shadow-md">
          <p className="mb-2 text-xs uppercase tracking-wider text-[#8a7d62]">{torn.title}</p>
          <Blocks blocks={(torn.content as Doc).blocks ?? []} />
        </div>);
      return <div className="jb-torn jb-hand">{String(b.x)}<p className="mt-2 text-xs">(Peut-être qu’un code du carnet fera tomber quelque chose…)</p></div>;
    }
    return <BlockView b={b} />;
  };
  return (
    <div className="jb-book">
      <div key={page} className={`jb-page ${anim === 'next' ? 'jb-flip-next' : anim === 'prev' ? 'jb-flip-prev' : ''}`} onAnimationEnd={() => setAnim('')}>
        <Blocks blocks={pages[page]?.blocks ?? []} render={render} />
        <p className="jb-hand absolute bottom-2 right-4 text-xs text-[#8a7d62]">{page + 1} / {pages.length}</p>
      </div>
      <div className="mt-4 flex items-center justify-between">
        <button type="button" className="jb-btn jb-btn-ghost" onClick={() => go(-1)} disabled={page === 0}><ChevronLeft className="h-4 w-4" />Page précédente</button>
        <div className="hidden gap-1 sm:flex">{pages.map((_, i) => <span key={i} className={`h-1.5 w-4 rounded-full ${i === page ? 'bg-[var(--jb-amber)]' : 'bg-[#2a3655]'}`} />)}</div>
        <button type="button" className="jb-btn jb-btn-ghost" onClick={() => go(1)} disabled={page === pages.length - 1}>Page suivante<ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
