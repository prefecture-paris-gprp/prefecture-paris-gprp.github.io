// Énigme générique : saisie, validation serveur, retours et aides progressives.
import { useState } from 'react';
import { CheckCircle2, HelpCircle, Lightbulb } from 'lucide-react';
import { useHunt } from './ctx';
import { play } from './sound';
import type { SolveResult } from './api';

export function Hints({ k, dark = true }: { k: string; dark?: boolean }) {
  const h = useHunt();
  const n = h.node(k);
  const [busy, setBusy] = useState(false);
  if (!n || n.done) return null;
  const shown = n.hints ?? [], total = n.hints_total ?? 0;
  return (
    <div className={`mt-3 text-sm ${dark ? '' : 'text-[#2b2116]'}`}>
      {shown.map((t, i) => (
        <p key={i} className={`mb-1 flex gap-2 rounded-lg px-3 py-2 ${dark ? 'bg-[#1a2440]' : 'bg-black/5'}`}><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />{t}</p>
      ))}
      {shown.length < total && (
        <button type="button" disabled={busy} className={`mt-1 inline-flex items-center gap-1.5 text-xs underline-offset-2 hover:underline ${dark ? 'text-[var(--jb-muted)]' : 'text-[#6b5a3e]'}`}
          onClick={async () => { setBusy(true); await h.hint(k).finally(() => setBusy(false)); }}>
          <HelpCircle className="h-3.5 w-3.5" />{shown.length ? 'Encore un coup de pouce' : 'Besoin d’un coup de pouce ?'} ({shown.length}/{total})
        </button>
      )}
    </div>
  );
}

export function useSolve(k: string) {
  const h = useHunt();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [shake, setShake] = useState(0);
  const submit = async (answer: string) => (await submitFull(answer))?.ok ?? false;
  const submitFull = async (answer: string): Promise<SolveResult | null> => {
    if (busy || !answer.trim()) return null;
    setBusy(true); setMsg(null);
    try {
      const r = await h.solve(k, answer);
      setMsg({ ok: r.ok, text: r.message ?? (r.ok ? 'Correct.' : 'Ce n’est pas ça.') });
      if (!r.ok) setShake((x) => x + 1);
      return r;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); setShake((x) => x + 1); play('ko');
      return null;
    } finally { setBusy(false); }
  };
  return { busy, msg, shake, submit, submitFull, setMsg };
}

/** Bloc d'énigme standard (code / texte / choix multiples). */
export function Puzzle({ k, dark = true }: { k: string; dark?: boolean }) {
  const h = useHunt();
  const n = h.node(k);
  const [value, setValue] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const s = useSolve(k);
  if (!n?.open) return null;
  const c = n.content as { prompt?: string; input?: string; length?: number; placeholder?: string; choices?: [string, string][] };
  const box = dark ? 'jb-card' : 'rounded-lg border border-[#b8a98a] bg-white/60 p-3 text-[#2b2116]';
  if (n.done) return (
    <div className={`${box} mt-4 flex gap-2 text-sm`}><CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--jb-green,#16a34a)]" />
      <div><p className="font-semibold">{n.title}</p>{n.solve_text && <p className="opacity-80">{n.solve_text}</p>}</div></div>
  );
  return (
    <div key={s.shake} className={`${box} mt-4 ${s.shake ? 'jb-shake' : ''}`}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider opacity-70">{n.title}</p>
      {c.prompt && <p className="mb-3 text-sm">{c.prompt}</p>}
      {c.input === 'multi' ? (
        <form onSubmit={(e) => { e.preventDefault(); void s.submit([...picked].sort().join(',')); }}>
          <div className="grid gap-2">
            {(c.choices ?? []).map(([v, label]) => (
              <label key={v} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${picked.includes(v) ? 'border-[var(--jb-amber)] bg-[#1d2a48]' : 'border-[var(--jb-line)]'}`}>
                <input type="checkbox" className="h-4 w-4 accent-amber-400" checked={picked.includes(v)}
                  onChange={(e) => setPicked((p) => e.target.checked ? [...p, v] : p.filter((x) => x !== v))} />{label}
              </label>
            ))}
          </div>
          <button type="submit" className="jb-btn mt-3" disabled={s.busy || picked.length === 0}>Valider le dossier</button>
        </form>
      ) : (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void s.submit(value); }}>
          <input className={`jb-input min-w-0 flex-1 ${c.input === 'code' ? 'jb-mono text-center tracking-[.5em]' : ''} ${dark ? '' : '!bg-white !text-[#2b2116]'}`}
            value={value} onChange={(e) => setValue(c.input === 'code' ? e.target.value.replace(/\D/g, '').slice(0, c.length ?? 8) : e.target.value)}
            inputMode={c.input === 'code' ? 'numeric' : 'text'} maxLength={c.input === 'code' ? c.length ?? 8 : 120} placeholder={c.input === 'code' ? '•'.repeat(c.length ?? 4) : c.placeholder}
            autoComplete="off" spellCheck={false} aria-label={n.title} />
          <button type="submit" className="jb-btn" disabled={s.busy || !value.trim()}>{s.busy ? '…' : 'Valider'}</button>
        </form>
      )}
      {s.msg && !s.msg.ok && <p className={`mt-2 text-sm ${dark ? 'text-[#ff8095]' : 'text-[#b4232f]'}`}>{s.msg.text}</p>}
      <Hints k={k} dark={dark} />
    </div>
  );
}
