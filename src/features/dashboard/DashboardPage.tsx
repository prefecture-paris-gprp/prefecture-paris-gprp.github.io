import { GalleryBanner } from '@/features/gallery/Gallery';
import { TodoCard } from '@/features/mgmt/TasksPage';
import { PresenceRanking } from './PresenceRanking';
import { frDate } from '@shared/dates.ts';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, Building2, CalendarClock, FileSpreadsheet, Siren, Truck, UserPlus, Users } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { Card, StatCard } from '@/components/ui/Card';
import { useQuery, unwrap } from '@/lib/useQuery';
import { supabase } from '@/lib/supabase';
import { useNotifications } from '@/features/notifications/useNotifications';
import { NAVIGATION } from '@/components/layout/navigation';
import { Alert, EmptyState } from '@/components/ui/Feedback';
import { Avatar } from '@/components/ui/Avatar';
import { PortableHomeBanner } from '@/features/portable/PortableTutorial';
import { formatDateTime, formatPeriod } from '@/lib/format';

/** Chaque widget n'interroge la base que si l'utilisateur possède la permission :
 *  aucune donnée confidentielle n'est demandée pour un utilisateur non autorisé
 *  (et la RLS la refuserait de toute façon). */
async function count(req: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const r = await req;
  if (r.error) throw r.error;
  return r.count ?? 0;
}
const head = { count: 'exact' as const, head: true };

const greeting = () => { const h = new Date().getHours(); return h < 6 || h >= 18 ? 'Bonsoir' : 'Bonjour'; };

