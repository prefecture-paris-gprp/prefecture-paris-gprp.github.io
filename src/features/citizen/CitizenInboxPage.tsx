import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Check, Inbox, Repeat2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { addDays, dayKey, dayLabel, parisInstant, timeLabel } from '@/features/calendar/dates';
import { HISTORY_LABEL, REQUEST_STATUS, requestWhen, type InboxRequest } from './api';

const longDate = (iso: string) => `${dayLabel(dayKey(new Date(iso)))} à ${timeLabel(iso)}`;
type Decision = 'accepter' | 'refuser' | 'proposer';

/** Demandes de rendez-vous des citoyens : l'agent concerné accepte, refuse ou propose un autre créneau. */
export function CitizenInboxPage() {
  const [params] = useSearchParams();
  const focus = params.get('id');
  const [tab, setTab] = useState<'todo' | 'all'>('todo');
  const [decide, setDecide] = useState<{ r: InboxRequest; d: Decision } | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('citizen_appointments_inbox')) as InboxRequest[], []);
  useEffect(() => { if (focus) document.getElementById(`req-${focus}`)?.scrollIntoView({ block: 'center' }); }, [focus, q.data]);
  return (
    <>
      <PageHeader eyebrow="Calendrier" title="Demandes des citoyens" subtitle="Rendez-vous demandés depuis l’espace citoyen. Une demande acceptée entre au calendrier et en Sécurité (visiteur attendu)." />
      <div className="mb-4 flex gap-2">
        {([['todo', 'À traiter'], ['all', 'Toutes']] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={`rounded-full border px-3 py-1 text-sm ${tab === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>
            {l}{k === 'todo' && q.data ? ` (${q.data.filter((r) => r.status === 'en_attente').length})` : ''}</button>))}
      </div>
      <AsyncView state={q}>{(all) => {
        const items = tab === 'todo' ? all.filter((r) => r.status === 'en_attente' || r.status === 'contre_proposition') : all;
        if (!items.length) return <EmptyState icon={<Inbox />} title={tab === 'todo' ? 'Aucune demande à traiter' : 'Aucune demande'}>
          Pour recevoir des demandes, cochez « Ouvert aux demandes des citoyens » dans Mes disponibilités.</EmptyState>;
        return (
          <ul className="space-y-3">{items.map((r) => {
            const s = REQUEST_STATUS[r.status];
            const canAct = r.status === 'en_attente' || r.status === 'contre_proposition';
            return (
              <li key={r.id} id={`req-${r.id}`} className={`rounded-xl border bg-surface p-4 shadow-sm ${r.id === focus ? 'border-primary ring-2 ring-primary/30' : 'border-border'}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={r.status === 'en_attente' ? 'warning' : s.tone}>{r.status === 'en_attente' ? 'À traiter' : r.status === 'contre_proposition' ? 'En attente du citoyen' : s.label}</Badge>
                  <span className="font-mono text-muted">{r.ref}</span>
                  {!r.mine && <Badge>{r.agent_name}</Badge>}
                  <span className="ml-auto text-muted">Reçue le {formatDateTime(r.created_at)}</span>
                </div>
                <p className="mt-2 font-semibold">{r.citizen_name}{r.discord_username && <span className="font-normal text-muted"> · @{r.discord_username}</span>}</p>
                {r.on_behalf && <p className="text-sm"><Badge tone="info">{r.as_kind === 'service' ? 'Service public' : 'Entreprise'}</Badge> <strong>{r.on_behalf}</strong></p>}
                {r.id_number && <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  {r.identity_verified ? <Badge tone="success">Identité vérifiée</Badge> : <Badge tone="danger">Identité non vérifiée</Badge>}
                  Né(e) le {formatDate(r.birth_date)} · carte n° <span className="font-mono">{r.id_number}</span></p>}
                <p className="text-sm"><CalendarClock className="mr-1 inline h-4 w-4 text-muted" />{longDate(requestWhen(r))} · {r.duration_minutes} min
                  {r.status === 'contre_proposition' && <span className="text-muted"> (proposé ; demandé : {longDate(r.requested_start)})</span>}</p>
                <p className="mt-1 text-sm">{r.reason}</p>
                {r.agent_note && <p className="mt-1 text-sm italic text-muted">Votre message : « {r.agent_note} »</p>}
                <details className="mt-2 text-xs text-muted">
                  <summary className="cursor-pointer">Historique</summary>
                  <ul className="mt-1 space-y-0.5">{r.history.map((h, i) => <li key={i}>{formatDateTime(h.at)} — {HISTORY_LABEL[h.action] ?? h.action}{h.by ? ` · ${h.by}` : ''}{h.note ? ` (${h.note})` : ''}</li>)}</ul>
                </details>
                {canAct && <div className="mt-3 flex flex-wrap gap-1.5">
                  {r.status === 'en_attente' && <Button size="sm" onClick={() => setDecide({ r, d: 'accepter' })}><Check /> Accepter</Button>}
                  <Button size="sm" variant="secondary" onClick={() => setDecide({ r, d: 'proposer' })}><Repeat2 /> {r.status === 'contre_proposition' ? 'Proposer un autre créneau' : 'Proposer un créneau'}</Button>
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDecide({ r, d: 'refuser' })}><X /> Refuser</Button>
                </div>}
              </li>);
          })}</ul>);
      }}</AsyncView>
      {decide && <DecideModal r={decide.r} decision={decide.d} onClose={() => setDecide(null)} onDone={async () => { setDecide(null); await q.reload(); }} />}
    </>
  );
}

