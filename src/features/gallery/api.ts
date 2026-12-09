import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export type Audience = 'tous' | 'prefecture' | 'services_prefecture' | 'entreprises' | 'services_publics';
export interface GalleryImage {
  id: string; path: string; caption: string | null; audience: Audience; service_ids: string[]; account_ids: string[];
  active: boolean; sort_order: number; author_name: string | null; created_at: string;
}
export interface GalleryItem extends GalleryImage { url: string }

export const AUDIENCE_LABEL: Record<Audience, string> = {
  tous: 'Tout le monde', prefecture: 'Agents de la Préfecture', services_prefecture: 'Certains services de la Préfecture',
  entreprises: 'Entreprises', services_publics: 'Services publics',
};

/** Images visibles (filtrées par le serveur) avec une adresse signée temporaire. */
export async function loadGallery(includeInactive = false): Promise<GalleryItem[]> {
  const { data, error } = await supabase.from('gallery_images').select('*').order('sort_order').order('created_at', { ascending: false });
  if (error) return [];
  const rows = ((data ?? []) as GalleryImage[]).filter((r) => includeInactive || r.active);
  if (rows.length === 0) return [];
  const signed = (await supabase.storage.from('gallery').createSignedUrls(rows.map((r) => r.path), 3600)).data ?? [];
  const url = new Map(signed.filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));
  return rows.filter((r) => url.has(r.path)).map((r) => ({ ...r, url: url.get(r.path)! }));
}

// Partagé entre le cadre du menu, l'accueil et la page Galerie : un seul chargement.
let cache: { at: number; p: Promise<GalleryItem[]> } | null = null;
const listeners = new Set<() => void>();
export function refreshGallery() { cache = null; listeners.forEach((l) => l()); }

export function useGallery(enabled = true): GalleryItem[] {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => { const l = () => setTick((t) => t + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  useEffect(() => {
    if (!enabled) { setItems([]); return; }
    let alive = true;
    // Les adresses signées valent 1 h : on recharge au-delà de 45 min.
    if (!cache || Date.now() - cache.at > 45 * 60_000) cache = { at: Date.now(), p: loadGallery() };
    cache.p.then((r) => { if (alive) setItems(r); }).catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [enabled, tick]);
  return items;
}
