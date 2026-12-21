import { frDate } from '@shared/dates.ts';
import { useEffect, useState } from 'react';
import { addWeeks, periodOf as isoPeriodOf } from '@/lib/period';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime, formatDeclPeriod, formatEuro, formatPeriod, idempotencyKey, formatSiren, WEEK_STARTS } from '@/lib/format';
import type { Assessment, Company, CompanyEmployee, Declaration } from '@/types/db';
import { ASSESS_STATUS, DECL_STATUS, loadCompany, type CompanyData, type Payment, type Penalty, type Sanction } from './api';
import { DeclarationForm } from '@/features/fiscal/DeclarationForm';
import { DeclarationSummary } from '@/features/fiscal/DeclarationDetail';
import type { ReleveApply } from '@/features/fiscal/releve';
import { FinancesTab } from './FinancesTab';
import { TaxOverview } from './TaxOverview';
import { ExemptionsCard } from './Exemptions';
import { CompanyControlsTab } from '@/features/mgmt/FinanceExtraPages';
import { CompanyCollectTab } from '@/features/convoy/CompanyCollectTab';
import { AvisModal, LatestAvis } from './AvisView';
import { CancelPlanDialog, DueModal, DuesCard, PlanModal, PlansCard, ToSettleCard, aReglerOf, activePlanFor, loadPlans, loadToSettle, paidOn, type Plan } from './DuesAndPlans';
import { listOrders } from '@/features/convoy/api';

const TABS = ['synthese', 'imposition', 'declarations', 'finances', 'bulletins', 'salaries', 'dirigeants', 'sanctions', 'controles', 'collecte', 'acces'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  synthese: 'Synthèse', imposition: 'Imposition', declarations: 'Déclarations', finances: 'Charges et compte', bulletins: 'Bulletins et paiements', salaries: 'Salariés',
  dirigeants: 'Dirigeants', sanctions: 'Sanctions et litiges', controles: 'Contrôles', collecte: 'Collecte de fonds', acces: 'Accès et déclarants',
};

/** Espace entreprise unique, partagé par le dirigeant actuel et les agents
 *  habilités. Toutes les données sont filtrées par la RLS selon company_id. */
export function CompanyPage() {
  const { id = '' } = useParams();
  const { can, companies } = useAuth();
  const isLeader = companies.some((c) => c.company_id === id);
  const [params] = useSearchParams();
  const asked = params.get('onglet') as Tab | null;
  const [tab, setTab] = useState<Tab>(asked && TABS.includes(asked) ? asked : isLeader ? 'imposition' : 'synthese');
  useEffect(() => { if (asked && TABS.includes(asked)) setTab(asked); }, [asked]);
  const q = useQuery(() => loadCompany(id), [id]);
  const staff = can({ any: ['companies.manage'] });
  const myRole = companies.find((c) => c.company_id === id)?.role;
  const leaderNow = myRole === 'dirigeant';
  const convoyStaff = can({ any: ['convoy.manage', 'finance.read'] });
  // L'onglet « Collecte de fonds » n'apparaît que s'il y a des collectes (ou pour la Préfecture).
  const collects = useQuery(async () => { try { return (await listOrders(null, id)).length; } catch { return 0; } }, [id]);
  const visibleTabs = TABS.filter((t) => (t !== 'acces' || staff || leaderNow) && (t !== 'collecte' || convoyStaff || (collects.data ?? 0) > 0 || tab === 'collecte'));
  const canBooks = isLeader || can({ any: ['companies.manage', 'finance.declarations'] });
  const toast = useToast();
  const [toggling, setToggling] = useState(false);

  return (
    <AsyncView state={q}>{(data) => !data.company ? (
      <Alert tone="danger" title="Entreprise inaccessible">Cette entreprise n’existe pas ou vous n’y avez pas accès.</Alert>
    ) : (
      <>
        <PageHeader title={data.company.name} subtitle={<>
          <span className="font-mono">{data.company.code}</span> · {data.company.activity ?? 'Activité non renseignée'}
          {data.company.siren && <span className="block font-mono text-xs">SIREN {formatSiren(data.company.siren)} · SIRET {formatSiren(data.company.siret)}</span>}
          {!data.company.active && <> · <Badge>Inactive</Badge></>}
          {data.company.convoyeur && <> · <Badge tone="info">Convoyeur de fonds</Badge>{(isLeader || convoyStaff) && <> <Link className="text-primary hover:underline" to={`/convoyage/${data.company.id}`}>Espace convoyage</Link></>}</>}
        </>} actions={staff && (
          <Button size="sm" variant={data.company.active ? 'secondary' : 'primary'} onClick={() => setToggling(true)}>
            {data.company.active ? 'Désactiver l’entreprise' : 'Réactiver l’entreprise'}
          </Button>)} />
        {toggling && <ConfirmDialog open reason="required" tone={data.company.active ? 'danger' : 'primary'}
          title={data.company.active ? 'Désactiver l’entreprise' : 'Réactiver l’entreprise'}
          confirmLabel={data.company.active ? 'Désactiver' : 'Réactiver'}
          message={data.company.active
            ? <>« {data.company.name} » passera en inactive : elle sera masquée de la liste des entreprises (visible avec « Afficher les inactives ») et ne pourra plus être choisie pour un nouveau dirigeant. Ses déclarations, bulletins et son historique sont conservés.</>
            : <>« {data.company.name} » redeviendra active et réapparaîtra dans la liste des entreprises.</>}
          onClose={() => setToggling(false)}
          onConfirm={async (reason) => {
            const c = data.company!;
            unwrap(await supabase.rpc('company_update', { p_company: c.id, p_name: c.name, p_activity: c.activity, p_aliases: c.aliases,
              p_exemption_mode: c.exemption_mode, p_activity_start: c.activity_start_period, p_active: !c.active, p_reason: reason }));
            toast('success', c.active ? 'Entreprise désactivée' : 'Entreprise réactivée');
            await q.reload();
          }} />}
        <div role="tablist" aria-label="Rubriques" className="mb-4 flex flex-wrap gap-1 border-b border-border">
          {visibleTabs.map((t) => (
            <button key={t} role="tab" data-tour={`tab-${t}`} aria-selected={tab === t} onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
              {TAB_LABEL[t]}
            </button>))}
        </div>
        {tab === 'synthese' && <Overview data={data} />}
        {tab === 'imposition' && <div className="space-y-6"><TaxOverview companyId={data.company.id} employees={data.employees} weekStart={data.company.week_start} /><WeekStartCard company={data.company} canEdit={staff} onDone={q.reload} /><ExemptionsCard companyId={data.company.id} /></div>}
        {tab === 'declarations' && <DeclarationsTab data={data} reload={q.reload} />}
        {tab === 'bulletins' && <AssessmentsTab data={data} reload={q.reload} />}
        {tab === 'salaries' && <EmployeesTab data={data} reload={q.reload} />}
        {tab === 'dirigeants' && <LeadersTab data={data} reload={q.reload} />}
        {tab === 'sanctions' && <SanctionsTab data={data} reload={q.reload} />}
        {tab === 'controles' && <CompanyControlsTab companyId={data.company.id} />}
        {tab === 'collecte' && <CompanyCollectTab companyId={data.company.id} canBook={isLeader || can({ any: ['convoy.manage'] })} />}
        {tab === 'finances' && <FinancesTab data={data} canEdit={canBooks} reload={q.reload} />}
        {tab === 'acces' && (staff || leaderNow) && <AccessTab data={data} reload={q.reload} staff={staff} />}
      </>
    )}</AsyncView>
  );
}

