import { useMemo, useState } from 'react';
import { Building2, Eye, HandHeart, Landmark, Search, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { Tabs } from '@/features/crise/components';

interface Person { id: string; name: string; discord: string | null; status: string; grade: string | null; service: string | null; companies: string[]; budget: string[]; associations?: string[]; allowed: boolean }
interface Member { discord_id: string; role: string; profile_id: string | null; name: string }
interface Group { id: string; name: string; code?: string; kind?: string; members: Member[] }
interface Targets { people: Person[]; companies: Group[]; services: Group[]; associations?: Group[] }
type Tab = 'entreprises' | 'services' | 'associations' | 'personnes';

const STATUS: Record<string, string> = { pending: 'En attente', approved: 'Approuvé', suspended: 'Suspendu', rejected: 'Refusé', revoked: 'Révoqué' };
const ROLE: Record<string, string> = { dirigeant: 'Dirigeant', acces_exceptionnel: 'Accès exceptionnel', responsable: 'Responsable', membre: 'Membre',
  president: 'Président(e)', tresorier: 'Trésorier(e)', secretaire: 'Secrétaire' };
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Administration : voir le site du point de vue d'un autre compte (lecture seule). */
export function ViewAsPage() {
  const toast = useToast();
  const { startViewAs } = useAuth();
  const q = useQuery(async () => unwrap(await supabase.rpc('view_as_targets')) as Targets, []);
  const [tab, setTab] = useState<Tab>('entreprises');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function go(id: string) {
    setBusy(id);
    try { await startViewAs(id); } catch (e) { toast('danger', errorMessage(e)); setBusy(null); }
  }

  return (
    <>
      <PageHeader eyebrow="Administration" title="Voir le site en tant que…"
        subtitle="Consultez le site exactement comme une entreprise, un service public, une association ou une personne le voit." />
      <div className="mb-5"><Alert tone="info">
        Pendant l’aperçu, vous voyez les menus, les pages et les données de la personne choisie, <strong>en lecture seule</strong> : aucune modification
        n’est possible. Un bandeau permet de revenir à votre compte à tout moment ; l’aperçu se ferme seul au bout de 4 heures. Chaque aperçu est journalisé.
        Seuls les comptes déjà connectés au site au moins une fois peuvent être prévisualisés.
      </Alert></div>
      <AsyncView state={q}>{(d) => {
        const people = new Map(d.people.map((p) => [p.id, p]));
        const s = norm(search.trim());
        const match = (...xs: (string | null | undefined)[]) => !s || xs.some((x) => x && norm(x).includes(s));
        return (
          <>
            <Tabs<Tab> tabs={[{ id: 'entreprises', label: 'Entreprises', count: d.companies.length }, { id: 'services', label: 'Services publics', count: d.services.length },
              { id: 'associations', label: 'Associations', count: (d.associations ?? []).length },
              { id: 'personnes', label: 'Une personne', count: d.people.length }]} value={tab} onChange={setTab} />
            <label className="relative mb-4 block max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            {tab === 'personnes' ? <PeopleList list={d.people.filter((p) => match(p.name, p.discord, p.service, p.grade, ...p.companies, ...p.budget, ...(p.associations ?? [])))} busy={busy} onGo={go} />
              : <GroupList groups={(tab === 'entreprises' ? d.companies : tab === 'associations' ? d.associations ?? [] : d.services)
                    .filter((g) => match(g.name, g.code, ...g.members.map((m) => m.name)))}
                  icon={tab === 'entreprises' ? <Building2 /> : tab === 'associations' ? <HandHeart /> : <Landmark />} people={people} busy={busy} onGo={go}
                  empty={tab === 'entreprises' ? 'Aucune entreprise' : tab === 'associations' ? 'Aucune association' : 'Aucun service public'} />}
          </>
        );
      }}</AsyncView>
    </>
  );
}

function GoButton({ id, allowed, busy, onGo }: { id: string; allowed: boolean; busy: string | null; onGo: (id: string) => void }) {
  return <Button size="sm" variant="secondary" disabled={!allowed || busy !== null} loading={busy === id} onClick={() => onGo(id)}><Eye /> Voir en tant que</Button>;
}

function GroupList({ groups, icon, people, busy, onGo, empty }: { groups: Group[]; icon: React.ReactNode; people: Map<string, Person>; busy: string | null; onGo: (id: string) => void; empty: string }) {
  if (groups.length === 0) return <EmptyState title={empty} icon={icon} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">{groups.map((g) => (
      <Card key={g.id} title={g.name} icon={icon} description={g.code ?? (g.kind === 'prefecture' ? 'Préfecture' : 'Service public')}>
        {g.members.length === 0 ? <p className="text-sm text-muted">Aucun membre enregistré.</p> : (
          <ul className="divide-y divide-border">{g.members.map((m) => {
            const p = m.profile_id ? people.get(m.profile_id) : undefined;
            return (
              <li key={`${m.discord_id}-${m.role}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="flex flex-wrap gap-1.5 text-xs text-muted"><span>{ROLE[m.role] ?? m.role}</span>
                    {!p && <Badge tone="neutral">Jamais connecté</Badge>}</div>
                </div>
                {p && <GoButton id={p.id} allowed={p.allowed} busy={busy} onGo={onGo} />}
              </li>
            );
          })}</ul>)}
      </Card>))}</div>
  );
}

function PeopleList({ list, busy, onGo }: { list: Person[]; busy: string | null; onGo: (id: string) => void }) {
  const shown = useMemo(() => list.slice(0, 200), [list]);
  if (list.length === 0) return <EmptyState title="Aucun compte" icon={<Users />} />;
  return (
    <Card title="Comptes" icon={<Users />} description={`${list.length} compte(s)`}>
      <ul className="divide-y divide-border">{shown.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <div className="truncate font-medium">{p.name}{p.discord && <span className="ml-1.5 text-xs font-normal text-muted">@{p.discord}</span>}</div>
            <div className="mt-0.5 flex flex-wrap gap-1.5 text-xs">
              <Badge tone={p.status === 'approved' ? 'success' : 'neutral'}>{STATUS[p.status] ?? p.status}</Badge>
              {p.grade && <Badge tone="neutral">{p.grade}</Badge>}
              {p.service && <Badge tone="info">{p.service}</Badge>}
              {p.companies.map((c) => <Badge key={c} tone="warning">{c}</Badge>)}
              {p.budget.map((c) => <Badge key={c} tone="info">{c}</Badge>)}
              {(p.associations ?? []).map((c) => <Badge key={`a-${c}`} tone="success">{c}</Badge>)}
              {!p.allowed && <span className="text-muted">Aperçu impossible (vous-même ou administrateur des aperçus)</span>}
            </div>
          </div>
          <GoButton id={p.id} allowed={p.allowed} busy={busy} onGo={onGo} />
        </li>))}</ul>
    </Card>
  );
}

/** Bandeau permanent pendant un aperçu. */
export function ViewAsBanner() {
  const { viewAs, stopViewAs } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!viewAs) return null;
  return (
    <>
      <div className="h-14" aria-hidden />
      <div role="status" className="fixed inset-x-0 bottom-0 z-[1100] flex items-center justify-between gap-3 bg-amber-500 px-4 py-2.5 text-sm text-slate-950 shadow-lg"
        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}>
        <div className="flex min-w-0 items-center gap-2"><Eye className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">Aperçu : vous voyez le site comme <strong>{viewAs.name}</strong> · lecture seule</span></div>
        <Button size="sm" variant="secondary" loading={busy} onClick={() => { setBusy(true); void stopViewAs(); }}>Revenir à mon compte</Button>
      </div>
    </>
  );
}
