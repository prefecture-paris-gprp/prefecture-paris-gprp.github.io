import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { popupNonce } from './framed';
import { isPortable, PORTABLE_STORAGE_KEY } from './portableMode';

const portable = isPortable();

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Vrai si les variables publiques Supabase sont configurées. */
export const supabaseConfigured = Boolean(url && anonKey);

// La clé « anon » est publique par conception : la sécurité repose sur la RLS
// et les fonctions serveur. Aucune clé privilégiée n'est présente côté client.
/**
 * Verrou de session propre à l'onglet. Le verrou du navigateur (Web Locks) utilisé par défaut
 * peut rester pris quand le téléphone suspend l'appli en arrière-plan : au retour, la lecture
 * de la session attend sans fin et l'écran de chargement ne disparaît plus. Ici, une opération
 * qui ne rend pas la main en 15 s libère le verrou pour les suivantes.
 */
export const REQUEST_TIMEOUT_MS = 25_000;
const tabLocks = new Map<string, Promise<unknown>>();
export async function tabLock<R>(name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> {
  const prev = tabLocks.get(name) ?? Promise.resolve();
  const wait = Promise.race([prev.catch(() => undefined), new Promise((r) => setTimeout(r, 15_000))]);
  const run = wait.then(fn);
  const done = run.catch(() => undefined);
  tabLocks.set(name, done);
  void done.then(() => { if (tabLocks.get(name) === done) tabLocks.delete(name); });
  return run;
}

export const supabase: SupabaseClient = createClient(url ?? 'http://invalid.local', anonKey ?? 'invalid', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !popupNonce() && !portable, flowType: 'pkce', lock: tabLock,
    // Version portable : session distincte de celle du site principal.
    ...(portable ? { storageKey: PORTABLE_STORAGE_KEY } : {}) },
  global: { fetch: timedFetch },
});

/** Délai maximal des requêtes de données et de connexion : une connexion mobile coupée
 *  ou une requête perdue en arrière-plan ne doit pas bloquer l'appli indéfiniment. */
function timedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (init?.signal || !(target.includes('/rest/v1/') || target.includes('/auth/v1/'))) return viewAsFetch(input, init);
  return viewAsFetch(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).then(portableCheck);
}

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

/** Appareil portable révoqué (ou accès retiré) : la session est oubliée et l'écran de code réaffiché. */
async function portableCheck(res: Response): Promise<Response> {
  if (portable && (res.status === 401 || res.status === 403)) {
    const body = await res.clone().text().catch(() => '');
    if (body.includes('PORTABLE_REVOKED')) {
      try { localStorage.removeItem(PORTABLE_STORAGE_KEY); } catch { /* stockage indisponible */ }
      window.location.reload();
    }
  }
  return res;
}
