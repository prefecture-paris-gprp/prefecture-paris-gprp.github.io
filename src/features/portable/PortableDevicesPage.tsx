import { useState } from 'react';
import { KeyRound, Settings2, Smartphone, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { PortableTutorial } from './PortableTutorial';
import { PortableLoginCard } from './PortableLoginCard';

interface Device { id: string; user_id: string; user_name: string | null; label: string; created_at: string; last_seen_at: string; revoked_at: string | null }

export const PORTABLE_URL = `${window.location.origin}/portable/`;

/** Page Version portable (menu) : accessible aussi aux services publics et entreprises. */
export function PortablePage() {
  return (
    <>
      <PageHeader eyebrow="Mon espace" title="Version portable"
        subtitle="Accès depuis le téléphone en jeu, avec la même base que le site : chaque action est partagée et journalisée." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2"><PortableCards /></div>
      <div className="mt-6"><PortableTutorial /></div>
    </>
  );
}

/** Version portable : code de connexion à usage unique et appareils connectés (Mon espace). */
export function PortableCards() {
  const { can } = useAuth();
  const toast = useToast();
  const access = useQuery(async () => unwrap(await supabase.rpc('portable_my_access')) as { allowed: boolean }, []);
  const canUse = !!access.data?.allowed;
  const isAdmin = can({ any: ['admin.users'] });
  const canManage = can({ any: ['admin.permissions'] });
  const [groups, setGroups] = useState(false);
  const [all, setAll] = useState(false);
  const [revoke, setRevoke] = useState<Device | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_devices_list', { p_all: all })) as Device[], [all]);



  if (!canUse && !isAdmin && !canManage) return null;
  return (
    <>
      <div className="contents">
        {canManage && !canUse && (
          <Card title="Version portable" description="Accès des services publics et des entreprises." icon={<KeyRound />}>
            <Button variant="secondary" onClick={() => setGroups(true)}><Settings2 /> Accès par service et entreprise</Button>
          </Card>)}
        {canUse && (
          <Card title="Version portable" description="Impôts, rétentions et suspensions, radiations depuis le téléphone en jeu." icon={<KeyRound />}>
            <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Sur le téléphone en jeu, ouvrez l’appli <strong>Browser</strong> et tapez <span className="font-mono text-ink">{PORTABLE_URL}</span></li>
              <li>Créez votre identifiant et votre mot de passe ci-dessous (carte « Identifiant de connexion »).</li>
              <li>Saisissez-les sur le téléphone. Après un redémarrage du serveur, il suffit de les saisir à nouveau.</li>
              <li>Vous pouvez déconnecter un appareil à tout moment ci-dessous.</li>
            </ol>
            {canManage && <div className="mt-4 border-t border-border pt-3"><Button size="sm" variant="secondary" onClick={() => setGroups(true)}><Settings2 /> Accès par service et entreprise</Button></div>}
          </Card>
        )}
        <Card title={all ? 'Appareils portables (tous les comptes)' : 'Mes appareils portables'} icon={<Smartphone />} actions={isAdmin && (
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Tous les comptes</label>)}>
          <AsyncView state={q}>{(rows) => rows.length === 0 ? <EmptyState icon={<Smartphone />} title="Aucun appareil connecté" /> : (
            <ul className="divide-y divide-border">{rows.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <Smartphone className="h-4 w-4 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{d.label}{all && <span className="font-normal text-muted"> · {d.user_name ?? '—'}</span>}</p>
                  <p className="text-xs text-muted">Connecté le {formatDateTime(d.created_at)} · dernière ouverture {formatDateTime(d.last_seen_at)}</p>
                </div>
                {d.revoked_at ? <Badge tone="neutral">Déconnecté le {formatDateTime(d.revoked_at)}</Badge>
                  : <Button size="sm" variant="secondary" onClick={() => setRevoke(d)}><Trash2 /> Déconnecter</Button>}
              </li>))}</ul>)}
          </AsyncView>
        </Card>
        {canUse && <PortableLoginCard />}
      </div>
      {groups && <GroupAccessModal onClose={() => setGroups(false)} />}
      <ConfirmDialog open={!!revoke} tone="danger" title="Déconnecter l’appareil" confirmLabel="Déconnecter"
        message={revoke && <>L’appareil <strong>{revoke.label}</strong> sera déconnecté immédiatement. Il faudra saisir de nouveau l’identifiant et le mot de passe sur le téléphone.</>}
        onClose={() => setRevoke(null)}
        onConfirm={async () => { unwrap(await supabase.rpc('portable_device_revoke', { p_id: revoke!.id })); toast('success', 'Appareil déconnecté'); await q.reload(); }} />
    </>
  );
}

