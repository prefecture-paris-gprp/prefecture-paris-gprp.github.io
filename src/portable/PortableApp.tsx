import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Building2, CarFront, Coins, KeyRound, LogOut, Smartphone, UserX } from 'lucide-react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ToastProvider } from '@/components/ui/Toast';
import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { RequirePermission } from '@/auth/guards';
import type { PermissionCheck } from '@/auth/permissions';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Alert } from '@/components/ui/Feedback';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { PORTABLE_BASE } from '@/lib/portableMode';
import { CompaniesPage } from '@/features/companies/CompaniesPage';
import { CompanyPage } from '@/features/companies/CompanyPage';
import { DeclarationsPage } from '@/features/fiscal/DeclarationsPage';
import { DeclarationTrackingPage } from '@/features/fiscal/DeclarationTrackingPage';
import { RecoveryTrackingPage } from '@/features/fiscal/RecoveryTrackingPage';
import { ControlsPage } from '@/features/mgmt/FinanceExtraPages';
import { PermisPage } from '@/features/permis/PermisPage';
import { PermisDepotPage } from '@/features/permis/PermisDepotPage';
import { SuspensionsPage } from '@/features/permis/SuspensionsPage';
import { HistoriquePage } from '@/features/permis/HistoriquePage';
import { RadiationsPage } from '@/features/radiations/RadiationsPage';
import { RadiationPage } from '@/features/radiations/RadiationPage';

const FINANCE: PermissionCheck = { any: ['finance.read', 'finance.declarations'] };
const PERMIS: PermissionCheck = { any: ['permis.read', 'permis.write', 'permis.decide'] };

/** Entreprises de la personne ouvertes à la version portable (réglage par entreprise). */
const PortableCompanies = createContext<string[]>([]);
function useMyPortableCompanies() {
  const { companies } = useAuth();
  const ids = useContext(PortableCompanies);
  return companies.filter((c) => ids.includes(c.company_id));
}

