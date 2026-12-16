import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Badge, Alert } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatSiren } from '@/lib/format';
import type { Company, CompanyLeader } from '@/types/db';

interface Row extends Company { leader: CompanyLeader | null }

export function CompaniesPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const [creating, setCreating] = useState<Partial<CompanyDraft> | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const q = useQuery(async () => {
    const [c, l] = await Promise.all([
      supabase.from('companies').select('*').order('name'),
      supabase.from('company_leaders').select('*').is('ended_at', null),
    ]);
    const leaders = unwrap(l) as CompanyLeader[];
    return (unwrap(c) as Company[]).map((x) => ({ ...x, leader: leaders.find((y) => y.company_id === x.id) ?? null }));
  }, []);
  const columns: Column<Row>[] = [
    { key: 'code', header: 'Identifiant', value: (r) => r.code, render: (r) => <><span className="font-mono text-xs">{r.code}</span>{r.siren && <span className="block font-mono text-[11px] text-muted">SIRET {formatSiren(r.siret)}</span>}</> },
    { key: 'name', header: 'Dénomination', value: (r) => `${r.name} ${r.aliases.join(' ')}`, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'activity', header: 'Activité', value: (r) => r.activity, render: (r) => r.activity ?? '—' },
    { key: 'leader', header: 'Dirigeant actuel', value: (r) => r.leader?.rp_name, render: (r) => r.leader?.rp_name ?? <span className="text-muted">Aucun</span> },
    { key: 'active', header: 'Statut', value: (r) => (r.active ? 'active' : 'inactive'), render: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Active' : 'Inactive'}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Entreprises" subtitle="Chaque entreprise est indépendante du compte Discord de son dirigeant."
        actions={can({ all: ['companies.manage'] }) && <Button onClick={() => setCreating({})}>Nouvelle entreprise</Button>} />
      {can({ all: ['companies.manage'] }) && <AccessRequests companies={q.data ?? []} onCreate={setCreating} onDone={q.reload} />}
      <Card>
        <AsyncView state={q}>{(rows) => (
          <DataTable rows={rows.filter((r) => showInactive || r.active)} columns={columns} rowKey={(r) => r.id}
            onRowClick={(r) => navigate(`/entreprise/${r.id}`)} empty="Aucune entreprise"
            toolbar={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Afficher les inactives</label>} />
        )}</AsyncView>
      </Card>
      {creating && <CreateCompany initial={creating} onClose={() => setCreating(null)} onCreated={(id) => navigate(`/entreprise/${id}`)} />}
    </>
  );
}

interface CompanyDraft { name: string; activity: string; discord: string; leader: string; mode: string; start: string }
interface AccessRequest { profile_id: string; discord_id: string; discord_username: string | null; first_name: string; last_name: string;
  company_name: string; request_note: string | null; requested_at: string; companies: CompanyLink[] }
export interface CompanyLink { company_id: string; name: string; role: string; leader: boolean }

