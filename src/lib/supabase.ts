import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { popupNonce } from './framed';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Vrai si les variables publiques Supabase sont configurées. */
export const supabaseConfigured = Boolean(url && anonKey);

// La clé « anon » est publique par conception : la sécurité repose sur la RLS
// et les fonctions serveur. Aucune clé privilégiée n'est présente côté client.
export const supabase: SupabaseClient = createClient(url ?? 'http://invalid.local', anonKey ?? 'invalid', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !popupNonce(), flowType: 'pkce' },
  global: { fetch: viewAsFetch },
});

// -----------------------------------------------------------------------------
// Aperçu « Voir en tant que » (permission admin.view_as) : propre à l'onglet.
// Chaque requête de l'API porte l'en-tête x-view-as ; le serveur vérifie
// l'aperçu ouvert, prend l'identité de la personne et interdit toute écriture.
// -----------------------------------------------------------------------------
export interface ViewAs { id: string; name: string }
const VIEW_AS_KEY = 'view-as';

export function getViewAs(): ViewAs | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_AS_KEY) ?? 'null') as ViewAs | null;
    return v && typeof v.id === 'string' && typeof v.name === 'string' ? v : null;
  } catch { return null; }
}

export function setViewAs(v: ViewAs | null) {
  try { if (v) sessionStorage.setItem(VIEW_AS_KEY, JSON.stringify(v)); else sessionStorage.removeItem(VIEW_AS_KEY); } catch { /* stockage indisponible */ }
}

async function viewAsFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const v = getViewAs();
  const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!v || !target.includes('/rest/v1/') || target.includes('/rpc/view_as_')) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('x-view-as', v.id);
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 || res.status === 403) {
    // Aperçu expiré ou fermé ailleurs : retour à son propre compte.
    const body = await res.clone().text().catch(() => '');
    if (body.includes('VIEW_AS_ENDED')) { setViewAs(null); window.location.reload(); }
  }
  return res;
}