/** Version portable : téléphone en jeu, connexion par code à usage unique. */
export function PortableApp() {
  return (
    <ErrorBoundary>
      <BrowserRouter basename={PORTABLE_BASE} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ToastProvider>
          <AuthProvider>
            <PortableGate />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

function PortableGate() {
  const { loading, session, profile } = useAuth();
  const [device, setDevice] = useState<{ ok: boolean; allowed?: boolean; companies?: string[]; error?: string } | null>(null);
  useEffect(() => {
    if (!session) { setDevice(null); return; }
    void (async () => {
      const { error } = await supabase.rpc('portable_ping');
      if (error) { setDevice({ ok: false, error: error.message }); return; }
      const { data, error: ae } = await supabase.rpc('portable_my_access');
      const a = data as { allowed?: boolean; companies?: string[] } | null;
      setDevice(ae ? { ok: false, error: ae.message } : { ok: true, allowed: !!a?.allowed, companies: a?.companies ?? [] });
    })();
  }, [session]);

  if (loading) return <FullPageSpinner />;
  if (!session) return <CodeScreen />;
  if (!device || !profile) return <FullPageSpinner />;
  if (!device.ok || !device.allowed || profile.status !== 'approved') {
    return <CodeScreen notice={device.error ?? 'Ce compte n’a plus accès à la version portable.'} reset />;
  }
  return (
    <PortableCompanies.Provider value={device.companies ?? []}>
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route element={<RequirePermission check={{ any: ['finance.read', 'companies.manage'] }} />}>
          <Route path="entreprises" element={<CompaniesPage />} />
        </Route>
        <Route path="entreprise/:id" element={<CompanyPage />} />
        <Route element={<RequirePermission check={FINANCE} />}>
          <Route path="fiscalite/declarations" element={<DeclarationsPage />} />
          <Route path="fiscalite/declarations/:id" element={<DeclarationsPage />} />
          <Route path="fiscalite/suivi" element={<DeclarationTrackingPage />} />
          <Route path="fiscalite/relances" element={<RecoveryTrackingPage />} />
        </Route>
        <Route element={<RequirePermission check={{ any: ['finance.controls'] }} />}>
          <Route path="fiscalite/controles" element={<ControlsPage />} />
        </Route>
        <Route element={<RequirePermission check={PERMIS} />}>
          <Route path="permis" element={<PermisPage />} />
        </Route>
        <Route path="permis/depot" element={<PermisDepotPage />} />
        <Route path="permis/suspensions" element={<SuspensionsPage />} />
        <Route path="permis/historique" element={<HistoriquePage />} />
        <Route path="radiations" element={<RadiationsPage />} />
        <Route path="radiations/:id" element={<RadiationPage />} />
        <Route path="*" element={<NotHere />} />
      </Route>
    </Routes>
    </PortableCompanies.Provider>
  );
}

/** Connexion de l'appareil : identifiant + mot de passe (créés sur le site) ou code généré sur le site. */
function CodeScreen({ notice, reset }: { notice?: string; reset?: boolean }) {
  const [mode, setMode] = useState<'login' | 'code'>(() => { try { return localStorage.getItem('portable-mode') === 'code' ? 'code' : 'login'; } catch { return 'login'; } });
  const [code, setCode] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (reset) void supabase.auth.signOut({ scope: 'local' }); }, [reset]);
  const choose = (m: 'login' | 'code') => { setMode(m); setError(null); try { localStorage.setItem('portable-mode', m); } catch { /* stockage indisponible */ } };
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const body = mode === 'login' ? { login, password, label } : { code, label };
      const { data, error: fe } = await supabase.functions.invoke('portable-pair', { body });
      const d = data as { access_token?: string; refresh_token?: string; error?: string } | null;
      if (!d?.access_token || !d.refresh_token) {
        let msg = d?.error ?? null;
        if (!msg && fe && 'context' in fe) { try { msg = ((await (fe.context as Response).json()) as { error?: string }).error ?? null; } catch { /* réponse illisible */ } }
        throw new Error(msg ?? (mode === 'login' ? 'Identifiant ou mot de passe incorrect' : 'Code invalide ou expiré'));
      }
      const { error: se } = await supabase.auth.setSession({ access_token: d.access_token, refresh_token: d.refresh_token });
      if (se) throw se;
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const tab = (m: 'login' | 'code', text: string) => (
    <button type="button" onClick={() => choose(m)} className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${mode === m ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>{text}</button>);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <img src="/logo.png" alt="" className="h-10 w-10 object-contain" />
          <div className="leading-tight"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Préfecture de Police</p><p className="font-semibold">Version portable</p></div>
        </div>
        {notice && <div className="mb-3"><Alert tone="warning">{notice}</Alert></div>}
        <div className="mb-3 flex gap-1 rounded-xl bg-surface-2 p-1">{tab('login', 'Identifiant')}{tab('code', 'Code du site')}</div>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {mode === 'login' ? (<>
            <p className="text-sm text-muted">Identifiant et mot de passe créés sur le site principal, dans <strong>Version portable</strong>.</p>
            <TextField label="Identifiant" value={login} autoComplete="username" autoCapitalize="none" maxLength={32} onChange={(e) => setLogin(e.target.value.toLowerCase())} />
            <TextField label="Mot de passe" type="password" value={password} autoComplete="current-password" maxLength={72} onChange={(e) => setPassword(e.target.value)} />
          </>) : (<>
            <p className="text-sm text-muted">Sur le site principal, ouvrez <strong>Version portable</strong> (menu ou profil) et générez un code.</p>
            <TextField label="Code de connexion" value={code} autoComplete="one-time-code" maxLength={9} placeholder="ABCD 2345"
              onChange={(e) => setCode(e.target.value.toUpperCase())} className="field-input font-mono text-lg tracking-[0.2em]" />
          </>)}
          <TextField label="Nom de cet appareil (facultatif)" value={label} maxLength={60} placeholder="Téléphone de service" onChange={(e) => setLabel(e.target.value)} />
          {error && <div className="mb-3"><Alert tone="danger">{error}</Alert></div>}
          <Button type="submit" className="w-full" loading={busy}
            disabled={mode === 'login' ? login.trim().length < 3 || password.length < 1 : code.replace(/[^A-Za-z0-9]/g, '').length < 8}><KeyRound /> Se connecter</Button>
        </form>
      </div>
    </div>
  );
}

