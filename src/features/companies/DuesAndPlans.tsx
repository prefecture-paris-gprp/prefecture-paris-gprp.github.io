/** Sommes dues (pénalités, redevances, frais…) et échéanciers de paiement. */
import { useMemo, useState } from 'react';
import { CalendarRange, Coins, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { Card } from '@/components/ui/Card';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatEuro, formatPeriod } from '@/lib/format';
import type { Declaration } from '@/types/db';
import type { Payment, Penalty } from './api';

export const DUE_KINDS: { value: string; label: string; manual: boolean }[] = [
  { value: 'redevance', label: 'Redevance', manual: true },
  { value: 'rappel', label: 'Rappel d’impôt', manual: true },
  { value: 'frais', label: 'Frais de dossier', manual: true },
  { value: 'amende', label: 'Amende', manual: true },
  { value: 'retard', label: 'Pénalité de retard', manual: true },
  { value: 'majoration', label: 'Majoration de paiement tardif', manual: true },
  { value: 'convocation', label: 'Absence à convocation', manual: true },
  { value: 'redressement', label: 'Redressement', manual: false },
  { value: 'autre', label: 'Autre', manual: true },
];
export const dueKindLabel = (k: string) => DUE_KINDS.find((x) => x.value === k)?.label ?? k;

// ── Échéanciers ─────────────────────────────────────────────────────────────
export type ItemState = 'payee' | 'partielle' | 'en_retard' | 'a_venir' | 'annulee';
export interface PlanItem { rank: number; due_at: string; amount: number; state: ItemState; paye: number }
export interface Plan {
  id: string; assessment_id: string | null; penalty_id: string | null; label: string; total: number; paid_before: number; paye: number; reste: number;
  state: 'en_cours' | 'en_retard' | 'termine' | 'annule' | 'clos'; late: number; next: { rank: number; due_at: string; reste: number } | null;
  reason: string; created_at: string; created_by_name: string | null; cancelled_at: string | null; cancel_reason: string | null; items: PlanItem[];
}
const PLAN_STATE: Record<Plan['state'], { label: string; tone: 'info' | 'danger' | 'success' | 'neutral' }> = {
  en_cours: { label: 'En cours', tone: 'info' }, en_retard: { label: 'Échéance dépassée', tone: 'danger' }, termine: { label: 'Soldé', tone: 'success' },
  annule: { label: 'Annulé', tone: 'neutral' }, clos: { label: 'Clos', tone: 'neutral' },
};
const ITEM_STATE: Record<ItemState, { label: string; tone: 'info' | 'danger' | 'success' | 'neutral' | 'warning' }> = {
  payee: { label: 'Payée', tone: 'success' }, partielle: { label: 'Partiellement payée', tone: 'warning' }, en_retard: { label: 'En retard', tone: 'danger' },
  a_venir: { label: 'À venir', tone: 'info' }, annulee: { label: 'Annulée', tone: 'neutral' },
};
export const loadPlans = async (companyId: string) => unwrap(await supabase.rpc('company_payment_plans', { p_company: companyId })) as Plan[];
export const activePlanFor = (plans: Plan[], t: { assessment?: string; penalty?: string }) =>
  plans.find((p) => !p.cancelled_at && (p.state === 'en_cours' || p.state === 'en_retard') && (t.assessment ? p.assessment_id === t.assessment : p.penalty_id === t.penalty));

/** Total déjà versé sur un bulletin ou une somme due. */
export const paidOn = (payments: Payment[], t: { assessment?: string; penalty?: string }) =>
  payments.filter((p) => (t.assessment ? p.assessment_id === t.assessment : p.penalty_id === t.penalty)).reduce((s, p) => s + p.amount, 0);

