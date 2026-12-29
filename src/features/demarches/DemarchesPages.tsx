import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HandHeart, CalendarHeart, ChevronRight, FileStack, Inbox, Lightbulb, LogIn, LogOut, UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { formatDateTime } from '@/lib/format';
import { Heading } from '@/features/citizen/CitizenPages';
import { IdentityGate } from '@/features/citizen/CitizenAppointments';
import { isOpen, KIND_LIST, KINDS, statusLabel, type Demarche, type DemarcheKind, type InboxDemarche } from './api';
import { DemarcheForm } from './DemarcheForm';
import { DemarcheView } from './DemarcheView';

const ICONS = { association: HandHeart, evenement: CalendarHeart, suggestion: Lightbulb } as const;

/** Espace citoyen : /citoyens/demarches. */
export function CitizenDemarchesPage() {
  const { loading, session, profile, signIn, signOut } = useAuth();
  if (loading || (session && !profile)) return <Spinner />;
  if (!session) return (
    <>
      <Heading title="Démarches" subtitle="Créer une association, organiser un événement ou proposer une idée à la Préfecture." />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">{KIND_LIST.map((k) => { const I = ICONS[k]; return (
        <div key={k} className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary-soft text-primary"><I className="h-5 w-5" /></span>
          <p className="font-semibold">{KINDS[k].label}</p><p className="mt-1 text-sm text-muted">{KINDS[k].text}</p>
        </div>); })}</div>
      <div className="max-w-xl rounded-xl border border-border bg-surface p-6 shadow-sm">
        <p className="font-semibold">Connexion requise</p>
        <p className="mt-1 text-sm text-muted">Connectez-vous avec Discord pour déposer une démarche et suivre la réponse. Il faut ensuite finaliser votre compte avec la carte d’identité de votre personnage (lue automatiquement) : aucune demande d’accès n’est nécessaire.</p>
        <Button className="mt-5 h-11 w-full sm:w-auto" onClick={() => void signIn('/citoyens/demarches')}><LogIn /> Se connecter avec Discord</Button>
      </div>
    </>
  );
  const blocked = profile && ['suspended', 'refused', 'revoked'].includes(profile.status);
  return (
    <>
      <Heading title="Démarches" subtitle="Créer une association, organiser un événement ou proposer une idée à la Préfecture." />
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
        <UserRound className="h-4 w-4 text-muted" /><span className="min-w-0 flex-1 truncate">Connecté : <strong>{profile?.discord_username ?? 'Compte Discord'}</strong></span>
        <Button size="sm" variant="ghost" onClick={() => void signOut()}><LogOut /> Se déconnecter</Button>
      </div>
      {blocked ? <Alert tone="danger">Votre compte ne permet pas de déposer de démarche.</Alert> : <MyDemarches />}
    </>
  );
}

function MyDemarches() {
  const [params, setParams] = useSearchParams();
  const open = params.get('id');
  const creating = params.get('nouveau') as DemarcheKind | null;
  const q = useQuery(async () => unwrap(await supabase.from('citizen_demarches').select('*').order('last_message_at', { ascending: false })) as Demarche[], []);
  if (open) return <DemarcheView id={open} staff={false} onBack={() => setParams({})} onChanged={() => q.reload()} />;
  return (
    <IdentityGate render={(verified) => creating && KINDS[creating] && (verified || !KINDS[creating].identity) ? (
      <DemarcheForm kind={creating} onCancel={() => setParams({})} onDone={async (id) => { await q.reload(); setParams({ id }); }} />
    ) : (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">{KIND_LIST.map((k) => {
          const I = ICONS[k]; const locked = KINDS[k].identity && !verified;
          return (
            <button key={k} type="button" disabled={locked} onClick={() => setParams({ nouveau: k })}
              className="group flex flex-col rounded-xl border border-border bg-surface p-4 text-left shadow-sm transition enabled:hover:border-primary/50 disabled:opacity-60">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary-soft text-primary"><I className="h-5 w-5" /></span>
              <span className="font-semibold">{KINDS[k].label}</span>
              <span className="mt-1 flex-1 text-sm text-muted">{KINDS[k].text}</span>
              <span className="mt-3 flex items-center justify-between text-xs text-primary">{locked ? 'Compte finalisé requis' : 'Remplir le formulaire'}
                <ChevronRight className="h-4 w-4 transition group-enabled:group-hover:translate-x-0.5" /></span>
            </button>);
        })}</div>
        <section>
          <h2 className="mb-3 text-lg font-semibold">Mes démarches</h2>
          <AsyncView state={q}>{(items) => items.length === 0
            ? <EmptyState icon={<FileStack />} title="Aucune démarche">Vos demandes et leurs réponses apparaîtront ici.</EmptyState>
            : <List items={items.map((d) => ({ ...d, unread: !!d.requester_read_at && d.last_message_at > d.requester_read_at, discord_username: null }))} onOpen={(id) => setParams({ id })} />}</AsyncView>
        </section>
      </div>
    )} />
  );
}

