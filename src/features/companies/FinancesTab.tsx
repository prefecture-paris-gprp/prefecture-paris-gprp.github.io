import { useMemo, useState } from 'react';
import { Landmark, Plus, Receipt } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { Card, StatCard } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime, formatEuro, formatPeriod } from '@/lib/format';
import { CHARGE_CATEGORIES, type Charge, type CompanyData } from './api';

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/[\s\u202f]/g, '')));
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

/** Charges de l'entreprise (déduites du chiffre d'affaires avec les salaires :
 *  le bénéfice net est imposé) et solde du compte. */
export function FinancesTab({ data, canEdit, reload }: { data: CompanyData; canEdit: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [add, setAdd] = useState(false);
  const [cancel, setCancel] = useState<Charge | null>(null);
  const [balance, setBalance] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const periods = useMemo(() => [...new Set(data.charges.map((c) => c.period))].sort().reverse(), [data.charges]);
  const [period, setPeriod] = useState('');
  const active = data.charges.filter((c) => !c.cancelled_at);
  const shown = data.charges.filter((c) => (showCancelled || !c.cancelled_at) && (!period || c.period === period));
  const lastBalance = data.balances[0];
  const lastPeriod = periods[0];
  const totalLast = lastPeriod ? active.filter((c) => c.period === lastPeriod).reduce((s, c) => s + c.amount, 0) : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Solde du compte" icon={<Landmark />} value={lastBalance ? formatEuro(lastBalance.balance) : '—'}
          hint={lastBalance ? `au ${formatDateTime(lastBalance.created_at)}` : 'Non renseigné'} />
        <StatCard label={lastPeriod ? `Charges ${formatPeriod(lastPeriod, data.company?.week_start)}` : 'Charges'} icon={<Receipt />} value={formatEuro(totalLast)} hint="Semaine la plus récente" />
        <StatCard label="Charges enregistrées" value={String(active.length)} hint={`${data.charges.length - active.length} annulée(s)`} />
      </div>
      <Card title="Comment l’impôt est calculé">
        <p className="text-sm">
          <strong>Bénéfice net</strong> = chiffre d’affaires − <strong>charges</strong> − <strong>salaires</strong>. C’est le bénéfice net qui est imposé, pas le chiffre d’affaires.
          Les charges saisies ici pré-remplissent la déclaration de la semaine correspondante. Le solde du compte est informatif : il n’est pas imposé.
        </p>
      </Card>

      <Card title="Charges de l’entreprise" actions={canEdit && <Button size="sm" data-tour="add-charge" onClick={() => setAdd(true)}><Plus /> Ajouter une charge</Button>}>
        <DataTable rows={shown} rowKey={(c) => c.id} empty="Aucune charge enregistrée"
          toolbar={<div className="flex flex-wrap items-center gap-2">
            <select aria-label="Semaine" className="field-input w-auto" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="">Toutes les semaines</option>{periods.map((p) => <option key={p} value={p}>{formatPeriod(p, data.company?.week_start)}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Annulées</label>
            {period && <span className="text-sm font-medium">Total : {formatEuro(active.filter((c) => c.period === period).reduce((s, c) => s + c.amount, 0))}</span>}
          </div>}
          columns={[
            { key: 'd', header: 'Date', value: (c) => c.spent_on, render: (c) => <>{formatDate(c.spent_on)}<span className="block text-xs text-muted">{formatPeriod(c.period, data.company?.week_start)}</span></> },
            { key: 'c', header: 'Catégorie', value: (c) => CHARGE_CATEGORIES[c.category], render: (c) => <Badge>{CHARGE_CATEGORIES[c.category] ?? c.category}</Badge> },
            { key: 'l', header: 'Libellé', value: (c) => c.label, render: (c) => <span className={c.cancelled_at ? 'line-through text-muted' : ''}>{c.label}{c.cancelled_at && <span className="block text-xs no-underline">Annulée : {c.cancel_reason}</span>}</span> },
            { key: 'a', header: 'Montant', value: (c) => c.amount, render: (c) => formatEuro(c.amount), className: 'text-right' },
            { key: 'b', header: 'Saisie par', value: (c) => c.created_by_name, render: (c) => <span className="text-xs">{c.created_by_name}</span> },
            { key: 'x', header: '', render: (c) => canEdit && !c.cancelled_at && <Button size="sm" variant="ghost" onClick={() => setCancel(c)}>Annuler</Button> },
          ]} />
      </Card>

      <Card tour="balance" title="Solde du compte" actions={canEdit && <Button size="sm" variant="secondary" onClick={() => setBalance(true)}>Mettre à jour le solde</Button>}>
        {data.balances.length === 0 ? <p className="text-sm text-muted">Aucun solde renseigné.</p> : (
          <ul className="divide-y divide-border text-sm">{data.balances.map((b) => (
            <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span className={b.balance < 0 ? 'font-semibold text-danger' : 'font-semibold'}>{formatEuro(b.balance)}</span>
              <span className="text-muted">{b.note ?? ''} · {formatDateTime(b.created_at)}</span>
            </li>))}
          </ul>)}
      </Card>

      {add && <AddCharge companyId={data.company!.id} onClose={() => setAdd(false)} onDone={async () => { setAdd(false); await reload(); }} />}
      {cancel && <ConfirmDialog open title="Annuler la charge" tone="danger" reason="required" confirmLabel="Annuler la charge"
        message={<>{cancel.label} — {formatEuro(cancel.amount)}. La charge reste visible dans l’historique.</>} onClose={() => setCancel(null)}
        onConfirm={async (reason) => { unwrap(await supabase.rpc('company_charge_cancel', { p_charge: cancel.id, p_reason: reason })); toast('success', 'Charge annulée'); await reload(); }} />}
      {balance && <BalanceForm companyId={data.company!.id} onClose={() => setBalance(false)} onDone={async () => { setBalance(false); await reload(); }} />}
    </div>
  );
}

function AddCharge({ companyId, onClose, onDone }: { companyId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ date: today(), category: 'achats', label: '', amount: '' });
  const [busy, setBusy] = useState(false);
  const amount = toInt(v.amount);
  const valid = v.date && v.date <= today() && v.label.trim().length >= 2 && Number.isInteger(amount) && amount > 0;
  return (
    <Modal open title="Ajouter une charge" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!valid} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('company_charge_add', { p_company: companyId, p_spent_on: v.date, p_category: v.category, p_label: v.label.trim(), p_amount: amount }));
          toast('success', 'Charge enregistrée'); await onDone();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Date" type="date" required max={today()} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
        <SelectField label="Catégorie" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>
          {Object.entries(CHARGE_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
      </div>
      <TextField label="Libellé" required value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="Ex. : achat de pièces détachées" maxLength={200} />
      <TextField label="Montant (€)" required inputMode="numeric" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })}
        error={v.amount && !(Number.isInteger(amount) && amount > 0) ? 'Montant entier positif' : null} />
    </Modal>
  );
}

function BalanceForm({ companyId, onClose, onDone }: { companyId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ balance: '', note: '' });
  const [busy, setBusy] = useState(false);
  const amount = toInt(v.balance);
  return (
    <Modal open title="Solde du compte de l’entreprise" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!Number.isInteger(amount)} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('company_balance_record', { p_company: companyId, p_balance: amount, p_note: v.note || null })); toast('success', 'Solde enregistré'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <TextField label="Solde actuel (€)" required inputMode="numeric" value={v.balance} onChange={(e) => setV({ ...v, balance: e.target.value })} hint="Négatif en cas de découvert (ex. -1500)." />
      <TextField label="Note (facultatif)" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} maxLength={300} />
    </Modal>
  );
}