export function DashboardPage() {
  const { profile, can, companies, budgetAccounts, convoys, gradeName, serviceName, isStaff, portableAccess } = useAuth();
  const { items, unread } = useNotifications(6);
  const approved = profile?.status === 'approved';
  const shortcuts = NAVIGATION.flatMap((g) => g.items).filter((i) => i.to !== '/' && i.check && can(i.check));
  const canAdmin = can({ any: ['admin.users'] });
  const canReview = can({ any: ['finance.declarations'] });
  const canHr = can({ any: ['rh.read'] });
  const pending = useQuery(async () => (canAdmin ? count(supabase.from('profiles').select('id', head).eq('status', 'pending').not('requested_at', 'is', null).or('access_kind.is.null,access_kind.eq.prefecture')) : null), [canAdmin]);
  const toReview = useQuery(async () => (canReview ? count(supabase.from('tax_declarations').select('id', head).eq('status', 'submitted')) : null), [canReview]);
  const graves = useQuery(async () => (canReview ? count(supabase.from('declaration_alerts').select('id', head).eq('level', 3).is('resolved_at', null)) : null), [canReview]);
  const staff = useQuery(async () => (canHr ? count(supabase.from('agents').select('id', head).is('departure_date', null)) : null), [canHr]);
  const name = profile?.rp_name ?? profile?.discord_username ?? '';

  return (
    <>
      <section className="mb-6 flex flex-wrap items-center gap-4 overflow-hidden rounded-xl border border-border bg-surface p-6 shadow-card">
        <Avatar name={name} photoPath={profile?.photo_path} fallbackUrl={profile?.avatar_url} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">{new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' }).format(new Date()).replace(/^./, (c) => c.toUpperCase())} {frDate(new Date())}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{greeting()}{name ? `, ${name}` : ''}</h1>
          <p className="text-sm text-muted">{[gradeName, serviceName].filter(Boolean).join(' · ') || (approved && isStaff ? 'Grade non attribué' : (budgetAccounts.length > 0 || profile?.access_kind === 'service') && companies.length === 0 ? [profile?.external_grade, 'Espace service public'].filter(Boolean).join(' · ') : convoys.length > 0 && companies.length === 0 ? 'Collecteur de fonds' : 'Espace entreprise')}</p>
        </div>
      </section>

      <GalleryBanner />

      {portableAccess && <PortableHomeBanner />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link to="/notifications" className="block h-full rounded-xl transition hover:-translate-y-0.5"><StatCard label="Notifications non lues" value={unread} icon={<Bell />} /></Link>
        {pending.data != null && <Link to="/admin/comptes" className="block h-full rounded-xl transition hover:-translate-y-0.5"><StatCard label="Comptes en attente" value={pending.data} icon={<UserPlus />} hint="À approuver" /></Link>}
        {staff.data != null && <Link to="/rh/agents" className="block h-full rounded-xl transition hover:-translate-y-0.5"><StatCard label="Agents en poste" value={staff.data} icon={<Users />} /></Link>}
        {graves.data != null && graves.data > 0 && <Link to="/fiscalite/declarations?alertes=1" className="block h-full rounded-xl transition hover:-translate-y-0.5"><StatCard label="Alertes graves sur déclarations" value={<span className="text-red-700">{graves.data}</span>} icon={<Siren />} hint="À examiner" /></Link>}
        {toReview.data != null && <Link to="/fiscalite/declarations" className="block h-full rounded-xl transition hover:-translate-y-0.5"><StatCard label="Déclarations à traiter" value={toReview.data} icon={<FileSpreadsheet />} /></Link>}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title="Dernières notifications" icon={<Bell />} actions={<Link to="/notifications" className="text-sm font-medium text-primary hover:underline">Tout voir</Link>}>
          {items.length === 0 ? <EmptyState title="Aucune notification" /> : (
            <ul className="-my-2 divide-y divide-border">{items.map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-3">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-border' : 'bg-primary'}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${n.read_at ? 'text-muted' : 'font-medium'}`}>{n.link ? <Link to={n.link} className="hover:underline">{n.title}</Link> : n.title}</p>
                  <p className="text-xs text-muted">{formatDateTime(n.created_at)}</p>
                </div>
              </li>))}
            </ul>)}
        </Card>
        <div className="min-w-0 space-y-6">
          {(isStaff || can({ any: ['paie.read', 'paie.hours'] })) && <PresenceRanking />}
          {(approved || companies.length > 0) && <TodoCard tasksLink={approved} />}
          {companies.length > 0 && <MyCompaniesCard />}
          {convoys.length > 0 && (
            <Card title="Mes collectes" icon={<Truck />}>
              <ul className="space-y-1">{convoys.map((c) => (
                <li key={c.company_id}>
                  <Link className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-surface-2" to={`/convoyage/${c.company_id}`}>
                    <span className="font-medium">Convoyage — {c.name}</span><span className="text-xs text-muted">Collecteur</span>
                  </Link>
                </li>))}
              </ul>
            </Card>)}
          {approved && (
            <Card title="Accès rapides" icon={<ArrowRight />}>
              {shortcuts.length === 0 ? (
                <Alert tone="info">Aucun module ne vous est encore attribué. Les permissions sont accordées par l’administration.</Alert>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">{shortcuts.map((s) => (
                  <Link key={s.to} to={s.to} className="group flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm font-medium transition hover:border-primary/40 hover:bg-primary-soft/40">
                    <s.icon className="h-4 w-4 text-primary" /> <span className="truncate">{s.label}</span>
                    <ArrowRight className="ml-auto h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
                  </Link>))}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function MyCompaniesCard() {
  const { companies } = useAuth();
  const info = useQuery(async () => unwrap(await supabase.rpc('declaration_period_info')) as { period: string; deadline: string; open: boolean }, []);
  return (
    <Card title="Mes entreprises" icon={<Building2 />} tour="dash-companies">
      {info.data && (
        <div className={`mb-4 flex items-start gap-3 rounded-lg p-3 text-sm ${info.data.open ? 'bg-primary-soft/60' : 'bg-danger/10'}`}>
          <CalendarClock className={`mt-0.5 h-4 w-4 shrink-0 ${info.data.open ? 'text-primary' : 'text-danger'}`} />
          <p>Période à déclarer : <strong>{formatPeriod(info.data.period)}</strong><br />
            <span className="text-muted">Échéance {formatDateTime(info.data.deadline)}{!info.data.open && ' — dépassée'}</span></p>
        </div>)}
      <ul className="space-y-1">{companies.map((c) => (
        <li key={c.company_id}>
          <Link className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-surface-2" to={`/entreprise/${c.company_id}`}>
            <span className="font-medium">{c.name}</span><span className="font-mono text-xs text-muted">{c.code}</span>
          </Link>
        </li>))}
      </ul>
    </Card>
  );
}