type TabProps = { data: CompanyData; reload: () => Promise<void> };

function Overview({ data }: { data: CompanyData }) {
  const leader = data.leaders.find((l) => !l.ended_at);
  const due = data.assessments.filter((a) => a.status === 'a_payer').reduce((s, a) => s + Math.max(0, a.amount - paidOn(data.payments, { assessment: a.id })), 0)
    + data.penalties.filter((p) => p.status === 'due').reduce((s, p) => s + Math.max(0, p.amount - paidOn(data.payments, { penalty: p.id })), 0);
  const activeSanctions = data.sanctions.filter((s) => s.status === 'active' || s.status === 'contestee');
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card title="Dirigeant actuel">{leader ? <p>{leader.rp_name}<br /><span className="font-mono text-xs text-muted">{leader.discord_id}</span><br />
        <span className="text-xs text-muted">depuis le {formatDate(leader.started_at)}</span></p> : <p className="text-muted">Aucun dirigeant</p>}</Card>
      <Card tour="due" title="Montant restant dû"><p className="text-2xl font-bold">{formatEuro(due)}</p></Card>
      <Card title="Effectif actuel"><p className="text-2xl font-bold">{data.employees.filter((e) => !e.left_at).length}</p>
        <p className="text-xs text-muted">{data.employees.filter((e) => e.left_at).length} ancien(s) salarié(s)</p></Card>
      {activeSanctions.length > 0 && (
        <div className="md:col-span-3"><Alert tone="danger" title="Sanctions en cours">
          <ul>{activeSanctions.map((s) => <li key={s.id}>{s.ref} — {s.kind} : {s.reason}</li>)}</ul></Alert></div>)}
    </div>
  );
}

