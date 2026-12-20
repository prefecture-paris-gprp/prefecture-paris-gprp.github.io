import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ListChecks, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { companyTourSteps } from './steps';
import type { PeriodInfo, TaxOverview, TourApi, TourStep } from './types';

interface TourCtx { start: (companyId?: string) => void; available: boolean; seen: boolean }
const Ctx = createContext<TourCtx>({ start: () => undefined, available: false, seen: true });
export const useTour = () => useContext(Ctx);

const SEEN_KEY = 'tuto-entreprise-vu';
const readSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
const writeSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* stockage indisponible */ } };

interface Box { top: number; left: number; width: number; height: number }
const PAD = 8;

/** Élément ciblé, visible à l'écran (une barre latérale masquée sur mobile ne compte pas). */
function findTarget(id: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`));
  return all.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
}

export function TourProvider({ children }: { children: ReactNode }) {
  const { companies } = useAuth();
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [info, setInfo] = useState<PeriodInfo | null>(null);
  const [overview, setOverview] = useState<TaxOverview | null>(null);
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState(readSeen);

  const start = useCallback((id?: string) => {
    const target = id ?? companies[0]?.company_id;
    if (!target) return;
    setIndex(0);
    setCompanyId(target);
    void supabase.rpc('declaration_period_info').then(({ data }) => setInfo((data as PeriodInfo | null) ?? null));
    void supabase.rpc('company_tax_overview', { p_company: target }).then(({ data }) => setOverview((data as TaxOverview | null) ?? null));
  }, [companies]);

  const stop = useCallback(() => { setCompanyId(null); writeSeen(); setSeen(true); }, []);
  const company = companies.find((c) => c.company_id === companyId);
  const steps = useMemo(() => company ? companyTourSteps({ companyId: company.company_id, companyName: company.name, leader: company.role === 'dirigeant', info, overview }) : [],
    [company, info, overview]);

  const value = useMemo(() => ({ start, available: companies.length > 0, seen }), [start, companies.length, seen]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {company && steps.length > 0 && <TourOverlay steps={steps} index={Math.min(index, steps.length - 1)} setIndex={setIndex} onClose={stop} />}
    </Ctx.Provider>
  );
}

function TourOverlay({ steps, index, setIndex, onClose }: { steps: TourStep[]; index: number; setIndex: (i: number) => void; onClose: () => void }) {
  const step = steps[index] ?? steps[0]!;
  const navigate = useNavigate();
  const location = useLocation();
  const [box, setBox] = useState<Box | null>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [vh, setVh] = useState(() => window.innerHeight);
  const bubble = useRef<HTMLDivElement>(null);
  const [bubbleH, setBubbleH] = useState(220);
  const last = index === steps.length - 1;
  const chapters = useMemo(() => {
    const out: TourApi['chapters'] = [];
    steps.forEach((s, i) => {
      const name = s.chapter ?? '';
      const c = out.find((x) => x.name === name);
      if (c) c.count++; else out.push({ name, index: i, count: 1 });
    });
    return out;
  }, [steps]);
  const summaryIndex = steps.findIndex((s) => s.title === 'Sommaire');
  const chapterNo = chapters.findIndex((c) => c.name === step.chapter);
  const chapter = chapters[chapterNo];

  // Aller sur la bonne page / le bon onglet.
  useEffect(() => {
    if (!step.route) return;
    const here = location.pathname + location.search;
    if (here !== step.route) navigate(step.route);
  }, [step.route, location.pathname, location.search, navigate]);

  // Attendre l'élément ciblé, le faire défiler à l'écran puis suivre sa position.
  useEffect(() => {
    setBox(null);
    if (!step.target) return;
    let el: HTMLElement | null = null;
    let tries = 0;
    let raf = 0;
    const measure = () => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    };
    const timer = window.setInterval(() => {
      tries++;
      el = findTarget(step.target!) ?? (tries > 12 && step.fallback ? findTarget(step.fallback) : null);
      if (el || tries > 30) {
        window.clearInterval(timer);
        if (!el) return;
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
        const follow = () => { measure(); raf = requestAnimationFrame(follow); };
        follow();
        window.setTimeout(() => cancelAnimationFrame(raf), 900);
      }
    }, 80);
    const onMove = () => measure();
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => { window.clearInterval(timer); cancelAnimationFrame(raf); window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true); };
  }, [step.target, step.fallback, index]);

  useEffect(() => {
    const onResize = () => { setVw(window.innerWidth); setVh(window.innerHeight); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => { if (bubble.current) setBubbleH(bubble.current.offsetHeight); }, [index, box]);

  const next = useCallback(() => (last ? onClose() : setIndex(index + 1)), [last, onClose, setIndex, index]);
  const prev = useCallback(() => index > 0 && setIndex(index - 1), [index, setIndex]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, onClose]);

  const mobile = vw < 640;
  const width = Math.min(step.wide ? 460 : 380, vw - 32);
  // Position de la bulle : sous la cible, sinon au-dessus, sinon centrée. Sur téléphone : en bas.
  let pos: { top: number; left: number };
  if (mobile) {
    const atBottom = !box || box.top + box.height / 2 < vh / 2;
    pos = { left: 16, top: atBottom ? vh - bubbleH - 16 : 16 };
  } else if (!box) {
    pos = { left: (vw - width) / 2, top: Math.max(16, (vh - bubbleH) / 2) };
  } else {
    const below = box.top + box.height + 14;
    const above = box.top - bubbleH - 14;
    const top = below + bubbleH < vh - 8 ? below : above > 8 ? above : Math.max(16, (vh - bubbleH) / 2);
    const left = Math.min(Math.max(16, box.left + box.width / 2 - width / 2), vw - width - 16);
    pos = { top, left };
  }
  const hole = box ?? { top: vh / 2, left: vw / 2, width: 0, height: 0 };
  const progress = ((index + 1) / steps.length) * 100;
  const body = typeof step.body === 'function' ? step.body({ goTo: setIndex, chapters, current: index }) : step.body;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Tutoriel de l'espace entreprise">
      {/* Bloque les clics sur la page pendant le tutoriel. */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
      {/* Voile sombre en quatre panneaux autour de l'élément éclairé. */}
      <div aria-hidden className="pointer-events-none">
        <div className="tour-veil" style={{ left: 0, top: 0, width: '100%', height: Math.max(0, hole.top) }} />
        <div className="tour-veil" style={{ left: 0, top: hole.top + hole.height, width: '100%', height: Math.max(0, vh - hole.top - hole.height) }} />
        <div className="tour-veil" style={{ left: 0, top: hole.top, width: Math.max(0, hole.left), height: hole.height }} />
        <div className="tour-veil" style={{ left: hole.left + hole.width, top: hole.top, width: Math.max(0, vw - hole.left - hole.width), height: hole.height }} />
        <div className="tour-spot fixed rounded-xl" style={hole}>{box && <span key={index} className="tour-ring absolute inset-0 rounded-xl" />}</div>
      </div>
      <div ref={bubble} className="tour-bubble fixed rounded-2xl border border-border bg-surface text-ink shadow-pop" style={{ width: mobile ? vw - 32 : width, ...pos }}>
        <div className="h-1 overflow-hidden rounded-t-2xl bg-surface-2">
          <div className="h-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${progress}%` }} />
        </div>
        <div key={index} className="tour-content p-4 sm:p-5">
          <div className="mb-2 flex items-start gap-3">
            {step.icon && <span className="tour-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary [&_svg]:h-5 [&_svg]:w-5">{step.icon}</span>}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                {chapter && chapterNo > 0 ? <>Chapitre {chapterNo}/{chapters.length - 1} · {chapter.name}</> : <>Étape {index + 1} sur {steps.length}</>}
              </p>
              <h2 className="text-base font-semibold leading-snug">{step.title}</h2>
            </div>
            {summaryIndex >= 0 && index !== summaryIndex && <button type="button" onClick={() => setIndex(summaryIndex)} title="Sommaire" aria-label="Sommaire"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-surface-2 hover:text-ink"><ListChecks className="h-4 w-4" /><span className="hidden sm:inline">Sommaire</span></button>}
            <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Quitter le tutoriel"><X className="h-4 w-4" /></button>
          </div>
          <div className="max-h-[38vh] space-y-2 overflow-y-auto text-sm leading-relaxed text-ink/90 sm:max-h-[52vh]">{body}</div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <button type="button" onClick={onClose} className="text-xs text-muted hover:text-ink hover:underline">{last ? '' : 'Passer le tutoriel'}</button>
            <div className="flex gap-2">
              {index > 0 && <button type="button" onClick={prev} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface-2"><ArrowLeft className="h-4 w-4" /> Précédent</button>}
              <button type="button" onClick={next} autoFocus className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
                {last ? <>Terminer <Check className="h-4 w-4" /></> : <>Suivant <ArrowRight className="h-4 w-4" /></>}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