function Shell() {
  const { profile, can, permisDepot, radiationAccess } = useAuth();
  const myCompanies = useMyPortableCompanies();
  const [leaving, setLeaving] = useState(false);
  const location = useLocation();
  const tabs = [
    { to: '/impots', match: ['/impots', '/entreprise', '/fiscalite'], label: 'Impôts', icon: Coins, show: can(FINANCE) || can({ any: ['finance.controls', 'companies.manage'] }) || myCompanies.length > 0 },
    { to: '/retentions', match: ['/retentions', '/permis'], label: 'Rétentions', icon: CarFront, show: permisDepot || can(PERMIS) },
    { to: '/radiations', match: ['/radiations'], label: 'Radiations', icon: UserX, show: radiationAccess },
  ].filter((t) => t.show);
  const leave = async () => {
    setLeaving(true);
    try {
      const { data } = await supabase.rpc('portable_ping');
      const id = (data as { id?: string } | null)?.id;
      if (id) await supabase.rpc('portable_device_revoke', { p_id: id });
    } finally { await supabase.auth.signOut({ scope: 'local' }); window.location.reload(); }
  };
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur">
        <Link to="/" className="flex min-w-0 flex-1 items-center gap-2">
          <img src="/logo.png" alt="" className="h-7 w-7 object-contain" />
          <span className="truncate text-sm font-semibold">{profile?.rp_name ?? 'Préfecture'}</span>
        </Link>
        <button type="button" disabled={leaving} onClick={() => { if (window.confirm('Déconnecter cet appareil ? Un nouveau code sera nécessaire.')) void leave(); }}
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-danger hover:bg-danger/10"><LogOut className="h-4 w-4" /> Déconnecter</button>
      </header>
      <SubNav />
      <main className="mx-auto w-full max-w-5xl flex-1 px-3 pb-24 pt-4"><Outlet /></main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t border-border bg-surface" style={{ gridTemplateColumns: `repeat(${Math.max(tabs.length, 1)}, minmax(0, 1fr))` }}>
        {tabs.map((t) => {
          const active = t.match.some((m) => location.pathname === m || location.pathname.startsWith(`${m}/`) || (m === '/impots' && location.pathname.startsWith('/entreprises')));
          return (
            <NavLink key={t.to} to={t.to} className={`flex flex-col items-center gap-0.5 py-2 text-xs ${active ? 'font-semibold text-primary' : 'text-muted'}`}>
              <t.icon className="h-5 w-5" />{t.label}
            </NavLink>);
        })}
      </nav>
    </div>
  );
}

