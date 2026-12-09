import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowRight, Building2, FileCheck2, Landmark, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { supabaseConfigured } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Brand } from '@/components/layout/AppShell';

const FEATURES = [
  { icon: ShieldCheck, title: 'Accès contrôlé', text: 'Chaque compte est validé par la Direction, avec des droits attribués un à un.' },
  { icon: Building2, title: 'Espace entreprises', text: 'Déclarations hebdomadaires, bulletins et échanges avec les Finances publiques.' },
  { icon: FileCheck2, title: 'Traçabilité', text: 'Historique et journal d’audit de toutes les opérations sensibles.' },
];

export function LoginPage() {
  const { session, signIn, error, loading } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  if (session) return <Navigate to={from} replace />;
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-sidebar text-sidebar-ink lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute inset-x-0 top-0 flex h-1.5" aria-hidden>
          <span className="flex-1 bg-[#1f3a8a]" /><span className="flex-1 bg-white" /><span className="flex-1 bg-tricolor" />
        </div>
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#2a4aa8]/30 blur-3xl" aria-hidden />
        <Brand />
        <div className="relative max-w-lg">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Logo du Grand Paris" width={112} height={112} className="mb-8 h-28 w-28 rounded-full bg-white shadow-lg" />
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sidebar-muted">République française · Jeu de rôle</p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight text-white">Préfecture de Police de Paris</h1>
          <p className="mt-4 text-base text-sidebar-ink/80">Espace de gestion administrative des agents, des entreprises et des Finances publiques.</p>
          <ul className="mt-10 space-y-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10"><f.icon className="h-5 w-5" /></span>
                <span><span className="block font-medium text-white">{f.title}</span><span className="text-sm text-sidebar-ink/70">{f.text}</span></span>
              </li>))}
          </ul>
        </div>
        <p className="relative text-xs text-sidebar-muted">Outil interne au serveur de jeu de rôle. Les documents et signatures n’ont aucune valeur juridique réelle.</p>
      </section>

      <section className="flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Brand /></div>
          <h2 className="text-2xl font-semibold tracking-tight">Connexion</h2>
          <p className="mt-1 text-sm text-muted">Identifiez-vous avec votre compte Discord.</p>
          <div className="mt-8 space-y-4">
            {!supabaseConfigured && (
              <Alert tone="danger" title="Configuration manquante">
                Les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY ne sont pas définies. Voir docs/DEPLOIEMENT.md.
              </Alert>)}
            {error && <Alert tone="danger">{error}</Alert>}
            <Button className="h-11 w-full text-[15px]" onClick={() => void signIn()} disabled={!supabaseConfigured} loading={loading && supabaseConfigured}>
              <LogIn /> Se connecter avec Discord
            </Button>
            <p className="text-xs leading-relaxed text-muted">
              Une première connexion crée une demande d’accès. L’accès à l’application n’est ouvert qu’après approbation par la
              Direction ou un administrateur habilité. Seul votre identifiant Discord est enregistré.
            </p>
            <p className="rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-muted">
              <strong className="text-ink">Dirigeants d’entreprise :</strong> connectez-vous ici avec le compte Discord déclaré auprès des Finances
              publiques. Vous accédez directement à l’espace de votre entreprise (salariés, salaires, déclarations, imposition).
            </p>
            <p className="rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-muted">
              <strong className="text-ink">Responsables de services publics :</strong> connectez-vous ici avec votre compte Discord et choisissez
              « Service public » dans votre demande d’accès. Une fois approuvé, vous accédez à l’espace de votre service (budget, enveloppes,
              demandes de moyens, gestion de crise ORSEC / NOVI).
            </p>
            <Link to="/citoyens" className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm hover:border-primary/50">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"><Landmark className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">Espace citoyen</span><span className="block text-xs text-muted">Informations, arrêtés en vigueur, rendez-vous — sans compte agent</span></span>
              <ArrowRight className="h-4 w-4 text-muted" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
