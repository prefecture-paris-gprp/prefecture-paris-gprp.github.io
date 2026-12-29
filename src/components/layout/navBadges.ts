import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getViewAs, supabase } from '@/lib/supabase';

const pathOf = (link: string) => link.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';

/** Onglet du menu concerné par un lien : le plus long onglet qui le contient (« /budget?onglet=… » → « /budget »). */
export function navTargetOf(link: string, targets: string[]): string | null {
  const path = pathOf(link);
  let best: string | null = null;
  for (const t of targets) {
    if (t === '/' || t === '/notifications') continue;
    if ((path === t || path.startsWith(`${t}/`)) && (!best || t.length > best.length)) best = t;
  }
  if (best) return best;
  // Fiche d'un élément (« /association/… », « /entreprise/… ») : compte sur la liste (« /associations », « /entreprises »).
  const plural = `/${path.split('/')[1]}s`;
  return path.split('/').length > 2 && targets.includes(plural) ? plural : null;
}

/** Nombre de notifications non lues par onglet du menu ; ouvrir l'onglet les marque comme lues. */
export function useNavBadges(targets: string[], pathname: string, refreshKey: unknown) {
  const [items, setItems] = useState<{ id: string; link: string }[]>([]);
  const key = targets.join('|');
  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('id, link').is('read_at', null).not('link', 'is', null)
      .order('created_at', { ascending: false }).limit(1000);
    setItems((data ?? []) as { id: string; link: string }[]);
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const byTarget = useMemo(() => {
    const m = new Map<string, string[]>();
    const list = key ? key.split('|') : [];
    for (const n of items) {
      const t = navTargetOf(n.link, list);
      if (t) m.set(t, [...(m.get(t) ?? []), n.id]);
    }
    return m;
  }, [items, key]);

  // Onglet ouvert : ses notifications passent en lues (pas en mode « voir comme »).
  const marking = useRef(false);
  useEffect(() => {
    if (getViewAs() || marking.current) return;
    const t = navTargetOf(pathname, key ? key.split('|') : []);
    // Sur la liste elle-même : tout l'onglet ; sur une fiche : seulement les notifications de cette fiche.
    const onTab = !!t && (pathname === t || pathname.startsWith(`${t}/`));
    const ids = t ? (onTab ? byTarget.get(t) : items.filter((n) => t === navTargetOf(n.link, key.split('|')) && (pathOf(n.link) === pathname || pathOf(n.link).startsWith(`${pathname}/`))).map((n) => n.id)) : undefined;
    if (!ids?.length) return;
    marking.current = true;
    setItems((cur) => cur.filter((n) => !ids.includes(n.id)));
    void supabase.rpc('mark_notifications', { p_ids: ids, p_read: true }).then(() => { marking.current = false; });
  }, [pathname, byTarget, key, items]);

  return (to: string) => byTarget.get(to)?.length ?? 0;
}
