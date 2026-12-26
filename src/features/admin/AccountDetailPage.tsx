import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { AccessEvent, AccountStatus, PermissionRow, Profile } from '@/types/db';
import { STATUS_LABEL, statusBadge } from './AccountsPage';
import { useReferentials } from './useReferentials';
import { ResetAccessDialog } from './ResetAccessDialog';
import { BetaBadge } from '@/components/ui/BetaBadge';

type Action = { status: AccountStatus; title: string; label: string; tone: 'primary' | 'danger'; reason: 'required' | 'optional' };
const ACTIONS: Record<AccountStatus, Action[]> = {
  pending: [
    { status: 'approved', title: 'Approuver le compte', label: 'Approuver', tone: 'primary', reason: 'optional' },
    { status: 'refused', title: 'Refuser la demande', label: 'Refuser', tone: 'danger', reason: 'required' },
  ],
  approved: [
    { status: 'suspended', title: 'Suspendre l’accès', label: 'Suspendre', tone: 'danger', reason: 'required' },
    { status: 'revoked', title: 'Révoquer l’accès', label: 'Révoquer', tone: 'danger', reason: 'required' },
  ],
  suspended: [
    { status: 'approved', title: 'Réactiver l’accès', label: 'Réactiver', tone: 'primary', reason: 'optional' },
    { status: 'revoked', title: 'Révoquer l’accès', label: 'Révoquer', tone: 'danger', reason: 'required' },
  ],
  refused: [{ status: 'approved', title: 'Approuver le compte', label: 'Approuver', tone: 'primary', reason: 'optional' }],
  revoked: [{ status: 'approved', title: 'Réactiver l’accès', label: 'Réactiver', tone: 'primary', reason: 'required' }],
};

const EVENT_LABEL: Record<string, string> = {
  account_created: 'Création du compte', status_changed: 'Changement de statut', assignment_changed: 'Affectation modifiée',
  permission_granted: 'Permission accordée', permission_revoked: 'Permission retirée',
};