function DecideModal({ r, decision, onClose, onDone }: { r: InboxRequest; decision: Decision; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(dayKey(new Date(requestWhen(r))));
  const [slot, setSlot] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const today = dayKey(new Date());
  const slots = useQuery(async () => (decision === 'proposer'
    ? unwrap(await supabase.rpc('availability_free_slots', { p_agent: r.agent_id, p_day: day, p_duration: r.duration_minutes })) as { starts_at: string }[] : []), [decision, day]);
  useEffect(() => { setSlot(null); setManual(''); }, [day]);
  const start = decision === 'proposer' ? (manual ? parisInstant(day, manual).toISOString() : slot) : null;
  const title = decision === 'accepter' ? 'Accepter la demande' : decision === 'refuser' ? 'Refuser la demande' : 'Proposer un autre créneau';
  return (
    <Modal open title={title} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button variant={decision === 'refuser' ? 'danger' : 'primary'} loading={busy} disabled={decision === 'proposer' && !start} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('citizen_appointment_decide', { p_id: r.id, p_decision: decision, p_note: note || null, p_start: start }));
          toast('success', decision === 'accepter' ? 'Rendez-vous ajouté au calendrier' : decision === 'refuser' ? 'Demande refusée' : 'Créneau proposé au citoyen');
          await onDone();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>{decision === 'accepter' ? 'Accepter' : decision === 'refuser' ? 'Refuser' : 'Proposer'}</Button></>}>
      <div className="space-y-4 text-sm">
        <p><strong>{r.citizen_name}</strong> — {r.reason}<br /><span className="text-muted">Demandé : {longDate(r.requested_start)} ({r.duration_minutes} min)</span></p>
        {decision === 'accepter' && <Alert tone="info">Le rendez-vous est ajouté à votre calendrier et signalé à la Sécurité comme visiteur attendu.</Alert>}
        {decision === 'proposer' && <div className="space-y-2">
          <div className="max-w-xs"><TextField label="Jour" type="date" min={today} max={addDays(today, 60)} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></div>
          <AsyncView state={slots}>{(list) => list.length === 0 ? <p className="text-muted">Aucun créneau libre dans vos disponibilités ce jour-là.</p> : (
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">{list.map((s) => (
              <button key={s.starts_at} type="button" aria-pressed={slot === s.starts_at && !manual} onClick={() => { setSlot(s.starts_at); setManual(''); }}
                className={`rounded-lg border py-1.5 ${slot === s.starts_at && !manual ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>{timeLabel(s.starts_at)}</button>))}</div>)}</AsyncView>
          <div className="max-w-[10rem]"><TextField label="Ou une autre heure" type="time" value={manual} onChange={(e) => setManual(e.target.value)} /></div>
        </div>}
        <TextArea label={decision === 'refuser' ? 'Message au citoyen (motif, conseil…)' : 'Message au citoyen (facultatif)'} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
