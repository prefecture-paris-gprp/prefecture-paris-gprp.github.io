import { useRef, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { inFrame, newNonce, POPUP_PARAM, RELAY_MESSAGE } from '@/lib/framed';
import { getViewAs, setViewAs, supabase, supabaseConfigured, type ViewAs } from '@/lib/supabase';
import type { MyAssociation, MyCompany, Profile } from '@/types/db';

export interface MyBudgetAccount { account_id: string; code: string; name: string; role: 'responsable' | 'membre' }
/** Convoyeur de fonds dont le compte est collecteur (accès au seul espace Convoyage). */
export interface MyConvoy { company_id: string; code: string; name: string }
import { satisfies, type PermissionCheck } from './permissions';

/** Clé de la page à rouvrir après le retour de Discord. */
export const RETURN_KEY = 'auth-return-to';

interface AuthState {
  loading: boolean;
  session: Session | null;
  /** Compte dont on voit le site : la personne en aperçu, sinon soi-même. */
  userId: string | null;
  /** Personnel de la Préfecture (et non dirigeant d'entreprise ou membre d'un service public seulement). */
  isStaff: boolean;
  /** Aperçu « Voir en tant que » en cours (lecture seule). */
  viewAs: ViewAs | null;
  startViewAs: (target: string) => Promise<void>;
  stopViewAs: () => Promise<void>;
  profile: Profile | null;
  permissions: ReadonlySet<string>;
  companies: MyCompany[];
  /** Associations dont le compte fait partie du bureau. */
  associations: MyAssociation[];
  /** Comptes budgétaires (services publics) accessibles en tant que membre. */
  budgetAccounts: MyBudgetAccount[];
  /** Convoyeurs de fonds dont le compte est collecteur. */
  convoys: MyConvoy[];
  /** Accès au registre des radiations (Préfecture, services publics, personnel ajouté). */
  radiationAccess: boolean;
  /** Rôle Discord autorisé à déclarer un permis déposé dans la boîte aux lettres. */
  permisDepot: boolean;
  /** Accès à la version portable (droit, service public, entreprise ou rôle ouvert). */
  portableAccess: boolean;
  /** Compte de gestion : mode en cours (« admin » : tous les droits, hors RP ; « rp » : compte habituel). */
  siteManagerMode: 'admin' | 'rp' | null;
  /** Libellés du grade et du service du compte (affichage). */
  gradeName: string | null;
  serviceName: string | null;
  error: string | null;
  can: (check: PermissionCheck) => boolean;
  refresh: () => Promise<void>;
  /** returnTo : page à rouvrir après la connexion Discord (ex. espace citoyen). */
  signIn: (returnTo?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const DISCORD_TOKEN_KEY = 'discord-roles-token';

/** Connexion depuis une iframe : fenêtre Discord à part, code repris ici (message ou relais serveur). */
async function framedSignIn(base: string, setError: (m: string | null) => void) {
  const nonce = newNonce();
  const win = window.open('about:blank', 'connexion-discord', 'popup,width=520,height=780');
  const { data, error: e } = await supabase.auth.signInWithOAuth({ provider: 'discord',
    options: { redirectTo: `${base}?${POPUP_PARAM}=${nonce}`, scopes: 'identify guilds.members.read', skipBrowserRedirect: true } });
  if (e || !data?.url) { win?.close(); setError(e?.message ?? 'Connexion impossible'); return; }
  if (win) win.location.href = data.url;
  else window.open(data.url, '_blank');
  let done = false;
  const finish = async (code: string) => {
    if (done) return; done = true;
    window.removeEventListener('message', onMessage); window.clearInterval(timer);
    const { error: x } = await supabase.auth.exchangeCodeForSession(code);
    if (x) setError(x.message);
  };
  const onMessage = (ev: MessageEvent) => {
    const d = ev.data as { type?: string; nonce?: string; code?: string } | null;
    if (ev.origin === window.location.origin && d?.type === RELAY_MESSAGE && d.nonce === nonce && typeof d.code === 'string') void finish(d.code);
  };
  window.addEventListener('message', onMessage);
  const started = Date.now();
  const timer = window.setInterval(async () => {
    if (Date.now() - started > 300_000) { window.clearInterval(timer); window.removeEventListener('message', onMessage); return; }
    const { data: code } = await supabase.rpc('auth_relay_take', { p_nonce: nonce });
    if (typeof code === 'string' && code) void finish(code);
  }, 2000);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [permissions, setPermissions] = useState<ReadonlySet<string>>(new Set());
  const [radiationAccess, setRadiationAccess] = useState(false);
  const [permisDepot, setPermisDepot] = useState(false);
  const [portableAccess, setPortableAccess] = useState(false);
  const [siteManagerMode, setSiteManagerMode] = useState<'admin' | 'rp' | null>(null);
  const lastProviderToken = useRef<string | null>(null);
  const lastRolesRead = useRef(0);
  const [companies, setCompanies] = useState<MyCompany[]>([]);
  const [associations, setAssociations] = useState<MyAssociation[]>([]);
  const [budgetAccounts, setBudgetAccounts] = useState<MyBudgetAccount[]>([]);
  const [convoys, setConvoys] = useState<MyConvoy[]>([]);
  const [labels, setLabels] = useState<{ grade: string | null; service: string | null }>({ grade: null, service: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [viewAs] = useState<ViewAs | null>(() => getViewAs());
  const userId = session ? (viewAs?.id ?? session.user.id) : null;

  const load = useCallback(async (s: Session | null) => {
    try { await loadInner(s); } catch (e) { setError(String((e as Error)?.message ?? e)); setLoading(false); }
  }, []);
  const loadInner = async (s: Session | null) => {
    if (!s) {
      setProfile(null); setPermissions(new Set()); setRadiationAccess(false); setPermisDepot(false); setPortableAccess(false); setSiteManagerMode(null); setCompanies([]); setAssociations([]); setBudgetAccounts([]); setConvoys([]); setLoading(false);
      return;
    }
    // Une seule requête (my_context) ; ancienne lecture en 9 appels si la fonction est absente.
    const ctx = await supabase.rpc('my_context');
    if (!ctx.error && ctx.data && typeof ctx.data === 'object' && 'profile' in (ctx.data as object)) {
      const c = ctx.data as { profile: Profile | null; permissions?: string[]; companies?: MyCompany[]; budget_accounts?: MyBudgetAccount[]; convoys?: MyConvoy[];
        associations?: MyAssociation[]; radiation?: { prefecture: string | null; accounts: unknown[] } | null; permis_depot?: boolean;
        site_manager?: { mode?: 'admin' | 'rp' } | null; grade_name?: string | null; service_name?: string | null; portable?: boolean };
      setError(null);
      setProfile(c.profile ?? null);
      setPermissions(new Set((c.permissions ?? []).map(String)));
      setCompanies(c.companies ?? []);
      setBudgetAccounts(c.budget_accounts ?? []);
      setConvoys(c.convoys ?? []);
      setAssociations(c.associations ?? []);
      const rd = c.radiation ?? null;
      setRadiationAccess(!!rd && (!!rd.prefecture || (rd.accounts?.length ?? 0) > 0));
      setPermisDepot(c.permis_depot === true);
      setPortableAccess(c.portable === true);
      setSiteManagerMode(c.site_manager?.mode ?? null);
      const approvedAssigned = c.profile?.status === 'approved' && (c.profile.grade_id || c.profile.service_id);
      setLabels(approvedAssigned ? { grade: c.grade_name ?? null, service: c.service_name ?? null } : { grade: null, service: null });
      setLoading(false);
      return;
    }
    const [p, perms, comps, budgets, cvs, assocs, rad, depot, mgr] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', getViewAs()?.id ?? s.user.id).maybeSingle(),
      supabase.rpc('my_permissions'),
      supabase.rpc('my_companies'),
      supabase.rpc('my_budget_accounts'),
      supabase.rpc('my_convoys'),
      supabase.rpc('my_associations'),
      supabase.rpc('radiation_me'),
      supabase.rpc('permis_depot_me'),
      supabase.rpc('site_manager_me'),
    ]);
    if (p.error) setError(p.error.message);
    else setError(null);
    setProfile((p.data as Profile | null) ?? null);
    setPermissions(new Set(((perms.data as string[] | null) ?? []).map(String)));
    const myComps = (comps.data as MyCompany[] | null) ?? [];
    if (myComps.length > 0) {
      // Entreprises désignées convoyeurs de fonds (colonne absente avant la migration : ignoré).
      const cv = await supabase.from('companies').select('id').eq('convoyeur', true).in('id', myComps.map((c) => c.company_id));
      const ids = new Set(((cv.error ? [] : cv.data) as { id: string }[] | null ?? []).map((c) => c.id));
      for (const c of myComps) c.convoyeur = ids.has(c.company_id);
    }
    setCompanies(myComps);
    // Migration du budget absente : aucune erreur, simplement aucun compte.
    setBudgetAccounts((budgets.error ? null : (budgets.data as MyBudgetAccount[] | null)) ?? []);
    setConvoys((cvs.error ? null : (cvs.data as MyConvoy[] | null)) ?? []);
    setAssociations((assocs.error ? null : (assocs.data as MyAssociation[] | null)) ?? []);
    const rd = (rad.error ? null : rad.data) as { prefecture: string | null; accounts: unknown[] } | null;
    setRadiationAccess(!!rd && (!!rd.prefecture || (rd.accounts?.length ?? 0) > 0));
    setPermisDepot(!depot.error && depot.data === true);
    setSiteManagerMode(mgr.error ? null : ((mgr.data as { mode?: 'admin' | 'rp' } | null)?.mode ?? null));
    const prof = p.data as Profile | null;
    if (prof?.status === 'approved' && (prof.grade_id || prof.service_id)) {
      const [g, sv] = await Promise.all([
        prof.grade_id ? supabase.from('grades').select('name').eq('id', prof.grade_id).maybeSingle() : Promise.resolve({ data: null }),
        prof.service_id ? supabase.from('services').select('name').eq('id', prof.service_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      setLabels({ grade: (g.data as { name: string } | null)?.name ?? null, service: (sv.data as { name: string } | null)?.name ?? null });
    } else setLabels({ grade: null, service: null });
    setLoading(false);
  };

  // Lecture des rôles Discord par la fonction discord-roles, puis rechargement des droits.
  const readRoles = useCallback(async (pt: string, s: Session | null, reload = false) => {
    lastRolesRead.current = Date.now();
    try {
      const { data, error: fe } = await supabase.functions.invoke('discord-roles', { body: { provider_token: pt } });
      const d = data as { roles?: number; expired?: boolean } | null;
      if (d?.expired) { try { localStorage.removeItem(DISCORD_TOKEN_KEY); } catch { /* stockage indisponible */ } }
      if (d?.roles !== undefined) { if (reload) await load(s); }
      else if (fe) void supabase.rpc('discord_roles_client_note', { p_outcome: 'Appel de la fonction discord-roles en échec', p_detail: String(fe.message ?? fe).slice(0, 500) });
    } catch { /* rôles Discord non lus : sans effet sur la connexion */ }
  }, [load]);

  useEffect(() => {
    if (!supabaseConfigured) { setLoading(false); return; }
    // Lecture de la session bornée dans le temps : jamais d'écran de chargement sans fin.
    const stuck = window.setTimeout(() => { setError('Le chargement prend trop de temps. Vérifiez votre connexion puis rechargez la page.'); setLoading(false); }, 30_000);
    supabase.auth.getSession()
      .then(({ data }) => { setSession(data.session); return load(data.session); })
      .catch((e: unknown) => { setError(String((e as Error)?.message ?? e)); setLoading(false); })
      .finally(() => window.clearTimeout(stuck));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Différé : éviter un appel Supabase à l'intérieur du callback d'auth.
      setTimeout(() => void load(s), 0);
      // Juste après la connexion Discord : lecture des rôles sur le serveur (jeton Discord
      // disponible seulement à ce moment), puis rechargement des droits.
      const pt = s?.provider_token;
      if (pt && pt !== lastProviderToken.current) {
        lastProviderToken.current = pt;
        // Jeton Discord conservé dans ce navigateur pour relire les rôles régulièrement
        // (retrait d'un rôle pris en compte sans attendre la prochaine connexion).
        try { localStorage.setItem(DISCORD_TOKEN_KEY, pt); } catch { /* stockage indisponible */ }
        setTimeout(() => void readRoles(pt, s, true), 0);
      } else if (event === 'SIGNED_IN' && s && !pt) {
        // Diagnostic : connexion sans jeton Discord (les rôles ne peuvent pas être lus).
        setTimeout(() => { void supabase.rpc('discord_roles_client_note', { p_outcome: 'Connexion sans jeton Discord', p_detail: s.user.app_metadata?.provider ?? null }); }, 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load, readRoles]);

  // Relecture des rôles Discord : à l’ouverture, toutes les 10 minutes (onglet visible) et au retour sur l’onglet.
  useEffect(() => {
    if (!session || getViewAs()) return;
    const tick = () => {
      let pt: string | null = null;
      try { pt = localStorage.getItem(DISCORD_TOKEN_KEY); } catch { /* stockage indisponible */ }
      if (pt && Date.now() - lastRolesRead.current > 60_000) void readRoles(pt, session);
    };
    tick();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') tick(); }, 600_000);
    const onFocus = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onFocus); };
  }, [session, readRoles]);

  // Changement de statut ou de droits en temps réel (approbation, suspension).
  // Rafraîchissement de secours toutes les 5 minutes (onglet visible) si le temps réel échoue.
  useEffect(() => {
    if (!session || !userId) return;
    const ch = supabase
      .channel(`profile-${userId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        () => void load(session))
      .subscribe();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(session); }, 300_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(timer); };
  }, [session, userId, load]);

  const value = useMemo<AuthState>(() => ({
    loading, session, userId, viewAs, profile,
    isStaff: profile?.status === 'approved' && (!!profile.grade_id || !!profile.service_id || permissions.size > 0
      || ((profile.access_kind ?? 'prefecture') === 'prefecture' && companies.length === 0 && associations.length === 0 && budgetAccounts.length === 0 && convoys.length === 0)), permissions, companies, associations, budgetAccounts, convoys, radiationAccess, permisDepot, portableAccess, siteManagerMode, error, gradeName: labels.grade, serviceName: labels.service,
    can: (check) => profile?.status === 'approved' && satisfies(permissions, check),
    refresh: () => load(session),
    signIn: async (returnTo?: string) => {
      // Gardé dans localStorage (avec l'heure) : la connexion Discord peut revenir dans un autre onglet, surtout sur téléphone.
      try { if (returnTo) localStorage.setItem(RETURN_KEY, JSON.stringify({ to: returnTo, at: Date.now() })); else localStorage.removeItem(RETURN_KEY); } catch { /* stockage indisponible */ }
      const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}`;
      if (inFrame()) { await framedSignIn(redirectTo, setError); return; }
      const { error: e } = await supabase.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo, scopes: 'identify guilds.members.read' } });
      if (e) setError(e.message);
    },
    signOut: async () => { setViewAs(null); try { localStorage.removeItem(DISCORD_TOKEN_KEY); } catch { /* stockage indisponible */ } await supabase.auth.signOut(); },
    // Rechargement complet : aucune donnée de l'autre compte ne reste en mémoire.
    startViewAs: async (target: string) => {
      const { data, error: e } = await supabase.rpc('view_as_start', { p_target: target });
      if (e) throw e;
      setViewAs(data as ViewAs);
      window.location.assign(import.meta.env.BASE_URL);
    },
    stopViewAs: async () => {
      setViewAs(null);
      await supabase.rpc('view_as_stop');
      window.location.assign(`${import.meta.env.BASE_URL}admin/apercu`);
    },
  }), [loading, session, userId, viewAs, profile, permissions, companies, associations, budgetAccounts, convoys, radiationAccess, permisDepot, portableAccess, siteManagerMode, error, labels, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
