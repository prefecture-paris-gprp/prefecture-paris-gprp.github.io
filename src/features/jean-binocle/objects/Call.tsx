// Appel aux forces de l'ordre : SIMULATION entièrement fictive.
// Aucun appel réel, aucun message externe : seul le dossier est vérifié par le serveur.
import { useEffect, useRef, useState } from 'react';
import { PhoneCall, PhoneOff, ShieldAlert } from 'lucide-react';
import { useHunt } from '../ctx';
import { Hints, useSolve } from '../Puzzle';
import { play } from '../sound';

interface Step { say: string; field?: string; from?: string; choices?: [string, string][]; retry?: Record<string, string> }
type Line = { who: 'op' | 'me'; x: string };

export function Call() {
  const h = useHunt();
  const o = h.node('o_appel');
  const script = (o?.content.script ?? []) as Step[];
  const firstSay = script[0]?.say ?? '';
  const operator = String(o?.content.operator ?? 'Opératrice');
  const [phase, setPhase] = useState<'idle' | 'ringing' | 'talk' | 'end'>(h.isDone('p_appel') ? 'end' : 'idle');
  const [i, setI] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const s = useSolve('p_appel');
  const scroller = useRef<HTMLDivElement>(null);
  const lieux = h.children('o_carte').filter((n) => n.kind === 'lieu' && n.open && ['boat', 'parking', 'warehouse', 'shop'].includes(String(n.content.type)));

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [lines]);
  useEffect(() => {
    if (phase !== 'ringing') return;
    play('ring');
    const a = window.setTimeout(() => play('ring'), 1300);
    const b = window.setTimeout(() => { setPhase('talk'); setLines([{ who: 'op', x: firstSay }]); }, 2800);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [phase, firstSay]);

  const start = () => { setI(0); setFields({}); setLines([]); s.setMsg(null); setPhase('ringing'); };
  const choose = async (v: string, label: string) => {
    const st = script[i];
    if (!st) return;
    const next: Line[] = [...lines, { who: 'me', x: label }];
    play('click');
    if (st.retry?.[v]) { setLines([...next, { who: 'op', x: st.retry[v] }]); return; }
    const f = st.field ? { ...fields, [st.field]: v } : fields;
    setFields(f);
    if (i + 1 < script.length) { setLines([...next, { who: 'op', x: script[i + 1]?.say ?? '' }]); setI(i + 1); return; }
    setLines([...next, { who: 'op', x: 'Je consulte votre dossier…' }]);
    const r = await s.submitFull(`${f.lieu ?? ''}|${f.plaque ?? ''}|${f.victime ?? ''}`);
    setLines((ls) => [...ls, { who: 'op', x: r?.message || (r?.ok ? 'Dossier reçu.' : 'La ligne grésille… Rappelez dans un instant.') }]);
    setPhase('end');
  };

  const step = script[i];
  const choices: [string, string][] = step?.from === 'lieux' ? lieux.map((l) => [l.key, l.title]) : step?.choices ?? [];
  const solved = h.isDone('p_appel');
  return (
    <div className="mx-auto max-w-xl">
      <p className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
        <ShieldAlert className="h-4 w-4 shrink-0" />Simulation fictive : aucun appel réel n’est passé et aucun message ne quitte l’intranet.
      </p>
      <div className="jb-card">
        <div className="flex items-center gap-3 border-b border-[var(--jb-line)] pb-3">
          <span className={`flex h-12 w-12 items-center justify-center rounded-full ${phase === 'talk' ? 'bg-[var(--jb-green)] text-[#03140a]' : 'bg-[#22304f]'}`}><PhoneCall className={`h-6 w-6 ${phase === 'ringing' ? 'jb-ring' : ''}`} /></span>
          <div className="min-w-0 flex-1"><p className="font-semibold">Centre d’appels fictif de la Préfecture</p>
            <p className="text-xs text-[var(--jb-muted)]">{phase === 'idle' ? 'Prêt à composer' : phase === 'ringing' ? 'Sonnerie…' : phase === 'talk' ? `En ligne avec ${operator}` : 'Appel terminé'}</p></div>
        </div>
        <div ref={scroller} className="flex max-h-[45vh] min-h-[10rem] flex-col gap-2 overflow-auto py-3">
          {phase === 'idle' && <p className="m-auto text-center text-sm text-[var(--jb-muted)]">Le dossier d’intervention sera transmis pendant l’appel.</p>}
          {phase === 'ringing' && <p className="m-auto text-sm">Driiiing… Driiiing…</p>}
          {lines.map((l, k) => (
            <div key={k} className={`jb-bubble ${l.who === 'me' ? 'jb-bubble-me' : 'jb-bubble-them'}`}>
              {l.who === 'op' && <span className="block text-[10px] font-bold text-gray-500">{operator}</span>}{l.x}
            </div>
          ))}
        </div>
        {phase === 'talk' && !s.busy && (
          <div className="grid gap-2 border-t border-[var(--jb-line)] pt-3">
            {choices.map(([v, label]) => <button key={v} type="button" className="jb-btn jb-btn-ghost justify-start text-left" onClick={() => void choose(v, label)}>{label}</button>)}
          </div>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {phase === 'idle' && <button type="button" className="jb-btn jb-btn-red" onClick={start}><PhoneCall className="h-4 w-4" />Appeler (simulation)</button>}
          {phase === 'end' && !solved && <button type="button" className="jb-btn" onClick={start}>Rappeler</button>}
          {phase === 'end' && solved && <button type="button" className="jb-btn jb-btn-red jb-glow" onClick={() => h.open({ type: 'epilogue' })}><PhoneOff className="h-4 w-4" />Raccrocher</button>}
        </div>
        {!solved && phase !== 'talk' && <Hints k="p_appel" />}
      </div>
    </div>
  );
}
