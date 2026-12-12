import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/Feedback';
import { useGallery, type GalleryItem } from './api';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Diaporama en fondu, pause au survol ou quand l'onglet est caché. */
function useSlideshow(count: number, delay = 7000) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => { if (i >= count) setI(0); }, [count, i]);
  useEffect(() => {
    if (count < 2 || paused || reduced()) return;
    const t = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % count); }, delay);
    return () => window.clearInterval(t);
  }, [count, paused, delay]);
  return { i, setI, setPaused };
}

function Slides({ items, i }: { items: GalleryItem[]; i: number }) {
  return <>{items.map((g, k) => (
    <div key={g.id} className="gx-slide" data-on={k === i} aria-hidden={k !== i}>
      {/* Seules l'image courante et la suivante sont chargées. */}
      {(k === i || k === (i + 1) % items.length) && <img src={g.url} alt={g.caption ?? ''} loading="lazy" decoding="async" />}
    </div>))}</>;
}

/** Visionneuse plein écran : flèches, clavier, balayage. */
export function Lightbox({ items, start, onClose }: { items: GalleryItem[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const n = items.length;
  const go = useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);
  const touch = useRef<number | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [go, onClose]);
  const g = items[i];
  if (!g) return null;
  // Portail : le menu latéral mobile est animé (transform), ce qui casserait le plein écran.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Galerie" className="gx-lightbox fx-fade fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
      onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => { const x = e.changedTouches[0]?.clientX; if (touch.current != null && x != null && Math.abs(x - touch.current) > 50) go(x < touch.current ? 1 : -1); touch.current = null; }}>
      <div className="flex items-center justify-between p-3 text-sm text-white/70">
        <span>{i + 1} / {n}</span>
        <button type="button" aria-label="Fermer" className="rounded-full p-2 hover:bg-white/10 hover:text-white" onClick={onClose}><X className="h-5 w-5" /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-14">
        <img key={g.id} src={g.url} alt={g.caption ?? ''} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
        {n > 1 && <>
          <button type="button" aria-label="Image précédente" onClick={(e) => { e.stopPropagation(); go(-1); }}
            className="absolute left-2 hidden rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:block"><ChevronLeft className="h-6 w-6" /></button>
          <button type="button" aria-label="Image suivante" onClick={(e) => { e.stopPropagation(); go(1); }}
            className="absolute right-2 hidden rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:block"><ChevronRight className="h-6 w-6" /></button>
        </>}
      </div>
      <p className="min-h-[3rem] px-4 py-3 text-center text-sm text-white/85">{g.caption}</p>
    </div>, document.body);
}

/** Petit cadre en bas du menu latéral, présent sur toutes les pages. */
export function SidebarGallery() {
  const items = useGallery();
  const { i, setPaused } = useSlideshow(items.length, 8000);
  const [open, setOpen] = useState<number | null>(null);
  if (items.length === 0) return null;
  const g = items[i] ?? items[0]!;
  // Placée à la fin du menu (zone qui défile) : elle ne réduit jamais la place des liens.
  return (
    <div>
      <button type="button" onClick={() => setOpen(i)} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        className="group relative block aspect-[16/10] w-full overflow-hidden rounded-xl ring-1 ring-white/10 transition hover:ring-white/30" aria-label="Ouvrir la galerie">
        <Slides items={items} i={i} />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-1.5 pt-6 text-left">
          <span className="block truncate text-[11px] font-medium text-white/90">{g.caption ?? 'Galerie'}</span>
        </span>
        {items.length > 1 && <span className="pointer-events-none absolute right-2 top-2 flex gap-1">{items.slice(0, 8).map((x, k) => (
          <span key={x.id} className={`h-1 rounded-full transition-all duration-500 ${k === i ? 'w-3 bg-white' : 'w-1 bg-white/45'}`} />))}</span>}
      </button>
      <Link to="/galerie" className="mt-1.5 flex items-center gap-1 px-1 text-[11px] text-sidebar-muted hover:text-white"><Images className="h-3 w-3" /> Voir la galerie</Link>
      {open != null && <Lightbox items={items} start={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Bandeau de l'accueil : grande image en fondu + vignettes. */
export function GalleryBanner() {
  const items = useGallery();
  const { i, setI, setPaused } = useSlideshow(items.length, 7000);
  const [open, setOpen] = useState<number | null>(null);
  if (items.length === 0) return null;
  const g = items[i] ?? items[0]!;
  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-border bg-surface shadow-card" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <button type="button" onClick={() => setOpen(i)} aria-label="Agrandir l’image" className="relative block aspect-[16/7] w-full overflow-hidden sm:aspect-[16/5] lg:aspect-[5/1]">
        <Slides items={items} i={i} />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent px-4 pb-3 pt-10 text-left">
          {g.caption && <span key={g.id} className="fx-fade block truncate text-sm font-medium text-white drop-shadow">{g.caption}</span>}
        </span>
      </button>
      {items.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto px-3 py-2">
          {items.map((x, k) => (
            <button key={x.id} type="button" onClick={() => setI(k)} aria-label={`Image ${k + 1}`}
              className={`relative h-10 w-16 shrink-0 overflow-hidden rounded-md transition ${k === i ? 'ring-2 ring-primary' : 'opacity-60 hover:opacity-100'}`}>
              <img src={x.url} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>))}
          <Link to="/galerie" className="ml-auto shrink-0 pl-2 text-xs font-medium text-primary hover:underline">Tout voir</Link>
        </div>)}
      {open != null && <Lightbox items={items} start={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Page Galerie : mosaïque animée + visionneuse. */
export function GalleryPage() {
  const items = useGallery();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <PageHeader title="Galerie" subtitle="Images partagées par la Préfecture." />
      {items.length === 0 ? <EmptyState title="Aucune image pour le moment" icon={<Images />} /> : (
        <div className="columns-2 gap-3 sm:columns-3 xl:columns-4">
          {items.map((g, k) => (
            <button key={g.id} type="button" onClick={() => setOpen(k)} style={{ animationDelay: `${Math.min(k, 12) * 60}ms` }}
              className="gx-tile group relative mb-3 block w-full break-inside-avoid overflow-hidden rounded-xl border border-border bg-surface-2 shadow-card">
              <img src={g.url} alt={g.caption ?? ''} loading="lazy" decoding="async" className="block w-full" />
              {g.caption && <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-1 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-8 text-left text-xs font-medium text-white opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100">{g.caption}</span>}
            </button>))}
        </div>)}
      {open != null && <Lightbox items={items} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}