/** Demandes d'accès « dirigeant » : créer l'entreprise ou rattacher la personne à une entreprise existante. */
function AccessRequests({ companies, onCreate, onDone }: { companies: Row[]; onCreate: (d: Partial<CompanyDraft>) => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('company_access_requests')) as AccessRequest[], []);
  const [attach, setAttach] = useState<AccessRequest | null>(null);
  const [company, setCompany] = useState('');
  const [role, setRole] = useState<'dirigeant' | 'declarant'>('dirigeant');
  const [busy, setBusy] = useState<string | null>(null);
  if (!q.data?.length) return null;
  const fullName = (r: AccessRequest) => r.first_name || r.last_name ? `${r.first_name} ${r.last_name.toUpperCase()}`.trim() : (r.discord_username ?? r.discord_id);
  const accept = async (r: AccessRequest) => {
    setBusy(r.profile_id);
    try {
      unwrap(await supabase.rpc('company_access_approve', { p_user: r.profile_id, p_reason: null }));
      toast('success', `${fullName(r)} est accepté(e) en PDG`); await q.reload(); await onDone();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="mb-6">
      <Card title={`Demandes d’accès dirigeant (${q.data.length})`} description="Personnes connectées avec Discord qui demandent l’accès à leur entreprise. « Déjà PDG » : la personne est déjà enregistrée comme dirigeante, il suffit d’accepter.">
        <ul className="divide-y divide-border">{q.data.map((r) => (
          <li key={r.profile_id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-[220px] flex-1">
              <p className="font-medium">{r.company_name || <span className="text-muted">Formulaire non rempli</span>} — {fullName(r)}</p>
              <p className="text-xs text-muted">Discord {r.discord_username ?? ''} <span className="font-mono">{r.discord_id}</span> · {formatDateTime(r.requested_at)}{r.request_note ? ` · « ${r.request_note} »` : ''}</p>
              <CompanyLinks links={r.companies} />
            </div>
            {r.companies.length > 0
              ? <Button size="sm" loading={busy === r.profile_id} onClick={() => void accept(r)}>Accepter en PDG</Button>
              : <Button size="sm" onClick={() => onCreate({ name: r.company_name, discord: r.discord_id, leader: fullName(r) })}>Créer l’entreprise</Button>}
            <Button size="sm" variant="secondary" onClick={() => { setAttach(r); setCompany(''); setRole('dirigeant'); }}>Rattacher à une entreprise</Button>
          </li>))}
        </ul>
      </Card>
      {attach && <Modal open title={`Rattacher ${fullName(attach)}`} onClose={() => setAttach(null)} footer={<>
        <Button variant="secondary" onClick={() => setAttach(null)}>Annuler</Button>
        <Button disabled={!company} onClick={async () => {
          try {
            if (role === 'dirigeant') unwrap(await supabase.rpc('company_set_leader', { p_company: company, p_discord: attach.discord_id, p_rp_name: fullName(attach), p_reason: 'Demande d’accès dirigeant' }));
            else unwrap(await supabase.rpc('company_add_declarant', { p_company: company, p_discord: attach.discord_id, p_name: fullName(attach), p_valid_until: null }));
            unwrap(await supabase.rpc('company_access_approve', { p_user: attach.profile_id, p_reason: 'Demande d’accès dirigeant' }));
            toast('success', 'Accès accordé : la personne accède maintenant à l’entreprise'); setAttach(null); await q.reload(); await onDone();
          } catch (e) { toast('danger', errorMessage(e)); }
        }}>{role === 'dirigeant' ? 'Désigner comme dirigeant' : 'Ajouter comme déclarant'}</Button></>}>
        <SelectField label="Rôle" value={role} onChange={(e) => setRole(e.target.value as 'dirigeant' | 'declarant')}>
          <option value="dirigeant">Dirigeant (remplace le dirigeant actuel)</option>
          <option value="declarant">Déclarant (fait les déclarations, le dirigeant reste en place)</option>
        </SelectField>
        <SelectField label="Entreprise" value={company} onChange={(e) => setCompany(e.target.value)}
          hint={role === 'dirigeant' ? 'La personne devient le dirigeant actuel ; l’ancien dirigeant perd l’accès (historique conservé).' : 'La personne pourra déclarer, saisir les charges et gérer les salariés.'}>
          <option value="">— Choisir —</option>
          {companies.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}{c.leader ? ` (actuel : ${c.leader.rp_name})` : ''}</option>)}
        </SelectField>
      </Modal>}
    </div>
  );
}

/** « Déjà PDG de X » : entreprises auxquelles la personne a déjà accès. */
export function CompanyLinks({ links }: { links: CompanyLink[] }) {
  if (!links.length) return null;
  return <div className="mt-1 flex flex-wrap gap-1">{links.map((l) => (
    <Badge key={l.company_id} tone="success">{l.leader ? 'Déjà PDG' : l.role === 'dirigeant' ? 'Déjà dirigeant' : 'Déjà déclarant'} : {l.name}</Badge>))}</div>;
}

function CreateCompany({ initial, onClose, onCreated }: { initial: Partial<CompanyDraft>; onClose: () => void; onCreated: (id: string) => void }) {
  const toast = useToast();
  const [v, setV] = useState<CompanyDraft>({ name: '', activity: '', discord: '', leader: '', mode: 'auto', start: '', ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const discordOk = v.discord === '' || /^[0-9]{5,25}$/.test(v.discord);
  const leaderOk = v.discord === '' || v.leader.trim().length >= 2;
  return (
    <Modal open title="Nouvelle entreprise" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!v.name.trim() || !discordOk || !leaderOk || (v.start !== '' && !/^\d{4}-S\d{2}$/.test(v.start))} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          const id = unwrap(await supabase.rpc('company_create', { p_name: v.name, p_activity: v.activity || null,
            p_leader_discord: v.discord || null, p_leader_name: v.leader || null, p_exemption_mode: v.mode,
            p_activity_start: v.start || null, p_reason: 'Création' })) as string;
          toast('success', 'Entreprise créée'); onCreated(id);
        } catch (e) { setErr(errorMessage(e)); setBusy(false); }
      }}>Créer</Button></>}>
      <TextField label="Dénomination" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <TextField label="Activité / secteur" value={v.activity} onChange={(e) => setV({ ...v, activity: e.target.value })} />
      <TextField label="Identifiant Discord du dirigeant" inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value.trim() })}
        error={discordOk ? null : 'Identifiant numérique Discord attendu (pas un pseudonyme)'} hint="Clic droit sur le profil Discord → Copier l’identifiant" />
      <TextField label="Nom RP du dirigeant" value={v.leader} onChange={(e) => setV({ ...v, leader: e.target.value })} error={leaderOk ? null : 'Nom RP obligatoire'} />
      <SelectField label="Exonération de démarrage" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>
        <option value="auto">Automatique</option><option value="accordee">Sur décision uniquement</option><option value="aucune">Aucune</option>
      </SelectField>
      <TextField label="Début d’activité (AAAA-Snn)" placeholder="2026-S48" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value.trim() })} />
      {err && <Alert tone="danger">{err}</Alert>}
    </Modal>
  );
}