const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (iso: string, d: number) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const addMonths = (iso: string, m: number) => {
  const x = new Date(`${iso}T12:00:00Z`); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + m);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(day, last));
  return x.toISOString().slice(0, 10);
};
const frShort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export type Frequency = 'semaine' | 'quinzaine' | 'mois';
/** Répartit `total` en `n` versements égaux (le reste sur le dernier), aux dates de la fréquence choisie. */
export function buildSchedule(total: number, n: number, first: string, freq: Frequency): { date: string; amount: number }[] {
  if (!Number.isInteger(n) || n < 2 || total <= 0) return [];
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => ({
    date: freq === 'mois' ? addMonths(first, i) : addDays(first, i * (freq === 'semaine' ? 7 : 14)),
    amount: i === n - 1 ? total - base * (n - 1) : base,
  }));
}
export function scheduleErrors(rows: { date: string; amount: number }[], total: number, today = todayIso()): string[] {
  const e: string[] = [];
  if (rows.length < 2) e.push('Au moins deux échéances.');
  if (rows.length > 52) e.push('52 échéances au plus.');
  rows.forEach((r, i) => {
    if (!r.date) e.push(`Échéance ${i + 1} : date manquante.`);
    if (!Number.isInteger(r.amount) || r.amount <= 0) e.push(`Échéance ${i + 1} : montant entier positif.`);
    if (i > 0 && r.date && rows[i - 1]!.date && r.date <= rows[i - 1]!.date) e.push(`Échéance ${i + 1} : date après la précédente.`);
  });
  if (rows[0]?.date && rows[0].date < today) e.push('La première échéance doit être aujourd’hui ou plus tard.');
  const sum = rows.reduce((s, r) => s + (Number.isFinite(r.amount) ? r.amount : 0), 0);
  if (sum !== total) e.push(`Total des échéances : ${formatEuro(sum)} au lieu de ${formatEuro(total)} (${sum > total ? '+' : ''}${formatEuro(sum - total)}).`);
  return e;
}

export function PlanModal({ companyId, target, label, due, paid, onClose, onDone }: {
  companyId: string; target: { assessment?: string; penalty?: string }; label: string; due: number; paid: number; onClose: () => void; onDone: () => Promise<void>;
}) {
  const toast = useToast();
  const rest = due - paid;
  const [n, setN] = useState(4);
  const [first, setFirst] = useState(todayIso());
  const [freq, setFreq] = useState<Frequency>('semaine');
  const [rows, setRows] = useState(() => buildSchedule(rest, 4, todayIso(), 'semaine'));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const regen = (nn: number, f: string, fr: Frequency) => { setN(nn); setFirst(f); setFreq(fr); setRows(buildSchedule(rest, nn, f, fr)); };
  const errs = useMemo(() => scheduleErrors(rows, rest), [rows, rest]);
  const sum = rows.reduce((s, r) => s + (Number.isFinite(r.amount) ? r.amount : 0), 0);
  return (
    <Modal open size="lg" title="Accorder un échéancier" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={errs.length > 0 || !reason.trim()} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('payment_plan_create', { p_company: companyId, p_assessment: target.assessment ?? null, p_penalty: target.penalty ?? null,
            p_items: rows, p_reason: reason.trim() }));
          toast('success', 'Échéancier accordé'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Accorder l’échéancier</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-surface-2 p-3 text-sm">
          <p className="font-medium">{label}</p>
          <p className="text-muted">Montant : {formatEuro(due)}{paid > 0 && <> · déjà payé : {formatEuro(paid)}</>} · <strong className="text-ink">reste à étaler : {formatEuro(rest)}</strong></p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Nombre de versements" type="number" min={2} max={52} value={String(n)}
            onChange={(e) => regen(Math.max(2, Math.min(52, Number(e.target.value) || 2)), first, freq)} />
          <TextField label="Premier versement le" type="date" min={todayIso()} value={first} onChange={(e) => regen(n, e.target.value || todayIso(), freq)} />
          <SelectField label="Puis" value={freq} onChange={(e) => regen(n, first, e.target.value as Frequency)}>
            <option value="semaine">chaque semaine</option><option value="quinzaine">toutes les deux semaines</option><option value="mois">chaque mois</option>
          </SelectField>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-muted"><span>Échéances (modifiables)</span><span>Chaque échéance est due avant 23 h 59 (heure de Paris)</span></div>
          <ol className="space-y-1.5">{rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[2rem_1fr_1fr_auto] items-center gap-2">
              <span className="text-right text-sm text-muted">{i + 1}.</span>
              <input type="date" aria-label={`Date de l’échéance ${i + 1}`} className="field-input" value={r.date}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
              <div className="relative"><input type="number" min={1} aria-label={`Montant de l’échéance ${i + 1}`} className="field-input tabular pr-7" value={Number.isNaN(r.amount) ? '' : r.amount}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value === '' ? Number.NaN : Number(e.target.value) } : x)))} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">€</span></div>
              <button type="button" aria-label={`Supprimer l’échéance ${i + 1}`} disabled={rows.length <= 2}
                className="rounded-md p-2 text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            </li>))}
          </ol>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="secondary" disabled={rows.length >= 52} onClick={() => {
              const last = rows[rows.length - 1];
              setRows([...rows, { date: last?.date ? (freq === 'mois' ? addMonths(last.date, 1) : addDays(last.date, freq === 'semaine' ? 7 : 14)) : todayIso(), amount: 0 }]);
            }}><Plus /> Ajouter une échéance</Button>
            <span className={`text-sm font-medium ${sum === rest ? 'text-success' : 'text-danger'}`}>Total : {formatEuro(sum)} / {formatEuro(rest)}</span>
          </div>
        </div>
        {errs.length > 0 && <Alert tone="warning"><ul className="list-disc pl-4">{errs.slice(0, 4).map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
        <TextArea label="Motif" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. difficultés de trésorerie, accord du préfet…" />
        <p className="text-xs text-muted">L’entreprise est prévenue sur Discord. Chaque paiement enregistré couvre les échéances dans l’ordre.</p>
      </div>
    </Modal>
  );
}

