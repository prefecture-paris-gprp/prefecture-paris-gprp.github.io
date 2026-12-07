import { useEffect } from 'react';
import { useHunt } from './ctx';

/** Marque un document comme consulté (une fois, côté serveur). */
export function useViewed(key: string | null | undefined) {
  const h = useHunt();
  const n = key ? h.node(key) : undefined;
  const need = !!n && n.kind === 'document' && n.open && !n.done;
  useEffect(() => { if (need && key) h.view(key); }, [need, key, h]);
}
