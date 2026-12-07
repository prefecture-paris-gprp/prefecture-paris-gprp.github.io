// Épilogue : intervention mise en scène, message final de Jean, écran de réussite.
import { useEffect, useState } from 'react';
import { Award, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { useHunt } from './ctx';
import { BADGES, duration } from './api';
import { play } from './sound';
import { useTyped } from './useTyped';

export function Epilogue({ onClose }: { onClose: () => void }) {
  const h = useHunt();
  const { profile } = useAuth();
  const ep = h.node('c8');
  const steps = (ep?.content.steps ?? []) as string[];
  const [n, setN] = useState(0);
  const [phase, setPhase] = useState<'steps' | 'final' | 'success'>('steps');
  const [finalText, finalDone, skip] = useTyped(String(ep?.content.final ?? ''), 24, phase === 'final');
  useEffect(() => {
    if (phase !== 'steps') return;
    if (n >= steps.length) { const id = window.setTimeout(() => setPhase('final'), 1600); return () => window.clearTimeout(id); }
    play(n === 0 ? 'chapter' : 'click');
    const id = window.setTimeout(() => setN((x) => x + 1), n === 0 ? 1800 : 1500);
    return () => window.clearTimeout(id);
  }, [n, phase, steps.length]);
  useEffect(() => { if (phase === 'success') play('item'); }, [phase]);

  const p = h.state.progress!;
  const badge = p.badge ? BADGES[p.badge] : null;
  const secs = p.finished_at ? (new Date(p.finished_at).getTime() - new Date(p.started_at).getTime()) / 1000 : 0;
  const name = profile?.rp_name ?? 'enquêteur';
  return (
    <div className="jb-chapter" role="dialog" aria-modal="true" aria-label="Épilogue">
      <button type="button" className="jb-x absolute right-3 top-3" onClick={onClose} aria-label="Fermer"><X className="h-5 w-5" /></button>
      <div className="w-full max-w-xl">
        {phase === 'steps' && (
          <div className="text-left">
            <p className="mb-6 text-center text-2xl font-black text-[#ff6b81] sm:text-3xl"><span className="jb-glitch-text" data-text={steps[0]}>{steps[0]}</span></p>
            <ul className="jb-mono space-y-3 text-sm text-[#b6ffd6]">
              {steps.slice(1, n).map((s) => <li key={s} className="jb-new">{s}</li>)}
            </ul>
            <button type="button" className="mt-6 text-xs text-[var(--jb-muted)] underline" onClick={() => { setN(steps.length); setPhase('final'); }}>Passer</button>
          </div>
        )}
        {phase === 'final' && (
          <div onClick={skip}>
            <p className="mb-4 text-xs tracking-[.3em] text-[var(--jb-muted)]">DERNIER MESSAGE DE JEAN</p>
            <p className={`jb-hand whitespace-pre-line text-left text-xl leading-relaxed text-[#fdf6e3] ${finalDone ? '' : 'jb-caret'}`}>{finalText}</p>
            {finalDone && <button type="button" className="jb-btn jb-glow mt-8" onClick={() => setPhase('success')}>Voir le rapport final</button>}
          </div>
        )}
        {phase === 'success' && (
          <div>
            <p className="text-xs tracking-[.3em] text-[var(--jb-green)]">OPÉRATION RÉUSSIE</p>
            <h2 className="mt-2 text-2xl font-bold">Bravo, {name} !</h2>
            <p className="mt-2 text-sm text-[var(--jb-muted)]">
              {p.hints_used === 0 ? 'Sans la moindre aide. Jean envisage de vous offrir un croissant (un vrai).'
                : p.hints_used <= 3 ? 'Avec à peine un coup de pouce. Du travail d’orfèvre.'
                : 'Un peu aidé, mais Jean est libre. C’est tout ce qui compte (et Odile a retrouvé ses croissants).'}
            </p>
            {badge && (
              <div className={`mx-auto my-6 flex w-fit items-center gap-3 rounded-2xl bg-gradient-to-br px-5 py-3 shadow-xl ${badge.tone} jb-new`}>
                <Award className="h-8 w-8" /><span className="text-left"><span className="block text-[10px] font-bold uppercase tracking-widest opacity-70">Badge de profil</span><span className="text-lg font-black">{badge.label}</span></span>
              </div>
            )}
            <dl className="mx-auto grid max-w-sm grid-cols-2 gap-2 text-sm">
              {[['Temps', duration(secs)], ['Indices trouvés', `${p.found.length} / ${p.total_traces}`], ['Documents consultés', `${p.viewed.length} / ${p.total_documents}`],
                ['Aides utilisées', String(p.hints_used)], ['Fausses pistes', String(p.false_leads)], ['Codes validés', String(p.codes.length)]].map(([k, v]) => (
                <div key={k} className="jb-card"><dt className="text-xs text-[var(--jb-muted)]">{k}</dt><dd className="text-lg font-bold">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-[var(--jb-muted)]">Le badge apparaît sur « Mon espace ». Vous pouvez quitter l’opération : le site redevient normal.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" className="jb-btn" onClick={onClose}>Continuer à explorer</button>
              <button type="button" className="jb-btn jb-btn-red" onClick={h.quit}>QUITTER L’OPÉRATION</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