function DeclarationsTab({ data, reload }: TabProps) {
  const { profile, can, companies } = useAuth();
  const [form, setForm] = useState<{ rectifies?: Declaration; initial?: ReleveApply } | null>(null);
  const [open, setOpen] = useState<Declaration | null>(null);
  const canDeclare = can({ any: ['finance.declarations'] }) || companies.some((c) => c.company_id === data.company!.id);
  const staffDeclare = can({ any: ['finance.declarations'] });
  // La semaine se déclare à partir du lundi suivant : une fois la semaine ouverte
  // déclarée, le bouton reste bloqué jusqu'au lundi d'après.
  const info = useQuery(async () => unwrap(await supabase.rpc('declaration_period_info')) as { period: string; start: string }, []);
  const activeWaivers = data.waivers.filter((w) => !w.revoked_at);
  const waived = activeWaivers.map((w) => w.period);
  const openDeclared = !!info.data && (waived.includes(info.data.period)
    || data.declarations.some((d) => d.period === info.data!.period && (d.status === 'submitted' || d.status === 'validated')));
  const canWaive = can({ any: ['finance.declarations', 'companies.manage'] });
  const [waive, setWaive] = useState(false);
  const [revokeWaiver, setRevokeWaiver] = useState<string | null>(null);
  const toast = useToast();
  const nextMonday = info.data ? new Date(new Date(`${info.data.start}T12:00:00Z`).getTime() + 14 * 86400000) : null;
  const blocked = openDeclared && !staffDeclare;
  return (
    <Card title="Déclarations hebdomadaires" actions={canDeclare && (
      <div className="flex flex-col items-end gap-1">
        <div className="flex flex-wrap justify-end gap-2">
          {canWaive && <Button variant="secondary" onClick={() => setWaive(true)}>Dispenser une semaine</Button>}
          <Button data-tour="declare-button" disabled={blocked || info.loading} onClick={() => setForm({})}>Nouvelle déclaration</Button>
        </div>
        {openDeclared && nextMonday && <span className="text-xs text-muted">
          {formatPeriod(info.data!.period, data.company!.week_start)} {waived.includes(info.data!.period) ? 'dispensée' : 'déjà déclarée'} · semaine en cours déclarable à partir du lundi {frDate(nextMonday.toISOString().slice(0, 10))}</span>}
      </div>)}>
      <DataTable rows={data.declarations} rowKey={(d) => d.id} onRowClick={setOpen} empty="Aucune déclaration" columns={[
        { key: 'period', header: 'Période', value: (d) => d.period, render: (d) => formatDeclPeriod(d) },
        { key: 'ref', header: 'Référence', value: (d) => d.ref, render: (d) => <span className="font-mono text-xs">{d.ref}{d.version > 1 && ` v${d.version}`}</span> },
        { key: 'status', header: 'Statut', value: (d) => d.status, render: (d) => <span className="flex flex-wrap gap-1"><Badge tone={DECL_STATUS[d.status].tone}>{DECL_STATUS[d.status].label}</Badge>{d.late && <Badge tone="danger">Retard</Badge>}</span> },
        { key: 'ca', header: 'CA', value: (d) => d.ca, render: (d) => formatEuro(d.ca), className: 'text-right' },
        { key: 'total', header: 'Total dû', value: (d) => d.total, render: (d) => formatEuro(d.total), className: 'text-right' },
        { key: 'by', header: 'Déclarant', value: (d) => d.declarant_name, render: (d) => d.declarant_name },
      ]} />
      {open && (
        <Modal open title={`Déclaration ${formatDeclPeriod(open)}`} onClose={() => setOpen(null)} footer={<>
          {canDeclare && (open.status === 'submitted' || open.status === 'validated') &&
            <Button variant="secondary" onClick={() => { setForm({ rectifies: open }); setOpen(null); }}>Déposer une rectificative</Button>}
          <Button onClick={() => setOpen(null)}>Fermer</Button></>}>
          <DeclarationSummary d={open} onChanged={async () => { setOpen(null); await reload(); }}
            onApplyReleve={canDeclare ? (v) => { setForm({ rectifies: open, initial: v }); setOpen(null); } : undefined} />
        </Modal>)}
      {data.waivers.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-semibold">Semaines dispensées</h3>
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">{data.waivers.map((w) => (
            <li key={w.id} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${w.revoked_at ? 'opacity-60' : ''}`}>
              <span className="font-medium">{formatPeriod(w.period, data.company!.week_start)}</span>
              <span className="flex-1 text-muted">{w.reason}{w.created_by_name ? ` · ${w.created_by_name}` : ''}</span>
              {w.revoked_at ? <Badge>Dispense retirée</Badge> : <Badge tone="success">Dispensée</Badge>}
              {canWaive && !w.revoked_at && <Button size="sm" variant="ghost" onClick={() => setRevokeWaiver(w.id)}>Retirer</Button>}
            </li>))}</ul>
        </div>)}
      {waive && <WaiveForm companyId={data.company!.id} ws={data.company!.week_start} blocked={[...waived, ...data.declarations.filter((d) => d.status === 'submitted' || d.status === 'validated').map((d) => d.period)]}
        onClose={() => setWaive(false)} onDone={async () => { setWaive(false); await reload(); }} />}
      {revokeWaiver && <ConfirmDialog open title="Retirer la dispense" reason="required" confirmLabel="Retirer"
        message="La semaine redevient à déclarer (relances et majoration de retard possibles)." onClose={() => setRevokeWaiver(null)}
        onConfirm={async (r) => { unwrap(await supabase.rpc('company_waiver_revoke', { p_waiver: revokeWaiver, p_reason: r })); toast('success', 'Dispense retirée'); await reload(); }} />}
      {form && <DeclarationForm companyId={data.company!.id} weekStart={data.company!.week_start} employees={data.employees} rectifies={form.rectifies} initial={form.initial} waivedPeriods={waived}
        declaredPeriods={data.declarations.filter((d) => d.status === 'submitted' || d.status === 'validated').map((d) => d.period)}
        declarantDefault={profile?.rp_name ?? ''} onClose={() => setForm(null)} onDone={reload} />}
    </Card>
  );
}

function AssessmentsTab({ data, reload }: TabProps) {
  const { can } = useAuth();
  const toast = useToast();
  const companyId = data.company!.id;
  const plansQ = useQuery(() => loadPlans(companyId), [companyId]);
  const plans = plansQ.data ?? [];
  const settleQ = useQuery(() => loadToSettle(companyId), [companyId]);
  const reloadAll = async () => { await Promise.all([reload(), plansQ.reload(), settleQ.reload()]); };
  const [pay, setPay] = useState<{ assessment?: Assessment; penalty?: Penalty } | null>(null);
  const [due, setDue] = useState(false);
  const [plan, setPlan] = useState<{ assessment?: Assessment; penalty?: Penalty } | null>(null);
  const [cancelPlan, setCancelPlan] = useState<Plan | null>(null);
  const [cancel, setCancel] = useState<Penalty | null>(null);
  const [avis, setAvis] = useState<Assessment | null>(null);
  const canPay = can({ all: ['finance.payments'] });
  const periodOf = (a: Assessment) => data.declarations.find((d) => d.id === a.declaration_id)?.period ?? '';
  const periodLabel = (a: Assessment) => { const d = data.declarations.find((x) => x.id === a.declaration_id); return d ? formatDeclPeriod(d) : ''; };
  const planTarget = plan && (plan.assessment
    ? { t: { assessment: plan.assessment.id }, label: `Bulletin ${plan.assessment.ref} — ${periodLabel(plan.assessment)}`, due: plan.assessment.amount }
    : { t: { penalty: plan.penalty!.id }, label: plan.penalty!.label ?? plan.penalty!.reason, due: plan.penalty!.amount });
  return (
    <div className="space-y-6">
      <LatestAvis assessments={data.assessments} />
      <Card title="Bulletins d’imposition">
        <DataTable rows={data.assessments} rowKey={(a) => a.id} empty="Aucun bulletin" columns={[
          { key: 'ref', header: 'Référence', value: (a) => a.ref, render: (a) => <span className="font-mono text-xs">{a.ref}{a.version > 1 && ` v${a.version}`}</span> },
          { key: 'period', header: 'Période', value: periodOf, render: (a) => periodLabel(a) },
          { key: 'amount', header: 'Montant', value: (a) => a.amount, render: (a) => { const pd = paidOn(data.payments, { assessment: a.id }); const ar = aReglerOf(a.snapshot); return <>{formatEuro(a.amount)}
            {a.status === 'a_payer' && pd > 0 && <span className="block text-xs text-muted">reste {formatEuro(Math.max(0, a.amount - pd))}</span>}
            {a.status === 'a_payer' && ar && ar.autresTotal > 0 && <span className="block text-xs font-medium text-ink" title={ar.autres.map((l) => `${l.label} : ${formatEuro(l.amount)}`).join('\n')}>
              total à régler {formatEuro(ar.total)}<span className="block font-normal text-muted">dont {formatEuro(ar.autresTotal)} d’autres sommes</span></span>}</>; }, className: 'text-right' },
          { key: 'issued', header: 'Émis le', value: (a) => a.issued_at, render: (a) => formatDateTime(a.issued_at) },
          { key: 'due', header: 'Échéance', value: (a) => a.due_at, render: (a) => { const pl = a.status === 'a_payer' ? activePlanFor(plans, { assessment: a.id }) : undefined;
            return pl ? <span><Badge tone={pl.state === 'en_retard' ? 'danger' : 'info'}>Échéancier</Badge>{pl.next && <span className="block text-xs text-muted">{formatEuro(pl.next.reste)} avant le {formatDateTime(pl.next.due_at)}</span>}</span>
              : formatDateTime(a.due_at); } },
          { key: 'status', header: 'Statut', value: (a) => a.status, render: (a) => <Badge tone={ASSESS_STATUS[a.status].tone}>{ASSESS_STATUS[a.status].label}</Badge> },
          { key: 'pdf', header: 'Document', render: (a) => <span className="flex flex-wrap gap-1">
            {a.snapshot && <Button size="sm" variant="ghost" onClick={() => setAvis(a)}>Voir l’avis</Button>}<AssessmentPdfLink a={a} /></span> },
          ...(canPay ? [{ key: 'act', header: '', render: (a: Assessment) => a.status === 'a_payer' && <span className="flex flex-wrap justify-end gap-1">
            <Button size="sm" onClick={() => setPay({ assessment: a })}>Paiement</Button>
            {!activePlanFor(plans, { assessment: a.id }) && a.amount - paidOn(data.payments, { assessment: a.id }) > 1 &&
              <Button size="sm" variant="secondary" onClick={() => setPlan({ assessment: a })}>Échéancier</Button>}</span> }] : []),
        ]} />
      </Card>
      <ToSettleCard lines={settleQ.data ?? []} />
      <DuesCard penalties={data.penalties} payments={data.payments} plans={plans} canPay={canPay} onAdd={() => setDue(true)}
        onPay={(p) => setPay({ penalty: p })} onPlan={(p) => setPlan({ penalty: p })} onCancel={setCancel} />
      {(plans.length > 0 || canPay) && <PlansCard plans={plans} canManage={canPay} onCancel={setCancelPlan} />}
      <Card title="Paiements enregistrés">
        {data.payments.length === 0 ? <EmptyState title="Aucun paiement" /> : (
          <ul className="divide-y divide-border text-sm">{data.payments.map((p) => (
            <li key={p.id} className="py-2">{formatDateTime(p.paid_at)} — <strong>{formatEuro(p.amount)}</strong> {p.method && `(${p.method})`}
              {p.recorded_by_name && <span className="text-muted"> · saisi par {p.recorded_by_name}</span>}</li>))}</ul>)}
      </Card>
      {avis && <AvisModal a={avis} onClose={() => setAvis(null)} />}
      {pay && <PaymentModal companyId={companyId} target={pay} payments={data.payments} plans={plans} onClose={() => setPay(null)} onDone={reloadAll} />}
      {due && <DueModal companyId={companyId} declarations={data.declarations} onClose={() => setDue(false)} onDone={reloadAll} />}
      {planTarget && <PlanModal companyId={companyId} target={planTarget.t} label={planTarget.label} due={planTarget.due}
        paid={paidOn(data.payments, planTarget.t)} onClose={() => setPlan(null)} onDone={reloadAll} />}
      {cancelPlan && <CancelPlanDialog plan={cancelPlan} onClose={() => setCancelPlan(null)} onDone={reloadAll} />}
      {cancel && <ConfirmDialog open title="Annuler la somme due" tone="danger" reason="required" confirmLabel="Annuler la somme due"
        message={<>{cancel.label ?? cancel.reason} — {formatEuro(cancel.amount)}</>} onClose={() => setCancel(null)}
        onConfirm={async (reason) => { unwrap(await supabase.rpc('penalty_cancel', { p_penalty: cancel.id, p_reason: reason })); toast('success', 'Somme due annulée'); await reloadAll(); }} />}
    </div>
  );
}

function AssessmentPdfLink({ a }: { a: Assessment }) {
  const toast = useToast();
  if (a.pdf_status === 'pending') return <span className="text-xs text-muted">Génération en cours</span>;
  if (a.pdf_status === 'failed' || !a.pdf_path) return <span className="text-xs text-danger">Génération échouée</span>;
  return <Button size="sm" variant="ghost" onClick={async () => {
    const { data, error } = await supabase.storage.from('company-files').createSignedUrl(a.pdf_path!, 300);
    if (error || !data) toast('danger', errorMessage(error)); else window.open(data.signedUrl, '_blank', 'noopener');
  }}>Consulter le PDF</Button>;
}

function PaymentModal({ companyId, target, payments, plans, onClose, onDone }: { companyId: string; target: { assessment?: Assessment; penalty?: Penalty };
  payments: Payment[]; plans: Plan[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const t = target.assessment ? { assessment: target.assessment.id } : { penalty: target.penalty?.id };
  const total = target.assessment?.amount ?? target.penalty?.amount ?? 0;
  const due = Math.max(0, total - paidOn(payments, t));
  const pl = activePlanFor(plans, t);
  const [amount, setAmount] = useState(String(pl?.next?.reste ?? due));
  const [method, setMethod] = useState('virement');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(idempotencyKey);
  const n = Number(amount);
  return (
    <Modal open title="Enregistrer un paiement" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!Number.isInteger(n) || n <= 0} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('payment_record', { p_company: companyId, p_assessment: target.assessment?.id ?? null, p_penalty: target.penalty?.id ?? null,
            p_amount: n, p_method: method, p_note: note || null, p_idempotency: key }));
          toast('success', 'Paiement enregistré'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <p className="text-sm">Reste à payer : <strong>{formatEuro(due)}</strong>{due !== total && <span className="text-muted"> (sur {formatEuro(total)})</span>}</p>
      {pl?.next && <Alert tone="info">Échéancier en cours : versement n° {pl.next.rank}, {formatEuro(pl.next.reste)} avant le {formatDateTime(pl.next.due_at)}.</Alert>}
      <TextField label="Montant payé (€)" required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <SelectField label="Moyen" value={method} onChange={(e) => setMethod(e.target.value)}>
        <option value="virement">Virement</option><option value="especes">Espèces</option><option value="autre">Autre</option>
      </SelectField>
      <TextArea label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}

function EmployeesTab({ data, reload }: TabProps) {
  const toast = useToast();
  const { can, companies } = useAuth();
  const editable = can({ any: ['companies.manage'] }) || companies.some((c) => c.company_id === data.company!.id);
  const [edit, setEdit] = useState<Partial<CompanyEmployee> | null>(null);
  const [leaving, setLeaving] = useState<CompanyEmployee | null>(null);
  const active = data.employees.filter((e) => !e.left_at);
  const former = data.employees.filter((e) => e.left_at);
  return (
    <div className="space-y-6">
      <Card title={`Effectif actuel (${active.length})`} actions={editable && <Button size="sm" data-tour="add-employee" onClick={() => setEdit({})}>Ajouter un salarié</Button>}>
        <DataTable rows={active} rowKey={(e) => e.id} empty="Aucun salarié actif" columns={[
          { key: 'n', header: 'Nom', value: (e) => e.full_name, render: (e) => e.full_name },
          { key: 'p', header: 'Poste', value: (e) => e.position, render: (e) => e.position ?? '—' },
          { key: 'sal', header: 'Salaire / semaine', value: (e) => e.weekly_salary, className: 'text-right', render: (e) => editable
            ? <SalaryInput employee={e} onSaved={reload} /> : formatEuro(e.weekly_salary) },
          { key: 'h', header: 'Entrée', value: (e) => e.hired_at, render: (e) => formatDate(e.hired_at) },
          ...(editable ? [{ key: 'a', header: '', render: (e: CompanyEmployee) => <span className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEdit(e)}>Modifier</Button>
            <Button size="sm" variant="secondary" onClick={() => setLeaving(e)}>Sortie</Button></span> }] : []),
        ]} />
      </Card>
      <Card title={`Anciens salariés (${former.length})`}>
        <DataTable rows={former} rowKey={(e) => e.id} empty="Aucun ancien salarié" columns={[
          { key: 'n', header: 'Nom', value: (e) => e.full_name, render: (e) => e.full_name },
          { key: 'p', header: 'Poste', value: (e) => e.position, render: (e) => e.position ?? '—' },
          { key: 'h', header: 'Entrée', value: (e) => e.hired_at, render: (e) => formatDate(e.hired_at) },
          { key: 'l', header: 'Sortie', value: (e) => e.left_at, render: (e) => formatDate(e.left_at) },
          { key: 'r', header: 'Motif', value: (e) => e.left_reason, render: (e) => e.left_reason ?? '—' },
        ]} />
      </Card>
      {edit && <EmployeeModal companyId={data.company!.id} value={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {leaving && <ConfirmDialog open title="Sortie du salarié" reason="required" confirmLabel="Enregistrer la sortie"
        message={<>{leaving.full_name} passera dans les anciens salariés. Son historique est conservé.</>} onClose={() => setLeaving(null)}
        onConfirm={async (reason) => { unwrap(await supabase.rpc('company_employee_leave', { p_employee: leaving.id, p_left: null, p_reason: reason })); toast('success', 'Sortie enregistrée'); await reload(); }} />}
    </div>
  );
}

function SalaryInput({ employee, onSaved }: { employee: CompanyEmployee; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState(employee.weekly_salary == null ? '' : String(employee.weekly_salary));
  const save = async () => {
    const n = v === '' ? null : Number(v);
    if (n === employee.weekly_salary) return;
    if (n != null && (!Number.isInteger(n) || n < 0)) { toast('danger', 'Montant entier positif attendu'); return; }
    try { unwrap(await supabase.rpc('company_employee_set_salary', { p_employee: employee.id, p_salary: n })); toast('success', 'Salaire enregistré'); await onSaved(); }
    catch (e) { toast('danger', errorMessage(e)); }
  };
  return <input aria-label={`Salaire de ${employee.full_name}`} inputMode="numeric" className="field-input tabular ml-auto w-32 text-right" value={v} placeholder="—"
    onChange={(e) => setV(e.target.value)} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

function EmployeeModal({ companyId, value, onClose, onDone }: { companyId: string; value: Partial<CompanyEmployee>; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  const discordOk = !v.discord_id || /^[0-9]{5,25}$/.test(v.discord_id);
  return (
    <Modal open title={v.id ? 'Modifier le salarié' : 'Ajouter un salarié'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!(v.full_name ?? '').trim() || !discordOk} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('company_employee_upsert', { p_company: companyId, p_id: v.id ?? null, p_name: v.full_name, p_discord: v.discord_id ?? null,
            p_position: v.position ?? null, p_hired: v.hired_at || null }));
          toast('success', 'Salarié enregistré'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <TextField label="Nom et prénom" required value={v.full_name ?? ''} onChange={(e) => setV({ ...v, full_name: e.target.value })} />
      <TextField label="Identifiant Discord (facultatif)" value={v.discord_id ?? ''} onChange={(e) => setV({ ...v, discord_id: e.target.value.trim() || null })} error={discordOk ? null : 'Identifiant numérique attendu'} />
      <TextField label="Poste" value={v.position ?? ''} onChange={(e) => setV({ ...v, position: e.target.value })} />
      <TextField label="Date d’entrée" type="date" value={v.hired_at ?? ''} onChange={(e) => setV({ ...v, hired_at: e.target.value })} />
    </Modal>
  );
}

function LeadersTab({ data, reload }: TabProps) {
  const { can } = useAuth();
  const toast = useToast();
  const [change, setChange] = useState(false);
  const [v, setV] = useState({ discord: '', name: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const ok = /^[0-9]{5,25}$/.test(v.discord) && v.name.trim().length >= 2 && v.reason.trim().length > 0;
  return (
    <Card title="Historique des dirigeants" actions={can({ all: ['companies.manage'] }) && <Button size="sm" onClick={() => setChange(true)}>Changer de dirigeant</Button>}>
      <DataTable rows={data.leaders} rowKey={(l) => l.id} empty="Aucun dirigeant enregistré" columns={[
        { key: 'n', header: 'Nom RP', value: (l) => l.rp_name, render: (l) => <>{l.rp_name} {!l.ended_at && <Badge tone="success">Actuel</Badge>}</> },
        { key: 'd', header: 'Identifiant Discord', value: (l) => l.discord_id, render: (l) => <span className="font-mono text-xs">{l.discord_id}</span> },
        { key: 's', header: 'Début', value: (l) => l.started_at, render: (l) => formatDateTime(l.started_at) },
        { key: 'e', header: 'Fin', value: (l) => l.ended_at, render: (l) => formatDateTime(l.ended_at) },
        { key: 'r', header: 'Motif', value: (l) => `${l.reason ?? ''} ${l.end_reason ?? ''}`, render: (l) => <>{l.reason}{l.end_reason && <><br /><span className="text-muted">Fin : {l.end_reason}</span></>}</> },
        { key: 'm', header: 'Modifié le', value: (l) => l.changed_at, render: (l) => formatDateTime(l.changed_at) },
      ]} />
      {change && (
        <Modal open title="Changer de dirigeant" onClose={() => setChange(false)} footer={<>
          <Button variant="secondary" onClick={() => setChange(false)}>Annuler</Button>
          <Button loading={busy} disabled={!ok} onClick={async () => {
            setBusy(true);
            try {
              unwrap(await supabase.rpc('company_set_leader', { p_company: data.company!.id, p_discord: v.discord, p_rp_name: v.name.trim(), p_reason: v.reason.trim(), p_start: null }));
              toast('success', 'Dirigeant mis à jour'); setChange(false); await reload();
            } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Confirmer le changement</Button></>}>
          <Alert tone="info">Le mandat et l’accès de l’ancien dirigeant sont clos. Toutes les données de l’entreprise (déclarations, bulletins, salariés, sanctions) sont conservées et accessibles au nouveau dirigeant.</Alert>
          <TextField label="Identifiant Discord du nouveau dirigeant" required inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value.trim() })} />
          <TextField label="Nom RP" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          <TextArea label="Motif" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        </Modal>)}
    </Card>
  );
}

const SANCTION_KIND: Record<string, string> = { amende: 'Amende', fermeture: 'Fermeture administrative', avertissement: 'Avertissement', controle: 'Contrôle', litige: 'Litige', autre: 'Autre' };
const SANCTION_STATUS: Record<string, string> = { active: 'Active', contestee: 'Contestée', levee: 'Levée', modifiee: 'Modifiée', cloturee: 'Clôturée' };

function SanctionsTab({ data, reload }: TabProps) {
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can({ all: ['companies.sanctions'] });
  const [create, setCreate] = useState(false);
  const [transition, setTransition] = useState<{ s: Sanction; action: string; to: string; label: string } | null>(null);
  const [v, setV] = useState({ kind: 'amende', reason: '', authority: '', amount: '', decided: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Sanctions, contrôles et litiges" actions={canEdit && <Button size="sm" onClick={() => setCreate(true)}>Nouvelle sanction</Button>}>
      {data.sanctions.length === 0 ? <EmptyState title="Aucune sanction" /> : (
        <ul className="space-y-3">{data.sanctions.map((s) => (
          <li key={s.id} className="rounded-md border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><span className="font-mono text-xs">{s.ref}</span> — <strong>{SANCTION_KIND[s.kind]}</strong> <Badge tone={s.status === 'active' ? 'danger' : 'neutral'}>{SANCTION_STATUS[s.status]}</Badge></span>
              {canEdit && s.status !== 'levee' && s.status !== 'cloturee' && <span className="flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={() => setTransition({ s, action: 'contestation', to: 'contestee', label: 'Enregistrer une contestation' })}>Contestation</Button>
                <Button size="sm" variant="secondary" onClick={() => setTransition({ s, action: 'decision', to: 'modifiee', label: 'Enregistrer une décision' })}>Décision</Button>
                <Button size="sm" variant="secondary" onClick={() => setTransition({ s, action: 'levee', to: 'levee', label: 'Lever la sanction' })}>Lever</Button></span>}
            </div>
            <p className="mt-1">{s.reason}</p>
            <p className="text-xs text-muted">Décidée le {formatDate(s.decided_on)}{s.authority && ` par ${s.authority}`}{s.amount != null && ` — ${formatEuro(s.amount)}`}</p>
            <ul className="mt-2 border-l-2 border-border pl-3 text-xs text-muted">
              {data.sanctionEvents.filter((e) => e.sanction_id === s.id).map((e) => <li key={e.id}>{formatDateTime(e.at)} — {e.action}{e.to_status && ` → ${SANCTION_STATUS[e.to_status] ?? e.to_status}`}{e.note && ` : ${e.note}`}</li>)}
            </ul>
          </li>))}</ul>)}
      {create && (
        <Modal open title="Nouvelle sanction" onClose={() => setCreate(false)} footer={<>
          <Button variant="secondary" onClick={() => setCreate(false)}>Annuler</Button>
          <Button loading={busy} disabled={!v.reason.trim() || (v.amount !== '' && !Number.isInteger(Number(v.amount)))} onClick={async () => {
            setBusy(true);
            try {
              unwrap(await supabase.rpc('sanction_create', { p_company: data.company!.id, p_kind: v.kind, p_reason: v.reason.trim(), p_decided: v.decided || null,
                p_authority: v.authority || null, p_amount: v.amount === '' ? null : Number(v.amount), p_starts: null, p_ends: null }));
              toast('success', 'Sanction enregistrée'); setCreate(false); await reload();
            } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Enregistrer</Button></>}>
          <SelectField label="Nature" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
            {Object.entries(SANCTION_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
          <TextArea label="Motif" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
          <TextField label="Autorité" value={v.authority} onChange={(e) => setV({ ...v, authority: e.target.value })} />
          <TextField label="Date de décision" type="date" value={v.decided} onChange={(e) => setV({ ...v, decided: e.target.value })} />
          <TextField label="Montant de l’amende (€)" inputMode="numeric" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
        </Modal>)}
      {transition && <ConfirmDialog open title={transition.label} reason="required" message={<>{transition.s.ref} — {transition.s.reason}</>}
        onClose={() => setTransition(null)} onConfirm={async (note) => {
          unwrap(await supabase.rpc('sanction_transition', { p_sanction: transition.s.id, p_action: transition.action, p_to_status: transition.to, p_note: note }));
          toast('success', 'Sanction mise à jour'); await reload();
        }} />}
    </Card>
  );
}

const ROLE_LABEL: Record<string, string> = { dirigeant: 'Dirigeant', acces_exceptionnel: 'Accès exceptionnel', declarant: 'Déclarant' };

function AccessTab({ data, reload, staff }: TabProps & { staff: boolean }) {
  const toast = useToast();
  const [grant, setGrant] = useState(false);
  const [declarant, setDeclarant] = useState(false);
  const [d, setD] = useState({ discord: '', name: '', until: '' });
  const [revoke, setRevoke] = useState<{ id: string; suspend: boolean; declarant?: boolean } | null>(null);
  const [v, setV] = useState({ discord: '', until: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const state = (a: CompanyData['access'][number]) => a.revoked_at ? 'Révoqué' : a.suspended ? 'Suspendu'
    : a.valid_until && new Date(a.valid_until).getTime() <= now ? 'Expiré' : 'Actif';
  return (
    <Card title="Accès à l’espace entreprise" description="Les déclarants peuvent faire les déclarations, saisir les charges et gérer les salariés de l’entreprise."
      actions={<span className="flex flex-wrap gap-2">
        <Button size="sm" data-tour="add-declarant" onClick={() => setDeclarant(true)}>Ajouter un déclarant</Button>
        {staff && <Button size="sm" variant="secondary" onClick={() => setGrant(true)}>Accès exceptionnel</Button>}</span>}>
      <DataTable rows={data.access} rowKey={(a) => a.id} empty="Aucun accès" columns={[
        { key: 'n', header: 'Personne', value: (a) => `${a.rp_name ?? ''} ${a.discord_id}`, render: (a) => <>{a.rp_name ?? data.leaders.find((l) => l.discord_id === a.discord_id)?.rp_name ?? '—'}<span className="block font-mono text-xs text-muted">{a.discord_id}</span></> },
        { key: 'r', header: 'Rôle', value: (a) => a.role, render: (a) => ROLE_LABEL[a.role] ?? a.role },
        { key: 'p', header: 'Validité', value: (a) => a.valid_from, render: (a) => <>{formatDateTime(a.valid_from)} → {a.valid_until ? formatDateTime(a.valid_until) : 'sans limite'}</> },
        { key: 's', header: 'État', value: state, render: (a) => <Badge tone={state(a) === 'Actif' ? 'success' : 'neutral'}>{state(a)}</Badge> },
        { key: 'm', header: 'Motif', value: (a) => a.reason, render: (a) => <>{a.reason}{a.revoke_reason && <><br /><span className="text-muted">{a.revoke_reason}</span></>}</> },
        { key: 'a', header: '', render: (a) => !staff ? (a.role === 'declarant' && state(a) === 'Actif' && <Button size="sm" variant="danger" onClick={() => setRevoke({ id: a.id, suspend: false, declarant: true })}>Retirer</Button>)
          : state(a) === 'Actif' ? <span className="flex gap-1">
          <Button size="sm" variant="secondary" onClick={() => setRevoke({ id: a.id, suspend: true })}>Suspendre</Button>
          <Button size="sm" variant="danger" onClick={() => setRevoke({ id: a.id, suspend: false, declarant: a.role === 'declarant' })}>Retirer</Button></span>
          : state(a) === 'Suspendu' ? <Button size="sm" variant="secondary" onClick={async () => {
            try { unwrap(await supabase.rpc('company_restore_access', { p_access: a.id, p_reason: 'Rétablissement' })); await reload(); } catch (e) { toast('danger', errorMessage(e)); }
          }}>Rétablir</Button> : null },
      ]} />
      {grant && (
        <Modal open title="Accès exceptionnel" onClose={() => setGrant(false)} footer={<>
          <Button variant="secondary" onClick={() => setGrant(false)}>Annuler</Button>
          <Button loading={busy} disabled={!/^[0-9]{5,25}$/.test(v.discord) || !v.reason.trim()} onClick={async () => {
            setBusy(true);
            try {
              unwrap(await supabase.rpc('company_grant_access', { p_company: data.company!.id, p_discord: v.discord, p_valid_until: v.until ? new Date(v.until).toISOString() : null, p_reason: v.reason.trim() }));
              toast('success', 'Accès accordé'); setGrant(false); await reload();
            } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Accorder</Button></>}>
          <TextField label="Identifiant Discord" required inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value.trim() })} />
          <TextField label="Valide jusqu’au" type="datetime-local" value={v.until} onChange={(e) => setV({ ...v, until: e.target.value })} />
          <TextArea label="Motif" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        </Modal>)}
      {revoke && <ConfirmDialog open title={revoke.suspend ? 'Suspendre l’accès' : 'Retirer l’accès'} tone="danger" reason="required"
        message="L’utilisateur perd immédiatement l’accès à l’espace de cette entreprise." onClose={() => setRevoke(null)}
        onConfirm={async (reason) => {
          if (revoke.declarant && !revoke.suspend) unwrap(await supabase.rpc('company_remove_declarant', { p_access: revoke.id, p_reason: reason }));
          else unwrap(await supabase.rpc('company_revoke_access', { p_access: revoke.id, p_reason: reason, p_suspend_only: revoke.suspend }));
          toast('success', 'Accès mis à jour'); await reload();
        }} />}
      {declarant && (
        <Modal open title="Ajouter un déclarant" onClose={() => setDeclarant(false)} footer={<>
          <Button variant="secondary" onClick={() => setDeclarant(false)}>Annuler</Button>
          <Button loading={busy} disabled={!/^[0-9]{5,25}$/.test(d.discord) || d.name.trim().length < 2} onClick={async () => {
            setBusy(true);
            try {
              unwrap(await supabase.rpc('company_add_declarant', { p_company: data.company!.id, p_discord: d.discord, p_name: d.name.trim(),
                p_valid_until: d.until ? new Date(d.until).toISOString() : null }));
              toast('success', 'Déclarant ajouté : il se connecte avec Discord sur le site'); setDeclarant(false); setD({ discord: '', name: '', until: '' }); await reload();
            } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Ajouter</Button></>}>
          <TextField label="Nom et prénom" required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
          <TextField label="Identifiant Discord" required inputMode="numeric" value={d.discord} onChange={(e) => setD({ ...d, discord: e.target.value.trim() })}
            hint="Clic droit (ou appui long) sur son profil Discord → Copier l’identifiant. Le mode développeur doit être activé dans Discord."
            error={d.discord && !/^[0-9]{5,25}$/.test(d.discord) ? 'Identifiant numérique attendu, pas un pseudonyme' : null} />
          <TextField label="Accès jusqu’au (facultatif)" type="datetime-local" value={d.until} onChange={(e) => setD({ ...d, until: e.target.value })} />
        </Modal>)}
    </Card>
  );
}

function WaiveForm({ companyId, ws, blocked, onClose, onDone }: { companyId: string; ws?: number; blocked: string[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const info = useQuery(async () => unwrap(await supabase.rpc('declaration_period_info')) as { period: string }, []);
  const [period, setPeriod] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const options = info.data ? Array.from({ length: 10 }, (_, i) => addWeeks(info.data!.period, 1 - i)) : [];
  useEffect(() => { if (!period && info.data) setPeriod(options.find((p) => !blocked.includes(p)) ?? ''); }, [info.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open title="Dispenser une semaine" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!period || reason.trim().length < 2} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('company_waive_period', { p_company: companyId, p_period: period, p_reason: reason.trim() })); toast('success', 'Semaine dispensée'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Dispenser</Button></>}>
      <Alert tone="info">La semaine dispensée n’a pas à être déclarée : aucune relance, aucune « déclaration manquante », aucune majoration. La déclaration passe à la semaine suivante.</Alert>
      <SelectField label="Semaine" required value={period} onChange={(e) => setPeriod(e.target.value)}>
        {options.map((p, i) => <option key={p} value={p} disabled={blocked.includes(p)}>{formatPeriod(p, ws)}{i === 0 ? ' — semaine en cours' : ''}{blocked.includes(p) ? ' — déjà déclarée ou dispensée' : ''}</option>)}
      </SelectField>
      <TextField label="Motif" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Déclaration faite ailleurs, pas de dirigeant cette semaine…" maxLength={500} />
    </Modal>
  );
}

/** Semaine déclarée de l'entreprise (ex. du vendredi au jeudi) : la déclaration reste à faire le dimanche. */
function WeekStartCard({ company, canEdit, onDone }: { company: Company; canEdit: boolean; onDone: () => Promise<void> }) {
  const toast = useToast();
  const ws = company.week_start ?? 1;
  const [edit, setEdit] = useState<number | null>(null);
  const label = WEEK_STARTS.find((w) => w.v === ws)?.label ?? '';
  return (
    <Card title="Semaine déclarée" actions={canEdit && <Button size="sm" variant="secondary" onClick={() => setEdit(ws)}>Modifier</Button>}>
      <p className="text-sm">Chaque déclaration couvre la semaine <strong>{label}</strong>. La déclaration reste à déposer le dimanche ; la semaine déclarée se termine au plus tard ce dimanche.</p>
      {edit != null && <ConfirmDialog open reason="required" title="Semaine déclarée" confirmLabel="Enregistrer"
        message={<div className="space-y-3">
          <SelectField label="La semaine déclarée va" value={String(edit)} onChange={(e) => setEdit(Number(e.target.value))}>
            {WEEK_STARTS.map((w) => <option key={w.v} value={w.v}>{w.label}</option>)}
          </SelectField>
          <p className="text-xs text-muted">Exemple pour la prochaine déclaration : {formatPeriod(isoPeriodOf(new Date()), edit)}. Les déclarations déjà déposées gardent leurs dates.</p>
        </div>}
        onClose={() => setEdit(null)}
        onConfirm={async (reason) => {
          unwrap(await supabase.rpc('company_set_week_start', { p_company: company.id, p_week_start: edit, p_reason: reason }));
          toast('success', 'Semaine déclarée modifiée'); await onDone();
        }} />}
    </Card>
  );
}