export function PlansCard({ plans, canManage, onCancel }: { plans: Plan[]; canManage: boolean; onCancel: (p: Plan) => void }) {
  const [showOld, setShowOld] = useState(false);
  const shown = showOld ? plans : plans.filter((p) => p.state === 'en_cours' || p.state === 'en_retard');
  const old = plans.length - plans.filter((p) => p.state === 'en_cours' || p.state === 'en_retard').length;
  return (
    <Card title="Échéanciers" icon={<CalendarRange />} description="Paiement étalé d’un bulletin ou d’une somme due."
      actions={old > 0 && <Button size="sm" variant="ghost" onClick={() => setShowOld(!showOld)}>{showOld ? 'Masquer les anciens' : `Anciens (${old})`}</Button>}>
      {shown.length === 0 ? <EmptyState title="Aucun échéancier en cours">{canManage ? 'Utilisez « Échéancier » sur un bulletin ou une somme due à payer.' : null}</EmptyState> : (
        <div className="space-y-4">{shown.map((p) => {
          const pct = p.total > 0 ? Math.round((p.paye / p.total) * 100) : 0;
          return (
            <div key={p.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-sm font-semibold">{p.label}</p>
                <Badge tone={PLAN_STATE[p.state].tone}>{PLAN_STATE[p.state].label}</Badge>
                {canManage && !p.cancelled_at && (p.state === 'en_cours' || p.state === 'en_retard') &&
                  <Button size="sm" variant="ghost" onClick={() => onCancel(p)}>Annuler</Button>}
              </div>
              <p className="mt-1 text-xs text-muted">{p.items.length} versements · {formatEuro(p.total)}{p.paid_before > 0 && ` (après ${formatEuro(p.paid_before)} déjà payés)`} · accordé le {formatDateTime(p.created_at)}{p.created_by_name ? ` par ${p.created_by_name}` : ''} · {p.reason}</p>
              {p.cancelled_at && <p className="mt-1 text-xs text-muted">Annulé le {formatDateTime(p.cancelled_at)} : {p.cancel_reason}</p>}
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement">
                <div className={`h-full rounded-full ${p.state === 'en_retard' ? 'bg-danger' : 'bg-success'}`} style={{ width: `${pct}%` }} /></div>
              <p className="mt-1 flex flex-wrap justify-between gap-2 text-xs"><span>Payé : <strong>{formatEuro(p.paye)}</strong> · reste {formatEuro(p.reste)}</span>
                {p.next && <span className={p.state === 'en_retard' ? 'font-medium text-danger' : 'text-muted'}>
                  {p.state === 'en_retard' ? `${formatEuro(p.late)} en retard · ` : ''}Prochain versement : {formatEuro(p.next.reste)} avant le {formatDateTime(p.next.due_at)}</span>}</p>
              <ol className="mt-2 divide-y divide-border rounded-md border border-border text-sm">{p.items.map((it) => (
                <li key={it.rank} className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                  <span className="w-6 text-muted">{it.rank}.</span>
                  <span className="flex-1">{formatDateTime(it.due_at)}</span>
                  <span className="tabular">{formatEuro(it.amount)}{it.state === 'partielle' && <span className="text-xs text-muted"> ({formatEuro(it.paye)} payés)</span>}</span>
                  <Badge tone={ITEM_STATE[it.state].tone}>{ITEM_STATE[it.state].label}</Badge>
                </li>))}</ol>
            </div>);
        })}</div>)}
    </Card>
  );
}

export function CancelPlanDialog({ plan, onClose, onDone }: { plan: Plan; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  return <ConfirmDialog open title="Annuler l’échéancier" tone="danger" reason="required" confirmLabel="Annuler l’échéancier"
    message={<>{plan.label} — reste {formatEuro(plan.reste)}. Le montant restant redevient dû en une fois ; les paiements déjà faits sont conservés.</>}
    onClose={onClose} onConfirm={async (r) => { unwrap(await supabase.rpc('payment_plan_cancel', { p_plan: plan.id, p_reason: r })); toast('success', 'Échéancier annulé'); await onDone(); }} />;
}

// ── Sommes dues ─────────────────────────────────────────────────────────────
export function DuesCard({ penalties, payments, plans, canPay, onAdd, onPay, onPlan, onCancel }: {
  penalties: Penalty[]; payments: Payment[]; plans: Plan[]; canPay: boolean;
  onAdd: () => void; onPay: (p: Penalty) => void; onPlan: (p: Penalty) => void; onCancel: (p: Penalty) => void;
}) {
  const now = Date.now();
  const open = penalties.filter((p) => p.status === 'due');
  const restTotal = open.reduce((s, p) => s + Math.max(0, p.amount - paidOn(payments, { penalty: p.id })), 0);
  return (
    <Card title="Sommes dues" icon={<Coins />} description={open.length > 0 ? `${open.length} à régler · reste ${formatEuro(restTotal)}` : 'Pénalités, redevances, frais et autres montants à régler en dehors des bulletins.'}
      actions={canPay && <Button size="sm" variant="secondary" onClick={onAdd}><Plus /> Ajouter une somme due</Button>}>
      {penalties.length === 0 ? <EmptyState title="Aucune somme due" /> : (
        <ul className="divide-y divide-border text-sm">{penalties.map((p) => {
          const paid = paidOn(payments, { penalty: p.id });
          const plan = activePlanFor(plans, { penalty: p.id });
          const late = p.status === 'due' && !plan && p.due_at && new Date(p.due_at).getTime() < now;
          return (
            <li key={p.id} className={`flex flex-wrap items-start justify-between gap-2 py-2.5 ${p.status === 'annulee' ? 'opacity-60' : ''}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5"><span className="font-medium">{p.label ?? p.reason}</span>
                  <Badge>{dueKindLabel(p.kind)}</Badge>
                  <Badge tone={p.status === 'due' ? (late ? 'danger' : 'warning') : p.status === 'payee' ? 'success' : 'neutral'}>
                    {p.status === 'due' ? (late ? 'En retard' : 'À payer') : p.status === 'payee' ? 'Payée' : 'Annulée'}</Badge>
                  {plan && <Badge tone="info">Échéancier</Badge>}</p>
                {p.label && <p className="text-xs text-muted">{p.reason}</p>}
                <p className="text-xs text-muted">Le {formatDateTime(p.created_at)}{p.due_at && ` · à régler avant le ${formatDateTime(p.due_at)}`}
                  {plan?.next && ` · prochain versement ${formatEuro(plan.next.reste)} avant le ${formatDateTime(plan.next.due_at)}`}</p>
              </div>
              <div className="text-right"><p className="tabular font-semibold">{formatEuro(p.amount)}</p>
                {paid > 0 && p.status === 'due' && <p className="text-xs text-muted">reste {formatEuro(Math.max(0, p.amount - paid))}</p>}</div>
              {canPay && p.status === 'due' && <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                <Button size="sm" onClick={() => onPay(p)}>Paiement</Button>
                {!plan && p.amount - paid > 1 && <Button size="sm" variant="secondary" onClick={() => onPlan(p)}>Échéancier</Button>}
                <Button size="sm" variant="ghost" onClick={() => onCancel(p)}>Annuler</Button></div>}
            </li>);
        })}</ul>)}
    </Card>
  );
}

export function DueModal({ companyId, declarations, onClose, onDone }: { companyId: string; declarations: Declaration[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ kind: 'redevance', label: '', amount: '', due: '', reason: '', declaration: '' });
  const [busy, setBusy] = useState(false);
  const n = Number(v.amount);
  const labelOk = !v.label.trim() || (v.label.trim().length >= 2 && v.label.trim().length <= 80);
  return (
    <Modal open title="Ajouter une somme due" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!Number.isInteger(n) || n <= 0 || !v.reason.trim() || !labelOk} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('company_due_create', { p_company: companyId, p_kind: v.kind, p_label: v.label.trim() || null, p_amount: n,
            p_due: v.due || null, p_declaration: v.declaration || null, p_reason: v.reason.trim() }));
          toast('success', 'Somme due enregistrée'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Nature" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
            {DUE_KINDS.filter((k) => k.manual).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </SelectField>
          <TextField label="Libellé (facultatif)" maxLength={80} placeholder="Ex. Redevance de terrasse" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })}
            error={labelOk ? null : '2 à 80 caractères'} />
          <TextField label="Montant (€)" required inputMode="numeric" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value.replace(/\s/g, '') })} />
          <TextField label="À régler avant le (facultatif)" type="date" min={todayIso()} value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })}
            hint={v.due ? `Échéance : ${frShort(v.due)} à 23 h 59` : 'Vide = sans date limite'} />
        </div>
        <SelectField label="Déclaration liée (facultatif)" value={v.declaration} onChange={(e) => setV({ ...v, declaration: e.target.value })}>
          <option value="">— Aucune —</option>{declarations.map((d) => <option key={d.id} value={d.id}>{d.ref} — {formatPeriod(d.period)}</option>)}
        </SelectField>
        <TextArea label="Motif" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        <Alert tone="info">La majoration de retard sur déclaration reste automatique. L’entreprise est prévenue sur Discord ; vous pourrez ensuite accorder un échéancier.</Alert>
      </div>
    </Modal>
  );
}


// ── À régler (bulletin + autres sommes) ─────────────────────────────────────
export interface SettleLine { type: 'echeance' | 'somme' | 'bulletin'; label: string; amount: number; due_at?: string | null }
export interface ARegler { impot: number; autres: SettleLine[]; autresTotal: number; total: number; avant?: string }
export const aReglerOf = (snapshot: unknown): ARegler | null => {
  const a = (snapshot as { aRegler?: ARegler } | null | undefined)?.aRegler;
  return a && Array.isArray(a.autres) ? a : null;
};
export const loadToSettle = async (companyId: string) =>
  unwrap(await supabase.rpc('company_amounts_to_settle', { p_company: companyId })) as SettleLine[];
const SETTLE_TYPE: Record<SettleLine['type'], string> = { echeance: 'Échéancier', somme: 'Somme due', bulletin: 'Bulletin impayé' };

/** Ce qui arrive à échéance dans les 7 jours et n'est pas déjà dans une collecte en cours :
 *  sera ajouté au prochain bulletin (et à la collecte du convoyeur). */
export function ToSettleCard({ lines }: { lines: SettleLine[] }) {
  if (!lines.length) return null;
  const total = lines.reduce((t, l) => t + l.amount, 0);
  return (
    <Card title="À régler avec le prochain bulletin" actions={<span className="font-semibold tabular-nums">{formatEuro(total)}</span>}>
      <p className="mb-2 text-xs text-muted">Sommes arrivant à échéance dans les 7 jours : elles s’ajoutent à l’impôt de la semaine sur le prochain bulletin et à la collecte du convoyeur.</p>
      <ul className="divide-y divide-border text-sm">{lines.map((l, i) => (
        <li key={i} className="flex items-start justify-between gap-3 py-2">
          <span><Badge tone={l.type === 'bulletin' ? 'danger' : l.type === 'echeance' ? 'info' : 'warning'}>{SETTLE_TYPE[l.type]}</Badge> {l.label}
            {l.due_at && <span className="block text-xs text-muted">avant le {formatDateTime(l.due_at)}</span>}</span>
          <strong className="tabular-nums">{formatEuro(l.amount)}</strong></li>))}</ul>
    </Card>
  );
}
