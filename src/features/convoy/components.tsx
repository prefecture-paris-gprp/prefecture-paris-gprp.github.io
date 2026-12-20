import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatEuro } from '@/lib/format';
import { dayKey, dayLabel, timeLabel } from '@/features/calendar/dates';
import { DIRECTION, ORDER_STATUS, parisIso, type ConvoyOrder, type ScheduleOptions } from './api';

export function OrderStatusBadge({ o }: { o: ConvoyOrder }) {
  const s = ORDER_STATUS[o.status];
  return <span className="flex flex-wrap gap-1"><Badge tone={s.t}>{s.l}</Badge>
    {o.status === 'effectue' && (o.deposit_ref
      ? <Badge tone={o.deposit_status === 'prevu' ? 'warning' : 'success'}>{o.deposit_status === 'prevu' ? `Dépôt ${o.deposit_ref} prévu` : `Déposé (${o.deposit_ref})`}</Badge>
      : <Badge tone="warning">À déposer</Badge>)}</span>;
}

export function DirectionBadge({ d }: { d: ConvoyOrder['direction'] }) {
  return <Badge tone={d === 'recuperer' ? 'info' : 'success'}>{DIRECTION[d]}</Badge>;
}

/** Détail d'un ordre et son historique. */
export function OrderDetail({ o, onClose, footer }: { o: ConvoyOrder; onClose: () => void; footer?: React.ReactNode }) {
  return (
    <Modal open title={`Collecte ${o.ref}`} onClose={onClose} footer={<>{footer}<Button variant="secondary" onClick={onClose}>Fermer</Button></>}>
      <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Entreprise</dt><dd>{o.company_name} <span className="font-mono text-xs text-muted">{o.company_code}</span></dd>
        <dt className="text-muted">Convoyeur</dt><dd>{o.convoy_name}</dd>
        <dt className="text-muted">Motif</dt><dd>{o.label}</dd>
        <dt className="text-muted">Montant</dt><dd className="flex items-center gap-2"><strong>{formatEuro(o.amount)}</strong> <DirectionBadge d={o.direction} /></dd>
        {(o.allocations?.length ?? 0) > 1 && <><dt className="text-muted">Détail</dt><dd><ul className="text-xs">
          {o.allocations!.map((l, i) => <li key={i} className="flex justify-between gap-3"><span>{l.label}</span><span className="tabular-nums">{formatEuro(l.amount)}</span></li>)}
        </ul></dd></>}
        <dt className="text-muted">Statut</dt><dd><OrderStatusBadge o={o} /></dd>
        {o.appointment_at && <><dt className="text-muted">Rendez-vous</dt><dd>{formatDateTime(o.appointment_at)}{o.place && ` — ${o.place}`}{o.appointment_note && <span className="block text-xs text-muted">{o.appointment_note}</span>}</dd></>}
        {o.passage_at && <><dt className="text-muted">Passage</dt><dd>{formatDateTime(o.passage_at)} — {formatEuro(o.passage_amount)}{o.passage_by_name && ` · ${o.passage_by_name}`}</dd></>}
        {o.observations && <><dt className="text-muted">Observations</dt><dd className="whitespace-pre-wrap">{o.observations}</dd></>}
        {o.cancel_reason && <><dt className="text-muted">Annulation</dt><dd>{o.cancel_reason}</dd></>}
      </dl>
      <h3 className="mt-4 text-sm font-semibold">Historique</h3>
      <ul className="mt-1 border-l-2 border-border pl-3 text-xs text-muted">
        {o.events.map((e, i) => <li key={i} className="py-0.5">{formatDateTime(e.at)} — <span className="text-ink">{e.action}</span>{e.note && ` : ${e.note}`}{e.by && ` · ${e.by}`}</li>)}
      </ul>
    </Modal>
  );
}

const STEP = 5 * 60_000;

