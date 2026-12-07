// Point d'entrée de l'Opération Jean Binocle (easter egg).
// Mode coupé : rien n'est affiché ni chargé, aucune requête ; seul un écouteur
// discret repère le mécanisme d'activation (7 touches rapides sur le logo, ou
// le mot « binocle » tapé au clavier hors d'un champ de saisie).
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { readMode, writeMode } from './api';

const Activation = lazy(() => import('./Activation'));
const Hunt = lazy(() => import('./Hunt'));

const TAPS = 7, WINDOW_MS = 4000, WORD = 'binocle';

export function JeanBinocle() {
  const { session, isStaff, viewAs } = useAuth();
  const uid = session?.user.id ?? null;
  const enabled = !!uid && isStaff && !viewAs;
  const [modeOf, setModeOf] = useState<{ uid: string | null; on: boolean }>(() => ({ uid, on: readMode(uid) }));
  const [activating, setActivating] = useState(false);
  const mode = modeOf.uid === uid ? modeOf.on : readMode(uid);

  useEffect(() => {
    if (!enabled || mode || activating) return;
    let taps: number[] = [];
    let typed = '';
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest?.('img[src$="logo.png"]')) return;
      const now = Date.now();
      taps = [...taps.filter((x) => now - x < WINDOW_MS), now];
      if (taps.length >= TAPS) { taps = []; setActivating(true); }
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || e.key.length !== 1) return;
      typed = (typed + e.key.toLowerCase()).slice(-WORD.length);
      if (typed === WORD) { typed = ''; setActivating(true); }
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('keydown', onKey); };
  }, [enabled, mode, activating]);

  const setMode = useCallback((on: boolean) => {
    if (!uid) return;
    writeMode(uid, on);
    setModeOf({ uid, on });
  }, [uid]);

  if (!enabled || !uid) return null;
  return (
    <Suspense fallback={null}>
      {activating && !mode && <Activation uid={uid} onClose={(ok) => { setActivating(false); if (ok) setMode(true); }} />}
      {mode && <Hunt uid={uid} onQuit={() => setMode(false)} />}
    </Suspense>
  );
}