export function AccountDetailPage() {
  const { id = '' } = useParams();
  const { userId, can } = useAuth();
  const toast = useToast();
  const refs = useReferentials();
  const [action, setAction] = useState<Action | null>(null);
  const [resetting, setResetting] = useState(false);
  const q = useQuery(async () => {
    const [p, perms, catalogue, events, gp, sp] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', id).single(),
      supabase.from('user_permissions').select('permission_code').eq('user_id', id),
      supabase.from('permissions').select('*').order('category').order('code'),
      supabase.from('access_events').select('*').eq('user_id', id).order('created_at', { ascending: false }),
      supabase.from('grade_permissions').select('grade_id, permission_code'),
      supabase.from('service_permissions').select('service_id, permission_code'),
    ]);
    const profile = unwrap(p) as Profile;
    const inherited = new Map<string, string[]>();
    const add = (code: string, from: string) => inherited.set(code, [...(inherited.get(code) ?? []), from]);
    for (const x of unwrap(gp) as { grade_id: string; permission_code: string }[]) if (x.grade_id === profile.grade_id) add(x.permission_code, 'grade');
    for (const x of unwrap(sp) as { service_id: string; permission_code: string }[]) if (x.service_id === profile.service_id) add(x.permission_code, 'service');
    return {
      profile, inherited,
      granted: new Set((unwrap(perms) as { permission_code: string }[]).map((x) => x.permission_code)),
      catalogue: unwrap(catalogue) as PermissionRow[],
      events: unwrap(events) as AccessEvent[],
    };
  }, [id]);

  const [form, setForm] = useState({ rp_name: '', grade_id: '', service_id: '' });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data) setForm({ rp_name: q.data.profile.rp_name ?? '', grade_id: q.data.profile.grade_id ?? '', service_id: q.data.profile.service_id ?? '' });
  }, [q.data]);

  const isSelf = userId === id;
  const canPerms = can({ all: ['admin.permissions'] });

  return (
    <>
      <PageHeader title="Fiche compte" subtitle={<Link className="underline" to="/admin/comptes">← Retour aux comptes</Link>} />
      <AsyncView state={q}>{({ profile, granted, catalogue, events, inherited }) => (
        <div className="grid gap-6 lg:grid-cols-2">
          {profile.approved_by_role && (
            <div className="lg:col-span-2">
              <Alert tone="info" title="Compte approuvé par son rôle Discord">
                {profile.company_name}{profile.external_grade && <> · grade déclaré : <strong>{profile.external_grade}</strong></>}
                {profile.first_name && <> · {profile.first_name} {profile.last_name?.toUpperCase()}</>}
              </Alert>
            </div>)}
          {profile.extra_requested_at && (
            <div className="lg:col-span-2">
              <Alert tone="warning" title={`Demande d’accès complémentaire : ${profile.extra_kind === 'entreprise' ? 'dirigeant d’entreprise' : profile.extra_kind === 'service' ? 'service public' : 'Préfecture'}`}>
                <strong>{profile.first_name} {profile.last_name?.toUpperCase()}</strong>{profile.extra_company && <> — « {profile.extra_company} »</>}
                {' '}· {formatDateTime(profile.extra_requested_at)}{profile.extra_note && <> · « {profile.extra_note} »</>}
                <br />Compte déjà approuvé grâce à son rôle Discord ({profile.company_name}). Attribuez l’accès demandé (grade et service, entreprise ou service public).
              </Alert>
            </div>)}
          {profile.requested_at && (
            <div className="lg:col-span-2">
              <Alert tone={profile.access_kind === 'entreprise' || profile.access_kind === 'service' ? 'info' : 'success'}
                title={profile.access_kind === 'entreprise' ? 'Demande d’accès dirigeant d’entreprise' : profile.access_kind === 'service' ? 'Demande d’accès service public' : 'Demande d’accès Préfecture'}>
                <strong>{profile.first_name} {profile.last_name?.toUpperCase()}</strong>
                {profile.access_kind === 'entreprise' && <> — entreprise « {profile.company_name} »</>}
                {profile.access_kind === 'service' && <> — service « {profile.company_name} »</>}
                {' '}· {formatDateTime(profile.requested_at)}{profile.request_note && <> · « {profile.request_note} »</>}
                <br />{profile.access_kind === 'entreprise'
                  ? <>À traiter dans <Link className="underline" to="/entreprises?demandes=1">Entreprises</Link> (créer l’entreprise ou rattacher la personne) : aucune approbation Préfecture n’est nécessaire.</>
                  : profile.access_kind === 'service'
                  ? <>À traiter dans <Link className="underline" to="/budget?onglet=acces">Budget → Accès</Link> (rattacher la personne au compte du service) : aucune approbation Préfecture n’est nécessaire.</>
                  : profile.status === 'pending' ? 'À l’approbation, la fiche RH est créée automatiquement : il ne restera qu’à attribuer un grade et un service ci-dessous.' : null}
              </Alert>
            </div>)}
          <Card title="Identité et statut" actions={!isSelf && <>{ACTIONS[profile.status].map((a) => (
            <Button key={a.status} size="sm" variant={a.tone === 'danger' ? 'danger' : 'primary'} onClick={() => setAction(a)}>{a.label}</Button>))}
            {(profile.status !== 'pending' || profile.requested_at) && <Button size="sm" variant="secondary" onClick={() => setResetting(true)}>Retirer des effectifs</Button>}</>}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Statut</dt><dd><Badge tone={statusBadge(profile).tone}>{statusBadge(profile).label}</Badge></dd>
              <dt className="text-muted">Pseudonyme Discord</dt><dd>{profile.discord_username ?? '—'}</dd>
              <dt className="text-muted">Identifiant Discord</dt><dd className="font-mono">{profile.discord_id ?? '—'}</dd>
              <dt className="text-muted">Demande</dt><dd>{formatDateTime(profile.created_at)}</dd>
              <dt className="text-muted">Approbation</dt><dd>{formatDateTime(profile.approved_at)}</dd>
              <dt className="text-muted">Badges</dt><dd><BetaToggle profile={profile} onChanged={q.reload} /></dd>
            </dl>
            {isSelf && <p className="mt-3 text-xs text-muted">Vous ne pouvez pas modifier le statut de votre propre compte.</p>}
          </Card>

          <Card title="Affectation">
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault(); setSaving(true);
              try {
                unwrap(await supabase.rpc('admin_set_assignment', { p_user: id, p_rp_name: form.rp_name || null,
                  p_grade: form.grade_id || null, p_service: form.service_id || null, p_reason: null }));
                toast('success', 'Affectation enregistrée'); await q.reload();
              } catch (err) { toast('danger', errorMessage(err)); } finally { setSaving(false); }
            }}>
              <TextField label="Nom RP" value={form.rp_name} onChange={(e) => setForm({ ...form, rp_name: e.target.value })} minLength={2} maxLength={120} />
              <SelectField label="Grade" value={form.grade_id} onChange={(e) => setForm({ ...form, grade_id: e.target.value })}>
                <option value="">— Aucun —</option>
                {refs.data?.grades.filter((g) => g.active || g.id === form.grade_id).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </SelectField>
              <SelectField label="Service" value={form.service_id} onChange={(e) => setForm({ ...form, service_id: e.target.value })}>
                <option value="">— Aucun —</option>
                {refs.data?.services.filter((s) => s.active || s.id === form.service_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </SelectField>
              <p className="text-xs text-muted">Le compte reçoit aussi les permissions attribuées à son grade et à son service (Administration → Matrice des permissions). Le grade et le service sont reportés sur la fiche RH.</p>
              <Button type="submit" loading={saving}>Enregistrer l’affectation</Button>
            </form>
          </Card>

          <Card title="Permissions" className="lg:col-span-2">
            {profile.status !== 'approved' && <Alert tone="warning">Les permissions ne sont effectives et attribuables que pour un compte approuvé.</Alert>}
            {!canPerms && <Alert tone="info">La modification nécessite la permission « admin.permissions ».</Alert>}
            {inherited.size > 0 && <p className="mb-3 text-xs text-muted">Les permissions marquées « via grade » ou « via service » sont déjà données par l’affectation ; la case ne concerne que l’attribution individuelle.</p>}
            <PermissionChecklist userId={id} catalogue={catalogue} granted={granted} inherited={inherited}
              disabled={!canPerms || profile.status !== 'approved'} onChanged={q.reload} />
          </Card>

          <Card title="Historique des accès" className="lg:col-span-2">
            <ul className="divide-y divide-border text-sm">
              {events.map((ev) => (
                <li key={ev.id} className="py-2">
                  <span className="font-medium">{EVENT_LABEL[ev.action] ?? ev.action}</span>
                  {ev.to_status && <> : {ev.from_status ? `${STATUS_LABEL[ev.from_status].label} → ` : ''}{STATUS_LABEL[ev.to_status].label}</>}
                  {typeof ev.details?.permission === 'string' && <> — <code>{ev.details.permission}</code></>}
                  {ev.reason && <span className="text-muted"> — {ev.reason}</span>}
                  <span className="float-right text-xs text-muted">{formatDateTime(ev.created_at)}</span>
                </li>
              ))}
            </ul>
          </Card>

          {resetting && <ResetAccessDialog userId={id} name={profile.rp_name ?? profile.discord_username ?? 'Ce compte'} onClose={() => setResetting(false)} onDone={q.reload} />}
          {action && (
            <ConfirmDialog open title={action.title} confirmLabel={action.label} tone={action.tone} reason={action.reason}
              message={<>Compte <strong>{profile.rp_name ?? profile.discord_username}</strong> ({profile.discord_id}).</>}
              onClose={() => setAction(null)}
              onConfirm={async (reason) => {
                unwrap(await supabase.rpc('admin_set_account_status', { p_user: id, p_status: action.status, p_reason: reason || null }));
                toast('success', 'Statut mis à jour'); await q.reload();
              }} />
          )}
        </div>
      )}</AsyncView>
    </>
  );
}