/** Sous-onglets de la section ouverte. */
function SubNav() {
  const { can, permisDepot } = useAuth();
  const { pathname } = useLocation();
  const section = pathname.startsWith('/permis') || pathname.startsWith('/retentions') ? 'permis'
    : pathname.startsWith('/fiscalite') || pathname.startsWith('/entreprise') || pathname.startsWith('/impots') ? 'impots' : null;
  const items: { to: string; label: string; show: boolean }[] = section === 'impots' ? [
    { to: '/entreprises', label: 'Entreprises', show: can({ any: ['finance.read', 'companies.manage'] }) },
    { to: '/fiscalite/declarations', label: 'Déclarations', show: can(FINANCE) },
    { to: '/fiscalite/suivi', label: 'Suivi', show: can(FINANCE) },
    { to: '/fiscalite/relances', label: 'Relances', show: can(FINANCE) },
    { to: '/fiscalite/controles', label: 'Contrôles', show: can({ any: ['finance.controls'] }) },
  ] : section === 'permis' ? [
    { to: '/permis/depot', label: 'Déposer un permis', show: permisDepot },
    { to: '/permis/suspensions', label: 'Suspensions en cours', show: permisDepot },
    { to: '/permis/historique', label: 'Historique par personne', show: permisDepot },
    { to: '/permis', label: 'Permis de conduire', show: can(PERMIS) },
  ] : [];
  const shown = items.filter((i) => i.show);
  if (!shown.length) return null;
  return (
    <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-surface px-3 py-2">
      {shown.map((i) => (
        <NavLink key={i.to} to={i.to} end className={({ isActive }) => `whitespace-nowrap rounded-full border px-3 py-1 text-xs ${isActive ? 'border-primary bg-primary text-primary-ink' : 'border-border'}`}>{i.label}</NavLink>))}
    </div>
  );
}

/** Accueil et entrées de section : première page accessible. */
function Home() {
  const { can, permisDepot, radiationAccess, profile } = useAuth();
  const myCompanies = useMyPortableCompanies();
  const tiles: { to: string; label: string; text: string; icon: typeof Coins; show: boolean }[] = [
    { to: '/impots', label: 'Impôts', text: 'Entreprises, déclarations, suivi, relances, contrôles', icon: Coins, show: can(FINANCE) || can({ any: ['finance.controls', 'companies.manage'] }) },
    { to: '/retentions', label: 'Rétentions et suspensions', text: 'Déposer un permis, suspensions en cours', icon: CarFront, show: permisDepot || can(PERMIS) },
    { to: '/radiations', label: 'Radiations', text: 'Registre, demandes, décisions', icon: UserX, show: radiationAccess },
  ];
  const shown = [...tiles.filter((t) => t.show), ...myCompanies.map((c) => ({ to: `/entreprise/${c.company_id}`, label: c.name, text: 'Mon entreprise : fiche, déclarations, impôts', icon: Building2, show: true }))];
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Bonjour {profile?.first_name ?? ''}. Les informations sont les mêmes que sur le site principal.</p>
      {shown.length === 0 && <Alert tone="info">Aucun module accessible avec vos droits actuels.</Alert>}
      {shown.map((t) => (
        <Link key={t.to} to={t.to} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-primary">
          <t.icon className="h-7 w-7 text-primary" />
          <div><p className="font-semibold">{t.label}</p><p className="text-xs text-muted">{t.text}</p></div>
        </Link>))}
    </div>
  );
}

function NotHere() {
  const { can, permisDepot } = useAuth();
  const myCompanies = useMyPortableCompanies();
  const { pathname } = useLocation();
  // Entrées de section : redirection vers la première page accessible.
  if (pathname === '/impots') {
    const to = can({ any: ['finance.read', 'companies.manage'] }) ? '/entreprises' : can(FINANCE) ? '/fiscalite/declarations' : can({ any: ['finance.controls'] }) ? '/fiscalite/controles' : myCompanies[0] ? (myCompanies.length === 1 ? `/entreprise/${myCompanies[0].company_id}` : '/') : null;
    if (to) return <Navigate to={to} replace />;
  }
  if (pathname === '/retentions') {
    const to = permisDepot ? '/permis/depot' : can(PERMIS) ? '/permis' : null;
    if (to) return <Navigate to={to} replace />;
  }
  return <Unavailable />;
}

function Unavailable(): ReactNode {
  return (
    <div className="mx-auto max-w-sm py-10 text-center">
      <Smartphone className="mx-auto mb-3 h-10 w-10 text-muted" />
      <p className="font-semibold">Disponible sur le site principal</p>
      <p className="mt-1 text-sm text-muted">Cette page ne fait pas partie de la version portable.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-medium text-primary underline">Retour à l’accueil</Link>
    </div>
  );
}
