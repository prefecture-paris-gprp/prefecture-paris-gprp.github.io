// Séquence d'activation : signal intercepté, identifiant vérifié côté serveur,
// transmission piratée puis message de Jean.
import { useEffect, useRef, useState } from 'react';
import { jb, writeNum, type JbState } from './api';
import { JbStyle } from './Style';
import { play } from './sound';
import { useTyped } from './useTyped';

type Step = 'boot' | 'ask' | 'glitch' | 'message' | 'denied';

const BOOT = "> RÉCEPTION D'UN SIGNAL NON IDENTIFIÉ…\n> SOURCE : BUREAU 404 (?)\n> CHIFFREMENT : AMATEUR\n> UN AGENT DE LA PRÉFECTURE A DISPARU.\n> IDENTIFIANT DE L'AGENT DISPARU :";

export default function Activation({ uid, onClose }: { uid: string; onClose: (ok: boolean) => void }) {
  const [step, setStep] = useState<Step>('boot');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [state, setState] = useState<JbState | null>(null);
  const [boot, bootDone, skipBoot] = useTyped(BOOT, 22, step === 'boot');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { play('glitch'); }, []);
  useEffect(() => { if (bootDone && step === 'boot') setStep('ask'); }, [bootDone, step]);
  useEffect(() => { if (step === 'ask') input.current?.focus(); }, [step]);
  useEffect(() => {
    if (step !== 'glitch') return;
    play('glitch');
    const id = window.setTimeout(() => setStep('message'), 1500);
    return () => window.clearTimeout(id);
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async () => {
    if (!code.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await jb.activate(code);
      if (r.ok && r.state) { setState(r.state); setStep('glitch'); }
      else { setError(r.message ?? 'IDENTIFIANT INCONNU.'); setShake((x) => x + 1); play('ko'); }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (/brouill/i.test(m)) setStep('denied'); else { setError(m.toUpperCase()); play('ko'); }
    } finally { setBusy(false); }
  };

  const p = state?.progress;
  const chapterNode = state?.nodes?.find((n) => n.kind === 'chapitre' && n.chapter === (p?.chapter ?? 1));
  const resumed = !!p && (p.found.length > 0 || p.chapter > 1);
  const message = resumed
    ? `Vous revoilà. Je savais que vous reviendriez.\n\nVotre enquête reprend au chapitre ${p.chapter} : « ${chapterNode?.title ?? ''} ».\n\nObjectif : ${String(chapterNode?.content.goal ?? '')}\n\n— J.`
    : String(state?.nodes?.find((n) => n.key === 'c1')?.content.intro ?? '');
  const [typed, typedDone, skipTyped] = useTyped(message, 16, step === 'message');

  const accept = () => {
    if (p) writeNum(`jb-seen:${uid}`, Math.max(p.chapter, 1));
    play('chapter');
    onClose(true);
  };

  return (
    <div className="jb-root jb-term" role="dialog" aria-modal="true" aria-label="Signal intercepté">
      <JbStyle />
      {step === 'glitch' && <div className="jb-glitch" />}
      <div key={shake} className={`jb-term-box ${shake ? 'jb-shake' : ''}`} onClick={() => { if (step === 'boot') skipBoot(); if (step === 'message' && !typedDone) skipTyped(); }}>
        <div className="mb-3 flex items-center justify-between gap-2 text-[11px] uppercase tracking-[.2em] text-[#1f9d5c]">
          <span>Canal 404 · transmission non sécurisée</span>
          <button type="button" className="rounded px-2 py-1 hover:bg-[#0c2a1a]" onClick={(e) => { e.stopPropagation(); onClose(false); }}>Ignorer ✕</button>
        </div>
        {(step === 'boot' || step === 'ask') && (
          <>
            <pre className="whitespace-pre-wrap">{step === 'boot' ? boot : BOOT}</pre>
            {step === 'ask' && (
              <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <input ref={input} className="jb-term-input" value={code} onChange={(e) => setCode(e.target.value)} maxLength={60}
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Identifiant de l'agent disparu" placeholder="_" />
                {error && <p className="mt-2 text-[#ff6b81]">&gt; {error}</p>}
                <div className="mt-4 flex justify-end">
                  <button type="submit" disabled={busy || !code.trim()} className="rounded border border-[#1f6f4a] px-3 py-1.5 hover:bg-[#0c2a1a] disabled:opacity-40">
                    {busy ? 'DÉCHIFFREMENT…' : 'TRANSMETTRE ↵'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
        {step === 'glitch' && (
          <p className="py-10 text-center text-xl"><span className="jb-glitch-text" data-text="TRANSMISSION PIRATÉE">TRANSMISSION PIRATÉE</span></p>
        )}
        {step === 'message' && (
          <div>
            <p className="mb-1 text-center text-xs tracking-[.3em] text-[#ff6b81]">OPÉRATION JEAN BINOCLE — DOSSIER CLASSIFIÉ</p>
            <p className="mb-4 text-center text-[11px] italic text-[#1f9d5c]">Il en savait trop sur les impôts.</p>
            <pre className={`min-h-[12rem] whitespace-pre-wrap font-[inherit] text-[#b6ffd6] ${typedDone ? '' : 'jb-caret'}`}>{typed}</pre>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {typedDone && <button type="button" onClick={(e) => { e.stopPropagation(); accept(); }}
                className="jb-glow rounded bg-[#3ddc84] px-4 py-2 font-bold text-[#03140a]">{resumed ? "REPRENDRE L'ENQUÊTE" : 'ACCEPTER LA MISSION'}</button>}
            </div>
          </div>
        )}
        {step === 'denied' && (
          <div className="py-6 text-center">
            <p className="text-lg">&gt; SIGNAL BROUILLÉ.</p>
            <p className="mt-2 text-sm text-[#1f9d5c]">Ce canal est réservé au personnel de la Préfecture.</p>
            <button type="button" className="mt-4 rounded border border-[#1f6f4a] px-3 py-1.5" onClick={() => onClose(false)}>FERMER</button>
          </div>
        )}
      </div>
    </div>
  );
}