/** Le convoyeur fixe (ou déplace) l'heure du passage dans une disponibilité de l'entreprise. */
export function ScheduleModal({ o, onClose, onDone }: { o: ConvoyOrder; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('convoy_schedule_options', { p_order: o.id })) as ScheduleOptions, [o.id]);
  const [win, setWin] = useState('');
  const [at, setAt] = useState('');
  const [note, setNote] = useState(o.appointment_note ?? '');
  const [busy, setBusy] = useState(false);
  const windows = q.data?.windows ?? [];
  const cur = windows.find((w) => w.id === win) ?? windows[0];
  const times = useMemo(() => {
    if (!cur) return [];
    const taken = new Map((q.data?.busy ?? []).map((b) => [new Date(b.at).getTime(), b.company_name]));
    const end = new Date(cur.ends_at).getTime();
    const out: { iso: string; label: string; taken?: string }[] = [];
    let t = Math.max(Math.ceil(new Date(cur.starts_at).getTime() / STEP) * STEP, Math.ceil((Date.now() + 60_000) / STEP) * STEP);
    const multiDay = dayKey(new Date(cur.starts_at)) !== dayKey(new Date(end - 1));
    for (; t < end && out.length < 300; t += STEP) {
      const iso = new Date(t).toISOString();
      out.push({ iso, label: (multiDay ? dayLabel(dayKey(new Date(t)), { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' : '') + timeLabel(iso), taken: taken.get(t) });
    }
    return out;
  }, [cur, q.data]);
  const pick = at && times.some((t) => t.iso === at && !t.taken) ? at : '';
  return (
    <Modal open title={o.status === 'planifie' ? 'Déplacer le rendez-vous' : 'Fixer le rendez-vous'} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!cur || !pick} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('convoy_schedule', { p_order: o.id, p_availability: cur!.id, p_at: pick, p_note: note.trim() || null }));
          toast('success', 'Rendez-vous fixé : l’entreprise est prévenue'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); void q.reload(); }
      }}>Confirmer le rendez-vous</Button></>}>
      <p className="text-sm"><strong>{o.company_name}</strong> · {o.label} — <strong>{formatEuro(o.amount)}</strong> {DIRECTION[o.direction].toLowerCase()}.</p>
      {q.loading ? <p className="text-sm text-muted">Chargement des disponibilités…</p> : windows.length === 0 ? (
        <Alert tone="warning" title="Aucune disponibilité">L’entreprise n’a pas encore indiqué ses disponibilités (ou elles sont passées). Vous serez notifié dès qu’elle en publie.</Alert>
      ) : (<>
        <fieldset>
          <legend className="field-label">Disponibilités de l’entreprise</legend>
          <div className="space-y-2">
            {windows.map((w) => (
              <label key={w.id} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${cur?.id === w.id ? 'border-primary bg-primary-soft' : 'border-border'}`}>
                <input type="radio" name="win" className="mt-1" checked={cur?.id === w.id} onChange={() => { setWin(w.id); setAt(''); }} />
                <span><span className="font-medium capitalize">{dayLabel(dayKey(new Date(w.starts_at)), { weekday: 'long', day: '2-digit', month: '2-digit' })}</span> · {timeLabel(w.starts_at)} – {timeLabel(w.ends_at)}
                  <span className="block text-xs text-muted">{w.place}{w.note && ` · ${w.note}`}</span></span>
              </label>))}
          </div>
        </fieldset>
        <SelectField label="Heure du passage" required value={pick} onChange={(e) => setAt(e.target.value)}>
          <option value="">Choisir…</option>
          {times.map((t) => <option key={t.iso} value={t.iso} disabled={!!t.taken}>{t.label}{t.taken ? ` — déjà pris (${t.taken})` : ''}</option>)}
        </SelectField>
      </>)}
      <TextArea label="Précisions pour l’entreprise (facultatif)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Fourgon, équipage, consignes…" />
    </Modal>
  );
}

/** Validation (ou non) du passage par le convoyeur. */
export function PassageModal({ o, onClose, onDone }: { o: ConvoyOrder; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [done, setDone] = useState(true);
  const [amount, setAmount] = useState(String(o.amount));
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const differs = done && Number.isInteger(n) && n !== o.amount;
  const valid = done ? Number.isInteger(n) && n > 0 && (!differs || obs.trim().length > 0) : obs.trim().length > 0;
  return (
    <Modal open title={`Passage chez ${o.company_name}`} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!valid} variant={done ? 'primary' : 'danger'} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('convoy_passage', { p_order: o.id, p_done: done, p_amount: done ? n : null, p_observations: obs.trim() || null }));
          toast('success', done ? 'Passage validé' : 'Passage non effectué : fixez un nouveau rendez-vous'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>{done ? 'Valider le passage' : 'Enregistrer'}</Button></>}>
      <p className="text-sm">{o.ref} · {o.label} — <strong>{formatEuro(o.amount)}</strong> {DIRECTION[o.direction].toLowerCase()}
        {o.appointment_at && <span className="block text-xs text-muted">Rendez-vous du {formatDateTime(o.appointment_at)}{o.place && ` — ${o.place}`}</span>}</p>
      <div className="grid grid-cols-2 gap-2">
        {([[true, 'Passage effectué'], [false, 'Passage non effectué']] as const).map(([v, l]) => (
          <label key={l} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${done === v ? 'border-primary bg-primary-soft font-medium' : 'border-border'}`}>
            <input type="radio" name="done" checked={done === v} onChange={() => setDone(v)} /> {l}
          </label>))}
      </div>
      {done && <TextField label={o.direction === 'recuperer' ? 'Montant récupéré (€)' : 'Montant remis (€)'} required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)}
        error={differs ? `Différent du montant attendu (${formatEuro(o.amount)}) : expliquez-le dans les observations` : null} />}
      <TextArea label={done ? 'Observations (facultatif)' : 'Motif (obligatoire)'} required={!done || differs} rows={3} value={obs} onChange={(e) => setObs(e.target.value)} maxLength={1000}
        placeholder={done ? 'Billets abîmés, reçu remis, remarque…' : 'Entreprise fermée, personne sur place, refus de paiement…'} />
    </Modal>
  );
}

/** Saisie « jour + heure » de Paris. */
export function DayTimeFields({ day, time, onDay, onTime, labelDay = 'Date', labelTime = 'Heure' }: { day: string; time: string; onDay: (v: string) => void; onTime: (v: string) => void; labelDay?: string; labelTime?: string }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <TextField label={labelDay} type="date" required value={day} onChange={(e) => onDay(e.target.value)} />
      <TextField label={labelTime} type="time" required value={time} onChange={(e) => onTime(e.target.value)} step={300} />
    </div>
  );
}

export const futureIso = (day: string, time: string) => (day && /^\d{2}:\d{2}$/.test(time) ? parisIso(day, time) : null);