function List({ items, onOpen, staff }: { items: (Pick<InboxDemarche, 'id' | 'ref' | 'kind' | 'title' | 'status' | 'requester_label' | 'last_message_at' | 'unread'> & { discord_username?: string | null; assigned_name?: string | null })[];
  onOpen: (id: string) => void; staff?: boolean }) {
  return (
    <ul className="space-y-2">{items.map((d) => { const st = statusLabel(d.kind, d.status); const I = ICONS[d.kind]; return (
      <li key={d.id}>
        <button type="button" onClick={() => onOpen(d.id)}
          className={`flex w-full items-center gap-3 rounded-xl border bg-surface p-3 text-left shadow-sm hover:bg-surface-2 ${d.unread ? 'border-primary' : 'border-border'}`}>
          <I className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{d.unread && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary" aria-label="Non lu" />}{d.title}</span>
            <span className="block truncate text-xs text-muted">{KINDS[d.kind].short} · {d.ref}{staff ? ` · ${d.requester_label}${d.discord_username ? ` (@${d.discord_username})` : ''}` : ''}
              {staff && d.assigned_name ? ` · ${d.assigned_name}` : ''} · {formatDateTime(d.last_message_at)}</span>
          </span>
          <Badge tone={st.tone}>{st.label}</Badge>
        </button>
      </li>); })}</ul>
  );
}

type Filter = 'todo' | 'all' | 'closed';

/** Préfecture : /demarches (accueil « contact.manage », créations d'association aussi pour « associations.manage »). */
export function DemarchesInboxPage() {
  const [params, setParams] = useSearchParams();
  const open = params.get('id');
  const [filter, setFilter] = useState<Filter>('todo');
  const [kind, setKind] = useState<DemarcheKind | ''>('');
  const q = useQuery(async () => unwrap(await supabase.rpc('demarche_inbox')) as InboxDemarche[], []);
  const current = q.data?.find((d) => d.id === open);
  return (
    <>
      <PageHeader eyebrow="Espace citoyen" title="Démarches des citoyens"
        subtitle="Demandes de création d’association, d’organisation d’événement et suggestions déposées depuis l’espace citoyen." />
      {open ? (
        <DemarcheView id={open} staff onBack={() => setParams({})} onChanged={() => q.reload()}
          subtitle={current ? `${current.requester_label}${current.discord_username ? ` · @${current.discord_username}` : ''} · déposée le ${formatDateTime(current.created_at)}` : undefined} />
      ) : (<>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {([['todo', 'À traiter'], ['all', 'Toutes'], ['closed', 'Closes']] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`rounded-full border px-3 py-1 text-sm ${filter === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>
              {l}{k === 'todo' && q.data ? ` (${q.data.filter((d) => isOpen(d.status)).length})` : ''}</button>))}
          <select aria-label="Type" className="field-input ml-auto w-auto" value={kind} onChange={(e) => setKind(e.target.value as DemarcheKind | '')}>
            <option value="">Tous les types</option>{KIND_LIST.map((k) => <option key={k} value={k}>{KINDS[k].short}</option>)}</select>
        </div>
        <AsyncView state={q}>{(all) => {
          const items = all.filter((d) => (filter === 'todo' ? isOpen(d.status) : filter === 'closed' ? !isOpen(d.status) : true) && (!kind || d.kind === kind));
          return items.length === 0
            ? <EmptyState icon={<Inbox />} title={filter === 'todo' ? 'Aucune démarche à traiter' : 'Aucune démarche'}>Les démarches déposées dans l’espace citoyen apparaissent ici.</EmptyState>
            : <List items={items} staff onOpen={(id) => setParams({ id })} />;
        }}</AsyncView>
      </>)}
    </>
  );
}
