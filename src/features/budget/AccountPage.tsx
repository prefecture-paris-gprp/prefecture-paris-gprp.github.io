import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDownLeft, BookOpen, Siren, ArrowUpRight, FileImage, Inbox, Landmark, PiggyBank, Plus, Settings2, Users, Webhook } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { ENVELOPE_MOVEMENT_KIND, MOVEMENT_KIND, REQUEST_STATUS, type AccountSummary, type Envelope, type EnvelopeMovement, type BudgetDocument, type BudgetRequest, type Movement, type OverviewAccount } from './api';
import { Amount, DocumentsList, EnvelopeAdjustModal, EnvelopeCards, FundsModal, RequestForm, SavingsModal, UrgencyBadge, type SavingsAction } from './components';
import { AccountForm } from './BudgetPage';
import { ServiceCrisisBanner } from '@/features/crise/components';

/** Compte d'un service (ou de la Préfecture) : budget, répartition, mouvements,
 *  demandes et bulletins. Même page pour les finances et pour le service. */
export function AccountPage() {
  const { id = '' } = useParams();
  const { can, budgetAccounts } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const manage = can({ all: ['budget.manage'] });
  const finance = can({ any: ['budget.read', 'budget.manage', 'budget.decide'] });
  const member = budgetAccounts.find((b) => b.account_id === id);
  const [funds, setFunds] = useState<'add' | 'remove' | 'transfer' | null>(null);
  const [newRequest, setNewRequest] = useState(false);
  const [settings, setSettings] = useState(false);
  const [envelope, setEnvelope] = useState(false);
  const [adjust, setAdjust] = useState<{ e: Envelope; mode: 'add' | 'remove' } | null>(null);
  const [savings, setSavings] = useState<{ e: Envelope; action: SavingsAction } | null>(null);
  const [webhook, setWebhook] = useState(false);
  const [addMember, setAddMember] = useState(false);
  const [removeMember, setRemoveMember] = useState<string | null>(null);
  const q = useQuery(async () => {
    const [s, m, r, d, o, em] = await Promise.all([
      supabase.rpc('budget_account_summary', { p_account: id }),
      supabase.from('budget_movements').select('*').eq('account_id', id).order('created_at', { ascending: false }).limit(300),
      supabase.from('budget_requests').select('*').eq('account_id', id).order('created_at', { ascending: false }).limit(200),
      supabase.from('budget_documents').select('id, ref, kind, account_id, request_id, period, status, path, error, created_at').eq('account_id', id).order('created_at', { ascending: false }).limit(60),
      finance ? supabase.rpc('budget_overview') : Promise.resolve({ data: [], error: null }),
      supabase.from('budget_envelope_movements').select('*').eq('account_id', id).order('created_at', { ascending: false }).limit(200),
    ]);
    return { s: unwrap(s) as AccountSummary, movements: unwrap(m) as Movement[], requests: unwrap(r) as BudgetRequest[], docs: unwrap(d) as BudgetDocument[],
      accounts: (unwrap(o) as OverviewAccount[] | null) ?? [], envMoves: unwrap(em) as EnvelopeMovement[] };
  }, [id]);

  useEffect(() => {
    const ch = supabase.channel(`acc-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'budget_envelope_movements', filter: `account_id=eq.${id}` }, () => void q.reload())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'budget_movements', filter: `account_id=eq.${id}` }, () => void q.reload()).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [id, q.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AsyncView state={q}>{({ s, movements, requests, docs, accounts, envMoves }) => {
      const envName = (eid: string | null) => s.envelopes.find((e) => e.id === eid)?.name ?? '—';
      const asOverview: OverviewAccount = { id: s.id, code: s.code, name: s.name, kind: s.kind, active: s.active, total: s.total, unallocated: s.unallocated,
        envelopes: s.envelopes.filter((e) => e.active !== false), pendingRequests: s.pendingRequests, urgentRequests: 0 };
      const canRequest = !!member || can({ any: ['budget.manage', 'budget.decide'] });
      const canMembers = manage || member?.role === 'responsable';
      return (
        <>
          <PageHeader eyebrow={s.kind === 'prefecture' ? 'Budget' : 'Service public'} title={s.name}
            subtitle={finance ? <Link className="underline" to="/budget">← Budget des services publics</Link> : 'Compte du service, enveloppes et demandes de moyens.'}
            actions={<div className="flex flex-wrap gap-2">
              {canRequest && s.kind === 'service' && <Button onClick={() => setNewRequest(true)}><Plus /> Nouvelle demande de moyens</Button>}
              {s.kind === 'service' && (member || can({ any: ['crise.read', 'crise.manage'] })) && <Link to={member ? `/crise/service/${s.id}` : `/crise/fiche/${s.id}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-ink hover:bg-surface-2"><Siren className="h-4 w-4 text-red-600" /> ORSEC / NOVI</Link>}
              {s.kind === 'service' && <Link to="/budget/manuel" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-surface-2"><BookOpen className="h-4 w-4" /> Manuel</Link>}
              {manage && <Button variant="secondary" onClick={() => setSettings(true)}><Settings2 /> Réglages</Button>}
            </div>} />
          {member && <ServiceCrisisBanner account={s.id} />}
          {!s.active && <div className="mb-4"><Alert tone="warning">Ce compte est désactivé.</Alert></div>}
          <div className="space-y-6">
            {s.kind === 'prefecture' ? (
              <Card title="Compte bancaire" icon={<Landmark />} actions={manage && <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setFunds('add')}><ArrowDownLeft /> Ajouter</Button>
                <Button size="sm" variant="secondary" onClick={() => setFunds('remove')}><ArrowUpRight /> Retirer</Button></div>}>
                <p className="text-3xl font-bold"><Amount value={s.total} /></p>
                <p className="mt-1 text-xs text-muted">Seul compte bancaire : il paie les demandes accordées des services et les salaires.</p>
              </Card>
            ) : <Alert tone="info">Les services publics n’ont pas de compte bancaire : le budget du service passe par ses enveloppes, et les demandes accordées sont payées par la Préfecture.</Alert>}

            <Card title="Enveloppes" icon={<PiggyBank />} description="Plafonds alloués par les finances : chaque demande accordée est prélevée sur l’enveloppe Salaires ou Moyens."
              actions={manage && <Button size="sm" variant="ghost" onClick={() => setEnvelope(true)}><Plus /> Nouvelle enveloppe</Button>}>
              <EnvelopeCards envelopes={s.envelopes} onAdjust={manage ? (e, mode) => setAdjust({ e, mode }) : undefined}
                onSavings={manage ? (e, action) => setSavings({ e, action }) : undefined} />
              {envMoves.length > 0 && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium">Historique des enveloppes ({envMoves.length})</summary>
                  <ul className="mt-2 divide-y divide-border text-sm">{envMoves.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                      <span className="w-28 text-xs text-muted">{formatDateTime(m.created_at)}</span>
                      <Badge>{ENVELOPE_MOVEMENT_KIND[m.kind] ?? m.kind}</Badge>
                      <span className="flex-1">{envName(m.envelope_id)} — {m.request_id ? <Link className="underline" to={`/budget/demande/${m.request_id}`}>{m.label}</Link> : m.label}</span>
                      <Amount value={m.amount} className={m.amount > 0 ? 'text-success' : ''} />
                    </li>))}</ul>
                </details>)}
            </Card>

            <Card title="Demandes de moyens" icon={<Inbox />}>
              <DataTable rows={requests} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/budget/demande/${r.id}`)} empty="Aucune demande" columns={[
                { key: 'u', header: 'Priorité', value: (r) => r.urgency, render: (r) => <UrgencyBadge u={r.urgency} /> },
                { key: 'ref', header: 'N°', value: (r) => r.ref, render: (r) => <span className="font-mono text-xs">{r.ref}</span> },
                { key: 'o', header: 'Objet', value: (r) => r.object, render: (r) => <>{r.object}<span className="block text-xs text-muted">{r.requester_name} · {formatDateTime(r.created_at)}</span></> },
                { key: 'm', header: 'Demandé', value: (r) => r.amount, render: (r) => <Amount value={r.amount} />, className: 'text-right' },
                { key: 'a', header: 'Accordé', value: (r) => r.amount_granted ?? 0, render: (r) => r.amount_granted != null ? <Amount value={r.amount_granted} /> : '—', className: 'text-right' },
                { key: 's', header: 'Statut', value: (r) => r.status, render: (r) => <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge> },
              ]} />
            </Card>

            {(s.kind === 'prefecture' || movements.length > 0) && <Card title={s.kind === 'prefecture' ? 'Mouvements' : 'Ancien compte bancaire (archive)'}
              description={s.kind === 'prefecture' ? 'Registre des écritures : rien n’est jamais modifié ni supprimé.' : 'Historique conservé du compte bancaire clôturé du service.'}>
              <DataTable rows={movements} rowKey={(m) => m.id} empty="Aucun mouvement" columns={[
                { key: 'd', header: 'Date', value: (m) => m.created_at, render: (m) => <span className="whitespace-nowrap text-xs">{formatDate(m.effective_on)}</span> },
                { key: 'k', header: 'Opération', value: (m) => MOVEMENT_KIND[m.kind] ?? m.kind, render: (m) => <Badge>{MOVEMENT_KIND[m.kind] ?? m.kind}</Badge> },
                { key: 'l', header: 'Libellé', value: (m) => m.label, render: (m) => <>{m.request_id ? <Link className="underline" to={`/budget/demande/${m.request_id}`}>{m.label}</Link> : m.label}
                  {m.created_by_name && <span className="block text-xs text-muted">{m.created_by_name}</span>}</> },
                { key: 'a', header: 'Montant', value: (m) => m.amount, render: (m) => <Amount value={m.amount} className={m.amount > 0 ? 'text-success' : ''} />, className: 'text-right' },
              ]} />
            </Card>}

            <Card title="Bulletins" icon={<FileImage />} description="Demandes, décisions et états de paye, tels qu’envoyés sur Discord.">
              <DocumentsList docs={docs} />
            </Card>

            {s.members && (
              <Card title="Accès à l’espace du service" icon={<Users />} actions={canMembers && <Button size="sm" onClick={() => setAddMember(true)}><Plus /> Ajouter</Button>}>
                {s.members.length === 0 ? <p className="text-sm text-muted">Personne n’a encore accès à cet espace.</p> : (
                  <ul className="divide-y divide-border text-sm">{s.members.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="flex-1 font-medium">{m.name} <span className="font-mono text-xs text-muted">{m.discordId}</span></span>
                      <Badge tone={m.role === 'responsable' ? 'info' : 'neutral'}>{m.role === 'responsable' ? 'Responsable' : 'Membre'}</Badge>
                      {(manage || (member?.role === 'responsable' && m.role === 'membre')) && <Button size="sm" variant="ghost" onClick={() => setRemoveMember(m.id)}>Retirer</Button>}
                    </li>))}</ul>)}
              </Card>)}
          </div>

          {funds && <FundsModal mode={funds} account={asOverview} accounts={accounts.length ? accounts : [asOverview]} onClose={() => setFunds(null)} onDone={q.reload} />}
          {newRequest && <RequestForm accountId={s.id} accountName={s.name} onClose={() => setNewRequest(false)} onDone={(rid) => navigate(`/budget/demande/${rid}`)} />}
          {settings && <SettingsModal s={s} onWebhook={() => { setSettings(false); setWebhook(true); }} onClose={() => setSettings(false)} onDone={async () => { setSettings(false); await q.reload(); }} />}
          {envelope && <EnvelopeModal accountId={s.id} onClose={() => setEnvelope(false)} onDone={async () => { setEnvelope(false); await q.reload(); }} />}
          {savings && <SavingsModal envelope={savings.e} envelopes={s.envelopes} accountId={s.id} accountName={s.name} action={savings.action}
            onClose={() => setSavings(null)} onDone={q.reload} />}
          {adjust && <EnvelopeAdjustModal envelope={adjust.e} accountName={s.name} mode={adjust.mode} onClose={() => setAdjust(null)} onDone={q.reload} />}
          {webhook && <WebhookModal s={s} onClose={() => setWebhook(false)} onDone={async () => { setWebhook(false); await q.reload(); }} />}
          {addMember && <MemberModal accountId={s.id} canResponsable={manage} onClose={() => setAddMember(false)} onDone={async () => { setAddMember(false); await q.reload(); }} />}
          {removeMember && <ConfirmDialog open title="Retirer l’accès" tone="danger" confirmLabel="Retirer" message="La personne n’aura plus accès à l’espace de ce service." onClose={() => setRemoveMember(null)}
            onConfirm={async () => { unwrap(await supabase.rpc('budget_member_remove', { p_member: removeMember })); toast('success', 'Accès retiré'); await q.reload(); }} />}
        </>
      );
    }}</AsyncView>
  );
}

function SettingsModal({ s, onWebhook, onClose, onDone }: { s: AccountSummary; onWebhook: () => void; onClose: () => void; onDone: () => Promise<void> }) {
  return <AccountForm initial={{ id: s.id, name: s.name, discordRoleId: s.discordRoleId, active: s.active }} onClose={onClose} onDone={onDone}
    extra={<Button variant="ghost" onClick={onWebhook}><Webhook /> Webhook{s.hasWebhook ? ' (défini)' : ''}</Button>} />;
}

function WebhookModal({ s, onClose, onDone }: { s: AccountSummary; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [exclusive, setExclusive] = useState(!!s.webhookExclusive);
  const ok = /^https:\/\/(ptb\.|canary\.)?(discord|discordapp)\.com\/api\/webhooks\/[0-9]{5,25}\/[A-Za-z0-9_-]{20,200}$/.test(url.trim());
  const save = async (value: string | null) => {
    try {
      unwrap(await supabase.rpc('budget_account_set_webhook', { p_id: s.id, p_url: value, p_exclusive: exclusive }));
      toast('success', value === '' ? 'Webhook retiré' : 'Webhook enregistré'); await onDone();
    } catch (e) { toast('danger', errorMessage(e)); }
  };
  const canSave = url.trim() ? ok : s.hasWebhook && exclusive !== !!s.webhookExclusive;
  return (
    <Modal open title={`Webhook Discord — ${s.name}`} onClose={onClose} footer={<>
      {s.hasWebhook && <Button variant="ghost" onClick={() => void save('')}>Retirer le webhook</Button>}
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!canSave} onClick={() => void save(url.trim() || null)}>Enregistrer</Button></>}>
      <p className="text-sm">Les notifications destinées à ce service (décisions, précisions, fonds reçus{s.kind === 'prefecture' ? ', états de paye' : ''}) partent dans ce salon. Sans webhook propre, c’est le webhook de l’événement (Administration → Notifications Discord) qui est utilisé.</p>
      <TextField label="URL du webhook" type="password" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)}
        placeholder={s.hasWebhook ? 'Webhook enregistré — saisir une nouvelle URL pour le remplacer' : 'https://discord.com/api/webhooks/…'} error={url && !ok ? 'Adresse de webhook Discord attendue' : null} />
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
        <span><strong>Uniquement ce salon</strong> : les demandes de moyens, réponses, prévisions et demandes de crise de ce service partent aussi ici, et plus dans le salon des Finances.</span></label>
    </Modal>
  );
}

function EnvelopeModal({ accountId, onClose, onDone }: { accountId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', kind: 'autre' });
  return (
    <Modal open title="Nouvelle enveloppe" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={v.name.trim().length < 2} onClick={async () => {
        try { unwrap(await supabase.rpc('budget_envelope_save', { p_id: null, p_account: accountId, p_name: v.name.trim(), p_kind: v.kind, p_active: true })); toast('success', 'Enveloppe créée'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); }
      }}>Créer</Button></>}>
      <TextField label="Nom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Véhicules, Formation, Réserve…" maxLength={60} />
      <SelectField label="Type" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}><option value="autre">Autre</option><option value="moyens">Moyens</option><option value="salaires">Salaires</option></SelectField>
      <p className="text-xs text-muted">Allouez-la ensuite avec « Allouer ».</p>
    </Modal>
  );
}

function MemberModal({ accountId, canResponsable, onClose, onDone }: { accountId: string; canResponsable: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', discord: '', role: 'membre' });
  return (
    <Modal open title="Donner accès à l’espace du service" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={v.name.trim().length < 2 || !/^[0-9]{5,25}$/.test(v.discord)} onClick={async () => {
        try { unwrap(await supabase.rpc('budget_member_add', { p_account: accountId, p_discord: v.discord, p_name: v.name.trim(), p_role: v.role })); toast('success', 'Accès accordé'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); }
      }}>Ajouter</Button></>}>
      <TextField label="Nom et prénom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <TextField label="Identifiant Discord" required inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value.trim() })} hint="Clic droit (appui long) sur le profil → Copier l’identifiant." />
      {canResponsable && <SelectField label="Rôle" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
        <option value="membre">Membre</option><option value="responsable">Responsable (peut ajouter des membres)</option></SelectField>}
    </Modal>
  );
}
