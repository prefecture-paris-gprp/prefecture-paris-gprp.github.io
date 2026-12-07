import { useEffect, useState } from 'react';
import { play } from './sound';

/** Texte qui s'écrit progressivement (effet machine à écrire). */
export function useTyped(text: string, speed = 18, enabled = true): [string, boolean, () => void] {
  const [n, setN] = useState(0);
  const [prev, setPrev] = useState(text);
  if (prev !== text) { setPrev(text); setN(0); }
  useEffect(() => {
    if (!enabled || n >= text.length) return;
    const id = window.setTimeout(() => { setN((x) => Math.min(text.length, x + 2)); if (n % 12 === 0) play('type'); }, speed);
    return () => window.clearTimeout(id);
  }, [n, text, speed, enabled]);
  return [text.slice(0, n), n >= text.length, () => setN(text.length)];
}
