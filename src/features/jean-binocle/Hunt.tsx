// Mode chasse de l'Opération Jean Binocle (chargé uniquement quand il est actif).
// Démonté entièrement en quittant : aucun style, composant ou indice ne subsiste.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bell, Package, Search, TriangleAlert } from 'lucide-react';
import { jb, readNum, writeNum, type JbNode, type JbState, type Doc } from './api';
import { Ctx, type HuntCtx, type Win as WinT } from './ctx';
import { JbStyle } from './Style';
import { Win } from './Win';
import { Hud } from './Hud';
import { Traces } from './Traces';
import { Journal } from './Journal';
import { Paper } from './DocView';
import { Puzzle } from './Puzzle';
import { Epilogue } from './Epilogue';
import { play, setSoundOn, soundOn, stopSpeech } from './sound';
import { useTyped } from './useTyped';
import { useViewed } from './useViewed';
import { Archives } from './objects/Archives';
import { Computer } from './objects/Computer';
import { Phone } from './objects/Phone';
import { Notebook } from './objects/Notebook';
import { MapView } from './objects/MapView';
import { Dossier } from './objects/Dossier';
import { Call } from './objects/Call';

type Toast = { id: number; text: string; tone: 'item' | 'clue' | 'info' | 'error' };
const OBJECTS: Record<string, () => JSX.Element | null> = {
  o_archives: Archives, o_ordinateur: Computer, o_telephone: Phone, o_carnet: Notebook, o_carte: MapView, o_dossier: Dossier, o_appel: Call,
};