function PermissionChecklist({ userId, catalogue, granted, inherited, disabled, onChanged }: {
  userId: string; catalogue: PermissionRow[]; granted: Set<string>; inherited: Map<string, string[]>; disabled: boolean; onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const byCat = catalogue.reduce<Record<string, PermissionRow[]>>((acc, p) => { (acc[p.category] ??= []).push(p); return acc; }, {});
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Object.entries(byCat).map(([cat, perms]) => (
        <fieldset key={cat} className="rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">{cat}</legend>
          {perms.map((p) => (
            <label key={p.code} className="flex items-start gap-2 py-1 text-sm">
              <input type="checkbox" className="mt-1" checked={granted.has(p.code)} disabled={disabled || busy !== null}
                onChange={async (e) => {
                  setBusy(p.code);
                  try {
                    unwrap(await supabase.rpc('admin_set_permission', { p_user: userId, p_permission: p.code, p_granted: e.target.checked, p_reason: null }));
                    await onChanged();
                  } catch (err) { toast('danger', errorMessage(err)); } finally { setBusy(null); }
                }} />
              <span>{p.label} {p.sensitive && <Badge tone="warning">sensible</Badge>}{inherited.get(p.code)?.map((from) => <Badge key={from} tone="info">via {from}</Badge>)}<br /><code className="text-xs text-muted">{p.code}</code></span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** Badge bêta-testeur : accordé ou retiré par un administrateur des comptes. */
function BetaToggle({ profile, onChanged }: { profile: Profile; onChanged: () => Promise<void> | void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!profile.beta_tester_at;
  const set = async (v: boolean) => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc('admin_set_beta_tester', { p_user: profile.id, p_on: v, p_reason: null }));
      toast('success', v ? 'Badge bêta-testeur accordé' : 'Badge bêta-testeur retiré'); await onChanged();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {on ? <span className="inline-flex items-center gap-1.5 font-medium"><BetaBadge size="md" /> Bêta-testeur</span> : <span className="text-muted">Aucun</span>}
      {on && <span className="text-xs text-muted">depuis le {formatDateTime(profile.beta_tester_at)}{profile.beta_tester_by_name ? ` (${profile.beta_tester_by_name})` : ''}</span>}
      {can({ all: ['admin.users'] }) && <Button size="sm" variant="secondary" loading={busy} onClick={() => void set(!on)}>{on ? 'Retirer le badge' : 'Accorder le badge bêta-testeur'}</Button>}
    </div>
  );
}