interface GroupRow { id: string; name: string; override: boolean | null; members: number }
interface Groups { categories: { service: boolean; entreprise: boolean; retention: boolean }; retention_members: number; services: GroupRow[]; companies: GroupRow[] }

/** Accès à la version portable par catégorie, puis service par service et entreprise par entreprise. */
function GroupAccessModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_groups_list')) as Groups, []);
  const [filter, setFilter] = useState('');
  const set = async (kind: 'service' | 'entreprise' | 'retention', ref: string | null, enabled: boolean | null) => {
    try { unwrap(await supabase.rpc('portable_group_set', { p_kind: kind, p_ref: ref, p_enabled: enabled })); await q.reload(); }
    catch (e) { toast('danger', errorMessage(e)); }
  };
  const section = (kind: 'service' | 'entreprise', title: string, all: string, rows: GroupRow[], on: boolean) => {
    const shown = rows.filter((r) => r.name.toLowerCase().includes(filter.trim().toLowerCase()));
    return (
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2">
          <p className="text-sm font-semibold">{title}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => void set(kind, null, e.target.checked)} /> {all}</label>
        </div>
        {shown.length === 0 ? <p className="px-1 text-xs text-muted">Aucun résultat.</p> : (
          <ul className="divide-y divide-border">{shown.map((r) => {
            const effective = r.override ?? on;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.members} membre{r.members > 1 ? 's' : ''}</p></div>
                <Badge tone={effective ? 'success' : 'neutral'}>{effective ? 'Accès ouvert' : 'Fermé'}</Badge>
                <select className="field-input w-auto py-1 text-xs" value={r.override === null ? '' : r.override ? 'on' : 'off'}
                  onChange={(e) => void set(kind, r.id, e.target.value === '' ? null : e.target.value === 'on')}>
                  <option value="">Comme la catégorie</option><option value="on">Toujours ouvert</option><option value="off">Toujours fermé</option>
                </select>
              </li>);
          })}</ul>)}
      </section>);
  };
  return (
    <Modal open title="Version portable : accès par service et entreprise" onClose={onClose} size="lg" footer={<Button variant="secondary" onClick={onClose}>Fermer</Button>}>
      <p className="mb-3 text-sm text-muted">Les membres d’un service public ou d’une entreprise ouverts peuvent générer un code dans Mon espace. Ils ne voient que ce que leurs droits permettent déjà sur le site. Chaque changement est journalisé.</p>
      <input className="field-input mb-4" placeholder="Rechercher un service ou une entreprise" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <AsyncView state={q}>{(g) => (
        <div className="space-y-6">
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2">
            <div><p className="text-sm font-semibold">Rôles autorisés pour les rétentions</p>
              <p className="text-xs text-muted">Rôles Discord du dépôt de permis · {g.retention_members} personne{g.retention_members > 1 ? 's' : ''}</p></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={g.categories.retention} onChange={(e) => void set('retention', null, e.target.checked)} /> Accès ouvert</label>
          </section>
          {section('service', 'Services publics', 'Tous les services publics', g.services, g.categories.service)}
          {section('entreprise', 'Entreprises', 'Toutes les entreprises', g.companies, g.categories.entreprise)}
        </div>)}
      </AsyncView>
    </Modal>
  );
}