export default function Hunt({ uid, onQuit }: { uid: string; onQuit: () => void }) {
  const [state, setState] = useState<JbState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [win, setWin] = useState<WinT | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [chapterShow, setChapterShow] = useState<number | null>(null);
  const [sound, setSound] = useState(soundOn());
  const prev = useRef<JbState | null>(null);
  const viewing = useRef(new Set<string>());
  const seenKey = `jb-seen:${uid}`;

  const notify = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const quit = useCallback(() => { stopSpeech(); onQuit(); }, [onQuit]);

  const apply = useCallback((s: JbState) => {
    if (!s.active) { quit(); return; }
    s.nodes?.forEach((n) => { n.content ??= {}; });
    const before = prev.current?.progress, after = s.progress!;
    if (before) {
      const title = (k: string) => s.nodes?.find((n) => n.key === k)?.title ?? k;
      after.items.filter((k) => !before.items.includes(k)).forEach((k) => { notify(`Objet récupéré : ${title(k)}`, 'item'); play('item'); });
      if (after.status === 'termine' && before.status !== 'termine') writeNum(seenKey, 8);
    }
    if (after.chapter > readNum(seenKey) && after.chapter <= 7) { writeNum(seenKey, after.chapter); setChapterShow(after.chapter); play('chapter'); }
    prev.current = s;
    setState(s);
  }, [notify, quit, seenKey]);

  useEffect(() => {
    let alive = true;
    jb.state().then((s) => { if (alive) apply(s); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [apply]);

  const ctx = useMemo<HuntCtx | null>(() => {
    if (!state) return null;
    const byKey = new Map((state.nodes ?? []).map((n) => [n.key, n]));
    const done = new Set([...(state.progress?.found ?? []), ...(state.progress?.solved ?? []), ...(state.progress?.viewed ?? [])]);
    return {
      uid, state, notify, quit, sound,
      node: (k) => byKey.get(k),
      children: (parent) => (state.nodes ?? []).filter((n) => n.content.parent === parent),
      isDone: (k) => done.has(k),
      open: (w) => { play('click'); setWin(w); },
      discover: async (k) => {
        try {
          const s = await jb.discover(k);
          apply(s); play('item');
          notify(`Indice découvert : ${s.nodes?.find((n) => n.key === k)?.title ?? ''}`, 'clue');
          setWin({ type: 'trace', key: k });
        } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error'); }
      },
      view: (k) => {
        if (viewing.current.has(k)) return;
        viewing.current.add(k);
        jb.view(k).then(apply).catch(() => viewing.current.delete(k));
      },
      solve: async (k, answer) => {
        const r = await jb.solve(k, answer);
        if (r.ok) { play('ok'); if (r.state) apply(r.state); } else play('ko');
        return r;
      },
      hint: async (k) => { try { apply(await jb.hint(k)); } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error'); } },
      reset: async () => {
        try {
          writeNum(seenKey, 0); prev.current = null; viewing.current.clear();
          apply(await jb.reset()); setWin(null); notify('Opération relancée depuis le début.', 'info');
        } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error'); }
      },
      setSound: (on) => { setSoundOn(on); setSound(on); },
    };
  }, [state, uid, notify, quit, sound, apply, seenKey]);

  if (!ctx) {
    return (
      <div className="jb-root"><JbStyle />
        {error && (
          <div className="jb-hud"><button type="button" className="jb-hbtn jb-hbtn-quit" onClick={quit}>QUITTER L’OPÉRATION</button>
            <span className="flex items-center gap-1 px-2 text-xs text-[#ff8095]"><TriangleAlert className="h-4 w-4" />Signal perdu : {error}</span></div>
        )}
      </div>
    );
  }
  return (
    <Ctx.Provider value={ctx}>
      <div className="jb-root">
        <JbStyle />
        <div className="jb-ambiance" aria-hidden />
        <div className="jb-banner jb-mono" aria-hidden>OPÉRATION JEAN BINOCLE — DOSSIER CLASSIFIÉ</div>
        <Traces />
        <Hud />
        {win && <WindowView win={win} onClose={() => setWin(null)} />}
        {chapterShow !== null && <ChapterIntro n={chapterShow} onClose={() => setChapterShow(null)} />}
        <div className="jb-toasts" aria-live="polite">
          {toasts.map((t) => {
            const I = t.tone === 'item' ? Package : t.tone === 'clue' ? Search : t.tone === 'error' ? TriangleAlert : Bell;
            return <div key={t.id} className="jb-toast"><I className="h-5 w-5 shrink-0 text-[var(--jb-amber)]" />{t.text}</div>;
          })}
        </div>
      </div>
    </Ctx.Provider>
  );
}

function ChapterIntro({ n, onClose }: { n: number; onClose: () => void }) {
  const h = useContext(Ctx);
  const c = h?.node(`c${n}`);
  const [text, done, skip] = useTyped(String(c?.content.intro ?? ''), 18);
  if (!c) return null;
  return (
    <div className="jb-chapter" role="dialog" aria-modal="true" onClick={() => { if (!done) skip(); }}>
      <div className="max-w-lg">
        <p className="text-xs tracking-[.4em] text-[#ff6b81]">CHAPITRE {n}</p>
        <h2 className="mt-2 text-2xl font-black sm:text-3xl"><span className="jb-glitch-text" data-text={c.title}>{c.title}</span></h2>
        {n > 1 && <p className={`mt-6 whitespace-pre-line text-left text-[15px] leading-relaxed text-[#cbd5e1] ${done ? '' : 'jb-caret'}`}>{text}</p>}
        <p className="mt-6 rounded-lg border border-[var(--jb-line)] px-4 py-2 text-sm"><span className="text-[var(--jb-muted)]">Objectif : </span>{String(c.content.goal)}</p>
        <button type="button" className="jb-btn jb-glow mt-6" onClick={(e) => { e.stopPropagation(); onClose(); }}>Continuer l’enquête</button>
      </div>
    </div>
  );
}


function WindowView({ win, onClose }: { win: WinT; onClose: () => void }) {
  const h = useContext(Ctx)!;
  if (win.type === 'epilogue') return <Epilogue onClose={onClose} />;
  if (win.type === 'journal') return <Win title="Journal d’enquête" onClose={onClose}><Journal tab={win.tab} /></Win>;
  const n = h.node(win.key);
  if (!n?.open) return null;
  if (win.type === 'object') {
    const C = OBJECTS[win.key];
    return <Win title={n.title} onClose={onClose}>{C ? <C /> : null}</Win>;
  }
  return <Win title={n.title} onClose={onClose} wide={false}><DocBody n={n} trace={win.type === 'trace'} /></Win>;
}

function DocBody({ n, trace }: { n: JbNode; trace: boolean }) {
  const h = useContext(Ctx)!;
  useViewed(trace ? null : n.key);
  const doc = (trace ? n.content.doc : n.content) as Doc | undefined;
  const parent = !trace ? h.node(String(n.content.parent ?? '')) : undefined;
  const puzzles = h.children(n.key).filter((p) => p.kind === 'puzzle');
  return (
    <div>
      {parent && <button type="button" className="mb-3 inline-flex items-center gap-1 text-sm text-[var(--jb-muted)] hover:text-[var(--jb-ink)]" onClick={() => h.open({ type: 'object', key: parent.key })}><ArrowLeft className="h-4 w-4" />{parent.title}</button>}
      {doc && <Paper doc={doc} />}
      <div className="mx-auto max-w-2xl">{puzzles.map((p) => <Puzzle key={p.key} k={p.key} />)}</div>
    </div>
  );
}
