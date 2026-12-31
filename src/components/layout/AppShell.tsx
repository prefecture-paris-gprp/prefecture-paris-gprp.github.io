import { SidebarGallery } from '@/features/gallery/Gallery';
import { AnnouncementPopup } from '@/features/info/AnnouncementPopup';
import { GyroBanner } from '@/features/security/GyroBanner';
import { usePresence } from './usePresence';
import { useActiveCrisisCount, useMyCrises } from './useMyCrises';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { BookOpen, Images, Bell, Siren, Building2, HandHeart, Landmark, ChevronDown, LogOut, Menu, Moon, Repeat, Send, Sun, Truck, UserRound, X, Smartphone } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { RoleIdentityForm } from '@/pages/StatusPages';
import { supabase } from '@/lib/supabase';
import { NAVIGATION } from './navigation';
import { TourButton } from '@/features/tutorial/TourButton';
import { TourProvider } from '@/features/tutorial/TourProvider';
import { GlobalSearch, type SearchPage } from '@/components/search/GlobalSearch';
import { useNavBadges } from './navBadges';
import { useNotifications } from '@/features/notifications/useNotifications';
import { Avatar } from '@/components/ui/Avatar';

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* stockage indisponible */ }
  }, [dark]);
  return [dark, setDark] as const;
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" aria-hidden width={40} height={40} className="h-10 w-10 shrink-0 rounded-full bg-white" />
      {!compact && (
        <span className="leading-tight">
          <span className="block text-[13px] font-semibold">Préfecture de Police</span>
          <span className="block text-xs opacity-70">Paris · Espace RP</span>
        </span>
      )}
    </div>
  );
}

