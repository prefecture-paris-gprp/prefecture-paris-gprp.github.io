import { useEffect, useState } from 'react';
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
  const [code, setCode] = useState<{ code: string; expires_at: string; max_uses: number } | null>(null);
  const [multi, setMulti] = useState(false);
  const [uses, setUses] = useState(3);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [revoke, setRevoke] = useState<Device | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_devices_list', { p_all: all })) as Device[], [all]);

  useEffect(() => { if (!code) return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [code]);
  const left = code ? Math.max(0, Math.round((new Date(code.expires_at).getTime() - now) / 1000)) : 0;

  const generate = async () => {
    setBusy(true);
    try { setCode(unwrap(await supabase.rpc('portable_code_create', multi ? { p_uses: uses, p_hours: hours } : { p_uses: 1, p_hours: 0 })) as { code: string; expires_at: string; max_uses: number }); setNow(Date.now()); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };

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
              <li>Sur le téléphone en jeu, ouvrez <span className="font-mono text-ink">{PORTABLE_URL}</span></li>
              <li>Générez un code ci-dessous et saisissez-le sur le téléphone, ou créez votre identifiant de connexion.</li>
              <li>Chaque appareil connecté reste connecté jusqu’à ce que vous le déconnectiez ci-dessous.</li>
            </ol>
            {!(code && left > 0) && (
              <div className="mb-3 space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="radio" checked={!multi} onChange={() => setMulti(false)} /> Un seul appareil (valable 10 minutes)</label>
                <label className="flex items-center gap-2"><input type="radio" checked={multi} onChange={() => setMulti(true)} /> Plusieurs appareils</label>
                {multi && (
                  <div className="flex flex-wrap gap-3 pl-6">
                    <label className="flex items-center gap-2">Appareils
                      <select className="field-input w-auto py-1" value={uses} onChange={(e) => setUses(Number(e.target.value))}>
                        {[2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                    <label className="flex items-center gap-2">Valable
                      <select className="field-input w-auto py-1" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                        <option value={1}>1 heure</option><option value={24}>24 heures</option><option value={168}>7 jours</option></select></label>
                  </div>)}
              </div>)}
            {code && left > 0 ? (
              <div className="rounded-xl border border-primary/40 bg-primary-soft p-4 text-center">
                <p className="font-mono text-3xl font-bold tracking-[0.3em] text-primary">{code.code.slice(0, 4)} {code.code.slice(4)}</p>
                <p className="mt-1 text-xs text-muted">Valable encore {left >= 3600 ? `${Math.floor(left / 3600)} h ${Math.floor((left % 3600) / 60)} min` : `${Math.floor(left / 60)} min ${String(left % 60).padStart(2, '0')} s`} · {code.max_uses > 1 ? `jusqu’à ${code.max_uses} appareils` : 'un seul appareil'}</p>
                <p className="mt-1 text-xs text-muted">Notez-le maintenant : il ne sera plus affiché après avoir quitté la page.</p>
              </div>
            ) : (
              <Button loading={busy} onClick={() => void generate()}><KeyRound /> {code ? 'Code expiré : en générer un autre' : 'Générer un code'}</Button>
            )}
            {code && left > 0 && <Button className="mt-3" size="sm" variant="secondary" loading={busy} onClick={() => void generate()}>Nouveau code (annule celui-ci)</Button>}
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
        message={revoke && <>L’appareil <strong>{revoke.label}</strong> sera déconnecté immédiatement. Il faudra un nouveau code ou votre identifiant pour le reconnecter.</>}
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
