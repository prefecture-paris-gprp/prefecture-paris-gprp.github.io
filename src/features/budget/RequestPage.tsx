import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, FileImage, HelpCircle, MessageSquare, Send, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { AttachPicker, AttachmentLinks, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { TextArea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatEuro } from '@/lib/format';
import { kickDocuments, NATURE, REQUEST_STATUS, URGENCY, type AccountSummary, type BudgetDocument, type BudgetRequest, type BudgetSettings, type OverviewAccount, type RequestMessage } from './api';
import { Amount, DocumentsList, UrgencyBadge } from './components';

export function RequestPage() {
  const { id = '' } = useParams();
  const { can, budgetAccounts, profile } = useAuth();
  const toast = useToast();
  const [decide, setDecide] = useState(false);
  const [reject, setReject] = useState(false);
  const [ask, setAsk] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reply, setReply] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const q = useQuery(async () => {
    const r = unwrap(await supabase.from('budget_requests').select('*').eq('id', id).maybeSingle()) as BudgetRequest | null;
    if (!r) return null;
    const [m, d, s] = await Promise.all([
      supabase.from('budget_request_messages').select('*').eq('request_id', id).order('created_at'),
      supabase.from('budget_documents').select('id, ref, kind, account_id, request_id, period, status, path, error, created_at').eq('request_id', id).order('created_at'),
      supabase.rpc('budget_account_summary', { p_account: r.account_id }),
    ]);
    return { r, messages: unwrap(m) as RequestMessage[], docs: unwrap(d) as BudgetDocument[], account: unwrap(s) as AccountSummary };
  }, [id]);
  // Bulletins en cours de production : rafraîchissement automatique.
  useEffect(() => {
    if (!q.data?.docs.some((d) => d.status === 'pending')) return;
    const t = window.setTimeout(() => void q.reload(), 8000);
    return () => window.clearTimeout(t);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AsyncView state={q}>{(data) => {
      if (!data) return <Alert tone="danger" title="Demande introuvable">Cette demande n’existe pas ou vous n’y avez pas accès.</Alert>;
      const { r, messages, docs, account } = data;
      const open = r.status === 'recue' || r.status === 'precisions';
      const isMember = budgetAccounts.some((b) => b.account_id === r.account_id);
      const canDecide = can({ all: ['budget.decide'] });
      const awaiting = r.status === 'a_valider';
      const alone = can({ all: ['budget.decide_alone'] });
  const canValidate = awaiting && canDecide && (r.first_decision_by !== profile?.id || alone);
      const validate = async () => {
        setBusy(true);
        try {
          const st = unwrap(await supabase.rpc('budget_request_validate', { p_request: r.id, p_approve: true, p_comment: null })) as string;
          toast('success', st === 'refusee' ? 'Refus validé' : 'Décision validée : prélèvement effectué'); void kickDocuments(); await q.reload();
        } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
      };
      const rows = r.decision_lines ?? r.lines.map((l) => ({ ...l, quantiteDemandee: l.quantite, prixDemande: l.prixUnitaire, motif: null }));
      const send = async () => {
        setBusy(true);
        try {
          const att = await uploadAttachments(files);
          unwrap(await supabase.rpc('budget_request_reply', { p_request: r.id, p_message: reply.trim() || '(pièce jointe)', p_lines: null, p_attachments: att.length ? att : null }));
          setReply(''); setFiles([]); toast('success', 'Message envoyé'); await q.reload(); }
        catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
      };
      return (
        <>
          <PageHeader eyebrow={`Demande de moyens · ${account.name}`} title={r.object}
            subtitle={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{r.ref}</span><UrgencyBadge u={r.urgency} />
              <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
              <Link className="underline" to={`/budget/compte/${r.account_id}`}>{account.name}</Link></span>}
            actions={<div className="flex flex-wrap gap-2">
              {open && canDecide && <><Button onClick={() => setDecide(true)}><CheckCircle2 /> Décider</Button>
                <Button variant="secondary" onClick={() => setAsk(true)}><HelpCircle /> Demander des précisions</Button></>}
              {open && (isMember || canDecide) && <Button variant="ghost" onClick={() => setCancel(true)}><XCircle /> Annuler la demande</Button>}
            </div>} />
          <div className={`mb-4 rounded-xl border p-4 ${URGENCY[r.urgency].badge}`}>
            <p className="text-sm"><strong>Priorité {URGENCY[r.urgency].label.toLowerCase()}</strong> · {NATURE[r.nature] ?? r.nature} · demandée par {r.requester_name} le {formatDateTime(r.created_at)}</p>
          </div>
          {awaiting && <div className="mb-4"><Alert tone="warning" title="Seconde validation requise">
            {r.first_decision_by_name} propose d’accorder <strong>{formatEuro(r.amount_granted ?? 0)}</strong> le {formatDateTime(r.first_decision_at)}
            {' '}(enveloppe {account.envelopes.find((e) => e.id === r.envelope_id)?.name ?? '—'}, {r.decision_pay ? 'virement depuis la Préfecture' : 'sans virement'}).
            {' '}Rien n’est prélevé tant qu’une autre personne n’a pas validé.
            {canValidate && <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" loading={busy} onClick={() => void validate()}><CheckCircle2 /> Valider la décision</Button>
              <Button size="sm" variant="secondary" onClick={() => setReject(true)}><XCircle /> Rejeter</Button></div>}
            {awaiting && canDecide && !canValidate && <p className="mt-2 text-xs">Vous êtes l’auteur de cette décision : la validation revient à une autre personne.</p>}
          </Alert></div>}
          {r.status === 'precisions' && isMember && <div className="mb-4"><Alert tone="warning" title="Les finances demandent des précisions">Répondez ci-dessous : la demande leur sera renvoyée.</Alert></div>}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="space-y-6">
              <Card title="Articles">
                <div className="overflow-x-auto"><table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted"><th className="py-2 pr-2">Article</th><th className="px-2 py-2 text-right">Demandé</th>
                    {r.decision_lines && <th className="px-2 py-2 text-right">Accordé</th>}<th className="py-2 pl-2 text-right">Montant</th></tr></thead>
                  <tbody className="divide-y divide-border">{rows.map((l, i) => (
                    <tr key={i}>
                      <td className="py-2 pr-2 font-medium">{l.designation}{l.motif && <span className="block text-xs font-normal text-muted">↳ {l.motif}</span>}</td>
                      <td className="tabular whitespace-nowrap px-2 py-2 text-right font-mono text-xs">{l.quantiteDemandee} × {formatEuro(l.prixDemande)}</td>
                      {r.decision_lines && <td className={`tabular whitespace-nowrap px-2 py-2 text-right font-mono text-xs ${l.quantite === 0 ? 'text-danger' : l.quantite !== l.quantiteDemandee || l.prixUnitaire !== l.prixDemande ? 'text-warning' : ''}`}>
                        {l.quantite === 0 ? 'refusé' : `${l.quantite} × ${formatEuro(l.prixUnitaire)}`}</td>}
                      <td className="py-2 pl-2 text-right"><Amount value={r.decision_lines ? l.quantite * l.prixUnitaire : l.quantiteDemandee * l.prixDemande} /></td>
                    </tr>))}</tbody>
                </table></div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-border p-3"><p className="text-xs text-muted">Montant demandé</p><p className="text-xl font-bold"><Amount value={r.amount} /></p></div>
                  <div className={`rounded-lg border p-3 ${r.amount_granted == null ? 'border-border' : r.status === 'refusee' ? 'border-danger/40' : 'border-success/40'}`}>
                    <p className="text-xs text-muted">Crédits accordés</p><p className="text-xl font-bold">{r.amount_granted == null ? '—' : <Amount value={r.amount_granted} />}</p></div>
                </div>
                {r.justification && <div className="mt-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Justification</p><p className="mt-1 whitespace-pre-wrap text-sm">{r.justification}</p></div>}
                {r.decision_comment && <div className="mt-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Observations des finances</p><p className="mt-1 whitespace-pre-wrap text-sm">{r.decision_comment}</p></div>}
                {r.decided_by_name && <p className="mt-3 text-xs text-muted">Décision de {r.decided_by_name} le {formatDateTime(r.decided_at)}
                  {!!r.amount_granted && <> · prélevé sur l’enveloppe {account.envelopes.find((e) => e.id === r.envelope_id)?.name ?? '—'}
                    {r.paid_from_prefecture != null && (r.paid_from_prefecture ? ', versé par la Préfecture' : ', sans virement')}</>}</p>}
              </Card>
              <Card title="Bulletins" icon={<FileImage />}><DocumentsList docs={docs} /></Card>
            </div>
            <Card title="Échanges" icon={<MessageSquare />}>
              <ul className="space-y-3">
                {messages.length === 0 && <li className="text-sm text-muted">Aucun échange pour l’instant.</li>}
                {messages.map((m) => (
                  <li key={m.id} className={`rounded-lg p-3 text-sm ${m.from_finance ? 'bg-primary-soft' : 'bg-surface-2'}`}>
                    <p className="text-xs font-semibold">{m.author_name} <span className="font-normal text-muted">· {m.from_finance ? 'Finances' : account.name} · {formatDateTime(m.created_at)}</span></p>
                    <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                    <AttachmentLinks items={m.attachments} />
                  </li>))}
              </ul>
              {open && (isMember || canDecide) && (
                <div className="mt-4 space-y-2">
                  <TextArea label={isMember ? 'Répondre aux finances' : 'Message au service'} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={4000} />
                  <PendingFiles files={files} onChange={setFiles} />
                  <div className="flex flex-wrap items-center gap-2">
                    <AttachPicker files={files} onChange={setFiles} disabled={busy} />
                    <Button size="sm" loading={busy} disabled={!reply.trim() && !files.length} onClick={() => void send()}><Send /> Envoyer</Button>
                  </div>
                </div>)}
            </Card>
          </div>
          {decide && <DecideModal r={r} account={account} onClose={() => setDecide(false)} onDone={async () => { setDecide(false); void kickDocuments(); await q.reload(); }} />}
          {reject && <ConfirmDialog open title="Rejeter la décision" tone="danger" confirmLabel="Rejeter" reason="required"
            message={<>La décision proposée par {r.first_decision_by_name} est annulée et la demande revient « à traiter ». L’auteur est prévenu.</>}
            onClose={() => setReject(false)} onConfirm={async (msg) => { unwrap(await supabase.rpc('budget_request_validate', { p_request: r.id, p_approve: false, p_comment: msg })); toast('success', 'Décision rejetée'); await q.reload(); }} />}
          {ask && <ConfirmDialog open title="Demander des précisions" confirmLabel="Envoyer" reason="required" message={<>Le service <strong>{account.name}</strong> est notifié (site et Discord) et pourra répondre.</>}
            onClose={() => setAsk(false)} onConfirm={async (msg) => { unwrap(await supabase.rpc('budget_request_ask', { p_request: r.id, p_message: msg })); toast('success', 'Précisions demandées'); await q.reload(); }} />}
          {cancel && <ConfirmDialog open title="Annuler la demande" tone="danger" confirmLabel="Annuler la demande" reason="optional" message="La demande est close sans décision ; elle reste dans l’historique."
            onClose={() => setCancel(false)} onConfirm={async (msg) => { unwrap(await supabase.rpc('budget_request_cancel', { p_request: r.id, p_reason: msg || null })); toast('success', 'Demande annulée'); await q.reload(); }} />}
        </>
      );
    }}</AsyncView>
  );
}

function DecideModal({ r, account, onClose, onDone }: { r: BudgetRequest; account: AccountSummary; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const { can } = useAuth();
  const [rows, setRows] = useState(r.lines.map((l) => ({ quantite: String(l.quantite), prix: String(l.prixUnitaire), motif: '' })));
  const envKind = r.nature === 'salaires' ? 'salaires' : 'moyens';
  const mainEnv = account.envelopes.find((e) => e.kind === envKind && e.active !== false);
  const savings = account.envelopes.find((e) => e.kind === 'economies' && e.active !== false);
  const [fromSavings, setFromSavings] = useState(false);
  const env = fromSavings && savings ? savings : mainEnv;
  // Demande de moyens : par défaut, le compte de la Préfecture n'est pas débité (seule l'enveloppe l'est).
  const [pay, setPay] = useState(account.kind === 'service' && r.nature === 'salaires');
  const pref = useQuery(async () => (unwrap(await supabase.rpc('budget_overview')) as OverviewAccount[]).find((a) => a.kind === 'prefecture') ?? null, []);
  const settings = useQuery(async () => unwrap(await supabase.rpc('budget_settings')) as BudgetSettings, []);
  const dv = settings.data?.doubleValidation;
  const [comment, setComment] = useState('');
  const [overdraft, setOverdraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const parsed = rows.map((x) => ({ quantite: Number(x.quantite), prixUnitaire: Number(x.prix), motif: x.motif.trim() || null }));
  const total = parsed.reduce((s, l) => s + (Number.isFinite(l.quantite * l.prixUnitaire) ? l.quantite * l.prixUnitaire : 0), 0);
  const available = env?.balance ?? 0;
  const prefBalance = pref.data?.total;
  const invalid = parsed.some((l, i) => !Number.isInteger(l.quantite) || l.quantite < 0 || l.quantite > r.lines[i]!.quantite || !Number.isInteger(l.prixUnitaire) || l.prixUnitaire < 0);
  const submit = async (lines: typeof parsed) => {
    setBusy(true); setErr(null);
    try {
      const st = unwrap(await supabase.rpc('budget_request_decide', { p_request: r.id, p_lines: lines, p_comment: comment || null, p_envelope: fromSavings && savings ? savings.id : null, p_allow_overdraft: overdraft, p_pay: pay })) as string;
      toast('success', st === 'a_valider' ? 'Décision enregistrée : en attente de seconde validation' : st === 'refusee' ? 'Demande refusée' : st === 'partielle' ? 'Demande accordée en partie' : 'Demande accordée'); await onDone();
    } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };
  return (
    <Modal open size="lg" title={`Décision — ${r.ref}`} onClose={() => !busy && onClose()} footer={<>
      <Button variant="danger" disabled={busy || !comment.trim()} title={!comment.trim() ? 'Indiquez le motif du refus' : undefined}
        onClick={() => void submit(r.lines.map(() => ({ quantite: 0, prixUnitaire: 0, motif: null })))}>Refuser</Button>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={invalid} onClick={() => void submit(parsed)}>{total === r.amount ? 'Accorder' : total === 0 ? 'Refuser' : 'Accorder en partie'} ({formatEuro(total)})</Button></>}>
      <p className="text-sm text-muted">Ajustez la quantité ou le prix accordé par article (0 = refusé), avec un motif si besoin.</p>
      <div className="space-y-2">{r.lines.map((l, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_80px_110px_1fr] sm:items-center">
          <span className="text-sm font-medium">{l.designation}<span className="block text-xs font-normal text-muted">demandé : {l.quantite} × {formatEuro(l.prixUnitaire)}</span></span>
          <input aria-label={`Quantité accordée ${l.designation}`} className="field-input" inputMode="numeric" value={rows[i]!.quantite} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantite: e.target.value } : x)))} />
          <input aria-label={`Prix accordé ${l.designation}`} className="field-input" inputMode="numeric" value={rows[i]!.prix} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, prix: e.target.value } : x)))} />
          <input aria-label={`Motif ${l.designation}`} className="field-input" placeholder="Motif (si réduit)" value={rows[i]!.motif} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, motif: e.target.value } : x)))} />
        </div>))}
      </div>
      <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
        {env ? <p>Prélevé sur l’enveloppe <strong>{env.name}</strong> de {account.name} — disponible : <Amount value={available} /></p>
          : <p className="text-danger">Le service n’a pas d’enveloppe {envKind === 'salaires' ? 'Salaires' : 'Moyens'} active.</p>}
        {savings && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={fromSavings} onChange={(e) => setFromSavings(e.target.checked)} />
          <span>Prélever depuis les économies
            <span className="block text-xs text-muted">Économies de {account.name} : {formatEuro(savings.balance)}. Le montant accordé est pris sur l’enveloppe Économies au lieu de l’enveloppe {envKind === 'salaires' ? 'Salaires' : 'Moyens'}.</span></span>
        </label>}
        {account.kind === 'service' && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={pay} onChange={(e) => setPay(e.target.checked)} />
          <span>Payer le montant accordé depuis le compte de la Préfecture (le service n’a pas de compte bancaire)
            <span className="block text-xs text-muted">{prefBalance != null ? `Compte Préfecture : ${formatEuro(prefBalance)}. ` : ''}Décoché : seule l’enveloppe est prélevée, le compte de la Préfecture n’est pas débité.</span></span>
        </label>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={overdraft} onChange={(e) => setOverdraft(e.target.checked)} /> Autoriser un dépassement (enveloppe ou compte négatif)</label>
      </div>
      {total > available && !overdraft && <Alert tone="warning">{fromSavings ? 'Les économies du service ne couvrent pas ce montant : décochez « Prélever depuis les économies » ou autorisez un dépassement.' : 'Le montant accordé dépasse l’enveloppe : allouez-la depuis Budget → Enveloppes ou autorisez un dépassement.'}</Alert>}
      {dv?.actif && total > dv.seuil && !can({ all: ['budget.decide_alone'] }) && <Alert tone="info">Montant supérieur à {formatEuro(dv.seuil)} : une seconde personne devra valider cette décision avant tout prélèvement.</Alert>}
      {pay && prefBalance != null && total > prefBalance && !overdraft && <Alert tone="warning">Le compte de la Préfecture ne couvre pas ce montant.</Alert>}
      <TextArea label="Observations (obligatoire pour un refus ou un accord partiel sans motif par article)" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      {err && <Alert tone="danger">{err}</Alert>}
    </Modal>
  );
}