/** Pastille de profil : photo, prénom NOM, grade — menu personnel. */
function ProfileChip() {
  const { profile, gradeName, signOut, companies, associations, budgetAccounts, convoys, isStaff, siteManagerMode, refresh, portableAccess } = useAuth();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const name = profile?.rp_name ?? profile?.discord_username ?? 'Mon compte';
  const subtitle = siteManagerMode === 'admin' ? 'Mode administrateur' : gradeName ?? (isStaff ? 'Grade non attribué' : (budgetAccounts.length > 0 || profile?.access_kind === 'service') && companies.length === 0 ? [profile?.external_grade, 'Espace service public'].filter(Boolean).join(' · ')
    : convoys.length > 0 && companies.length === 0 ? 'Collecteur de fonds' : associations.length > 0 && companies.length === 0 ? 'Espace association' : 'Espace entreprise');
  return (
    <div className="relative" ref={ref}>
      <button type="button" data-tour="profile" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2.5 rounded-full border border-border bg-surface py-1 pl-1 pr-2.5 shadow-sm transition hover:bg-surface-2 sm:pr-3">
        <Avatar name={name} photoPath={profile?.photo_path} fallbackUrl={profile?.avatar_url} size="sm" />
        <span className="hidden min-w-0 text-left leading-tight sm:block">
          <span className="block max-w-[180px] truncate text-sm font-semibold">{name}</span>
          <span className="block max-w-[180px] truncate text-xs text-muted">{subtitle}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-surface shadow-pop">
          <div className="flex items-center gap-3 border-b border-border p-4">
            <Avatar name={name} photoPath={profile?.photo_path} fallbackUrl={profile?.avatar_url} size="md" />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">{name}</p>
              <p className="truncate text-xs text-muted">{subtitle}</p>
            </div>
          </div>
          <div className="p-1.5">
            {isStaff && <Link role="menuitem" to="/mon-espace" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
              <UserRound className="h-4 w-4 text-muted" /> Mon espace et ma photo
            </Link>}
            {portableAccess && <Link role="menuitem" to="/version-portable" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
              <Smartphone className="h-4 w-4 text-muted" /> Version portable
            </Link>}
            {siteManagerMode && <button role="menuitem" type="button" disabled={switching} onClick={async () => {
              setSwitching(true);
              try { await supabase.rpc('site_manager_set_mode', { p_mode: siteManagerMode === 'admin' ? 'rp' : 'admin' }); await refresh(); }
              finally { setSwitching(false); setOpen(false); }
            }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2 disabled:opacity-60">
              <Repeat className="h-4 w-4 text-muted" /> {siteManagerMode === 'admin' ? 'Passer en mode RP' : 'Passer en mode administrateur'}
            </button>}
            {profile?.approved_by_role && <Link role="menuitem" to="/demande-acces" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
              <Send className="h-4 w-4 text-muted" /> {profile.extra_requested_at ? 'Ma demande d’accès' : 'Faire une demande d’accès'}</Link>}
            <Link role="menuitem" to="/notifications/reglages" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
              <Bell className="h-4 w-4 text-muted" /> Notifications et application</Link>
            <button role="menuitem" type="button" onClick={() => void signOut()} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-danger hover:bg-danger/10">
              <LogOut className="h-4 w-4" /> Se déconnecter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AppShell() {
  return <TourProvider><Shell /></TourProvider>;
}

function Shell() {
  const { profile, can, companies, associations, budgetAccounts, convoys, isStaff, radiationAccess, permisDepot, portableAccess } = useAuth();
  const needsIdentity = !!profile?.approved_by_role && (!profile.first_name || !profile.last_name || !profile.external_grade);
  const { unread } = useNotifications(50);
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useTheme();
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  usePresence();
  const crises = useMyCrises(budgetAccounts.length > 0, unread);
  const activeCrises = useActiveCrisisCount(can({ any: ['crise.read', 'crise.manage'] }), unread);
  const approved = profile?.status === 'approved';

  const groups = NAVIGATION.map((g) => ({
    ...g, items: g.items.filter((i) => i.roleRequest ? !!profile?.approved_by_role : i.portable ? portableAccess || can({ any: ['admin.permissions'] }) : i.permisDepot ? permisDepot : i.radiations ? radiationAccess : !(i.agentOnly && !isStaff) && !(i.partnerOnly && isStaff && companies.length === 0 && associations.length === 0 && budgetAccounts.length === 0) && (i.check ? can(i.check) : i.approvedOnly ? approved && isStaff : true)),
  })).filter((g) => g.items.length > 0);

  const searchPages: SearchPage[] = [
    ...groups.flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, group: g.label, icon: i.icon }))),
    ...companies.map((c) => ({ to: `/entreprise/${c.company_id}`, label: c.name, group: 'Mes entreprises', icon: Building2 })),
    ...associations.map((a) => ({ to: `/association/${a.association_id}`, label: a.name, group: 'Mes associations', icon: HandHeart })),
    ...budgetAccounts.map((b) => ({ to: `/budget/compte/${b.account_id}`, label: b.name, group: 'Mes services publics', icon: Landmark })),
    ...budgetAccounts.map((b) => ({ to: `/crise/service/${b.account_id}`, label: `ORSEC / NOVI — ${b.name}`, group: 'Mes services publics', icon: Siren })),
    ...crises.map((c) => ({ to: `/crise/${c.dispositif_id}/service/${c.account_id}`, label: `${c.type} actif — ${c.name}`, group: 'Gestion de crise', icon: Siren })),
    ...(budgetAccounts.length > 0 || can({ any: ['budget.read', 'budget.manage', 'budget.decide'] })
      ? [{ to: '/budget/manuel', label: 'Manuel des services publics', group: 'Aide', icon: BookOpen }] : []),
    { to: '/galerie', label: 'Galerie', group: 'Pages', icon: Images },
    { to: '/citoyens', label: 'Espace citoyen (public)', group: 'Citoyens', icon: Landmark },
    { to: '/citoyens/arretes', label: 'Arrêtés en vigueur', group: 'Citoyens', icon: Landmark },
  ];

  const navTargets = [...groups.flatMap((g) => g.items.map((i) => i.to)), ...companies.map((c) => `/entreprise/${c.company_id}`),
    ...companies.filter((c) => c.convoyeur).map((c) => `/convoyage/${c.company_id}`), ...associations.map((a) => `/association/${a.association_id}`),
    ...convoys.map((c) => `/convoyage/${c.company_id}`), ...budgetAccounts.map((b) => `/budget/compte/${b.account_id}`),
    ...crises.map((c) => `/crise/${c.dispositif_id}/service/${c.account_id}`)];
  const badgeOf = useNavBadges(navTargets, location.pathname, unread);
  const badge = (to: string) => { const n = badgeOf(to); return n > 0 ? <span className="ml-auto shrink-0 rounded-full bg-tricolor px-1.5 text-[11px] font-semibold text-white" aria-label={`${n} nouveauté${n > 1 ? 's' : ''}`}>{n > 99 ? '99+' : n}</span> : null; };

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `fx-nav group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive ? 'bg-sidebar-active text-white shadow-sm' : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-white'}`;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5 text-sidebar-ink">
        <Link to="/" aria-label="Tableau de bord"><Brand /></Link>
        <button type="button" className="rounded-md p-1 text-sidebar-muted hover:text-white lg:hidden" aria-label="Fermer le menu" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>
      </div>
      <nav aria-label="Navigation principale" className="flex-1 space-y-6 overflow-y-auto px-3 pb-6 pt-2">
        {groups.map((g) => (
          <div key={g.label}>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">{g.label}</p>
            <div className="space-y-0.5">
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={linkCls} data-tour={`nav-${i.to}`}>
                  <i.icon className="h-[18px] w-[18px] shrink-0 opacity-90" aria-hidden />
                  <span className="truncate">{i.label}</span>
                  {i.to === '/crise' && activeCrises > 0 && <span className="ml-auto flex items-center gap-1 rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white motion-reduce:animate-none" />{activeCrises} actif{activeCrises > 1 ? 's' : ''}</span>}
                  {i.to === '/notifications' && unread > 0 && <span className="ml-auto rounded-full bg-tricolor px-1.5 text-[11px] font-semibold text-white">{unread}</span>}
                  {i.to !== '/notifications' && i.to !== '/crise' && badge(i.to)}
                </NavLink>))}
            </div>
          </div>
        ))}
        {companies.length > 0 && (
          <div>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">Mes entreprises</p>
            <div className="space-y-0.5">
              {companies.map((c) => (
                <NavLink key={c.company_id} to={`/entreprise/${c.company_id}`} className={linkCls} data-tour="nav-company">
                  <Building2 className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">{c.name}</span>{badge(`/entreprise/${c.company_id}`)}
                </NavLink>))}
              {companies.filter((c) => c.convoyeur).map((c) => (
                <NavLink key={`cv-${c.company_id}`} to={`/convoyage/${c.company_id}`} className={linkCls}>
                  <Truck className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">Convoyage de fonds</span>{badge(`/convoyage/${c.company_id}`)}
                </NavLink>))}
            </div>
          </div>
        )}
        {associations.length > 0 && (
          <div>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">Mes associations</p>
            <div className="space-y-0.5">
              {associations.map((a) => (
                <NavLink key={a.association_id} to={`/association/${a.association_id}`} className={linkCls}>
                  <HandHeart className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">{a.name}</span>{badge(`/association/${a.association_id}`)}
                </NavLink>))}
            </div>
          </div>
        )}
        {convoys.length > 0 && (
          <div>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">Mes collectes</p>
            <div className="space-y-0.5">
              {convoys.map((c) => (
                <NavLink key={`ag-${c.company_id}`} to={`/convoyage/${c.company_id}`} className={linkCls}>
                  <Truck className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">Convoyage — {c.name}</span>{badge(`/convoyage/${c.company_id}`)}
                </NavLink>))}
            </div>
          </div>
        )}
        {budgetAccounts.length > 0 && (
          <div>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">Mes services publics</p>
            <div className="space-y-0.5">
              {crises.map((c) => (
                <NavLink key={`${c.dispositif_id}-${c.account_id}`} to={`/crise/${c.dispositif_id}/service/${c.account_id}`}
                  className={({ isActive }) => `fx-nav group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-white ${isActive ? 'bg-red-700 shadow-sm' : 'bg-red-600/90 hover:bg-red-600'}`}>
                  <Siren className="h-[18px] w-[18px] shrink-0 animate-pulse motion-reduce:animate-none" aria-hidden />
                  <span className="min-w-0 leading-tight"><span className="block truncate">{c.type} — {c.account_name}</span>
                    <span className="block truncate text-[11px] font-normal opacity-90">{c.name}</span></span>
                </NavLink>))}
              {budgetAccounts.map((b) => (
                <NavLink key={b.account_id} to={`/budget/compte/${b.account_id}`} className={linkCls}>
                  <Landmark className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">{b.name}</span>{badge(`/budget/compte/${b.account_id}`)}
                </NavLink>))}
              <NavLink to="/budget/manuel" className={linkCls}>
                <BookOpen className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="truncate">Manuel du service</span>
              </NavLink>
            </div>
          </div>
        )}
        <SidebarGallery />
      </nav>
      <p className="border-t border-white/10 px-5 py-3 text-[11px] leading-snug text-sidebar-muted">Outil interne au jeu de rôle — sans valeur juridique réelle.</p>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 bg-sidebar lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Fermer le menu" className="fx-fade absolute inset-0 bg-slate-950/60" onClick={() => setOpen(false)} />
          <aside className="fx-drawer absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-sidebar shadow-pop">{sidebar}</aside>
        </div>
      )}
      <header className="sticky top-0 z-10 flex h-16 items-center gap-2 border-b border-border bg-surface/85 px-4 backdrop-blur sm:px-6">
        <button type="button" data-tour="menu-button" className="rounded-lg p-2 text-muted hover:bg-surface-2 lg:hidden" aria-label="Ouvrir le menu" aria-expanded={open} onClick={() => setOpen(true)}>
          <Menu className="h-5 w-5" />
        </button>
        <span className="lg:hidden"><Brand compact /></span>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <TourButton />
          <span data-tour="search" className="inline-flex"><GlobalSearch pages={searchPages} placeholder="Rechercher partout…" /></span>
          <button type="button" data-tour="theme" onClick={() => setDark((d) => !d)} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink"
            aria-label={dark ? 'Passer au thème clair' : 'Passer au thème sombre'} title={dark ? 'Thème clair' : 'Thème sombre'}>
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <Link to="/notifications" data-tour="notifications" className="relative rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Notifications (${unread} non lues)`}>
            <Bell className="h-5 w-5" />
            {unread > 0 && <span key={unread} className="fx-badge fx-ping absolute right-1 top-1 isolate flex h-4 min-w-4 items-center justify-center rounded-full bg-tricolor px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
          <ProfileChip />
        </div>
      </header>
      <GyroBanner />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8"><div key={location.pathname} className="fx-page">{needsIdentity ? <RoleIdentityForm /> : <Suspense fallback={<div className="flex justify-center py-16"><Spinner /></div>}><Outlet /></Suspense>}</div></main>
      <AnnouncementPopup />
    </div>
  );
}
