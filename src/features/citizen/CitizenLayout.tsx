import { Link, NavLink, Outlet } from 'react-router-dom';
import { CalendarCheck, FileStack, Home, LogIn, Mail, Megaphone, ScrollText, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { GlobalSearch } from '@/components/search/GlobalSearch';

const LINKS = [
  { to: '/citoyens', label: 'Accueil', icon: Home, end: true },
  { to: '/citoyens/informations', label: 'Informations', icon: Megaphone },
  { to: '/citoyens/arretes', label: 'Arrêtés', icon: ScrollText },
  { to: '/citoyens/rendez-vous', label: 'Rendez-vous', icon: CalendarCheck },
  { to: '/citoyens/demarches', label: 'Démarches', icon: FileStack },
  { to: '/citoyens/contact', label: 'Contact', icon: Mail },
];

/** Espace citoyen : pages publiques, sans connexion (sauf rendez-vous, démarches et contact). */
export function CitizenLayout() {
  const { session, profile } = useAuth();
  const staff = profile?.status === 'approved';
  return (
    <div className="min-h-screen bg-canvas">
      <div className="flex h-1.5" aria-hidden><span className="flex-1 bg-[#1f3a8a]" /><span className="flex-1 bg-white" /><span className="flex-1 bg-tricolor" /></div>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <Link to="/citoyens" className="flex min-w-0 items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" aria-hidden width={40} height={40} className="h-10 w-10 shrink-0 rounded-full bg-white ring-1 ring-border" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[13px] font-semibold">Préfecture de Police de Paris</span>
              <span className="block truncate text-xs text-muted">Espace citoyen</span>
            </span>
          </Link>
          <span className="ml-auto"><GlobalSearch compact placeholder="Rechercher un arrêté, une information…"
            pages={LINKS.map((l) => ({ to: l.to, label: l.label, group: 'Espace citoyen', icon: l.icon }))} /></span>
          <Link to={session && (staff || profile?.access_kind !== 'citoyen') ? '/' : '/connexion'}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-2">
            {staff ? <ShieldCheck className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}<span className="hidden sm:inline">Espace agents</span><span className="sm:hidden">Agents</span>
          </Link>
        </div>
        <nav aria-label="Espace citoyen" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 pb-2 [scrollbar-width:none]">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}
              className={({ isActive }) => `inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ${isActive ? 'bg-primary text-primary-ink' : 'text-ink hover:bg-surface-2'}`}>
              <l.icon className="h-4 w-4" />{l.label}
            </NavLink>))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8"><Outlet /></main>
      <footer className="mx-auto max-w-5xl px-4 pb-8 text-xs text-muted">
        Préfecture de Police de Paris — serveur de jeu de rôle. Les documents publiés ici n’ont aucune valeur juridique réelle.
      </footer>
    </div>
  );
}
