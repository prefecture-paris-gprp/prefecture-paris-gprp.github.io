import { frDate } from '@shared/dates.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, ShieldAlert } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import type { Appointment, Service } from '@/types/db';
import { addDays, dayKey, dayLabel, minutesOfDay, mondayOf, parisInstant, timeLabel } from './dates';
import { APPT_STATUS, AppointmentDetail, AppointmentForm, type DirectoryAgent } from './AppointmentModals';
import { AbsenceChip, AbsenceDetail, covers, loadAbsences, type CalendarAbsence } from './Absences';

type View = 'jour' | 'semaine' | 'mois' | 'liste';
const HOUR = 48;
const toneBg: Record<string, string> = {
  prevu: 'bg-primary-soft text-primary border-primary/30', confirme: 'bg-success/10 text-success border-success/30',
  annule: 'bg-surface-2 text-muted border-border line-through', termine: 'bg-surface-2 text-muted border-border', absent: 'bg-warning/10 text-warning border-warning/30',
};

function range(view: View, day: string): [string, string] {
  if (view === 'jour') return [day, addDays(day, 1)];
  if (view === 'semaine') { const m = mondayOf(day); return [m, addDays(m, 7)]; }
  if (view === 'mois') { const first = `${day.slice(0, 7)}-01`; const start = mondayOf(first); return [start, addDays(start, 42)]; }
  return [day, addDays(day, 31)];
}

export function CalendarPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const today = dayKey(new Date());
  const [view, setView] = useState<View>(() => (window.innerWidth < 768 ? 'liste' : 'semaine'));
  const [day, setDay] = useState(today);
  const [host, setHost] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [from, to] = range(view, day);

  const refs = useQuery(async () => {
    const [d, s] = await Promise.all([supabase.rpc('agent_directory'), supabase.from('services').select('*').order('sort_order')]);
    return { agents: unwrap(d) as DirectoryAgent[], services: unwrap(s) as Service[] };
  }, []);
  const q = useQuery(async () => unwrap(await supabase.from('appointments').select('*')
    .gte('starts_at', parisInstant(from, '00:00').toISOString()).lt('starts_at', parisInstant(to, '00:00').toISOString())
    .order('starts_at')) as Appointment[], [from, to]);
  const absQ = useQuery(() => loadAbsences(from, to), [from, to]);
  const [absence, setAbsence] = useState<CalendarAbsence | null>(null);
  const [showAbsences, setShowAbsences] = useState(true);

  // Mises à jour en temps réel (RLS appliquée), avec rechargement de secours.
  useEffect(() => {
    const ch = supabase.channel(`appts-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => void q.reload()).subscribe();
    const t = window.setInterval(() => { if (!document.hidden) void q.reload(); }, 60_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(t); };
  }, [q.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const opened = params.get('rdv');
  const list = (q.data ?? []).filter((a) => (showCancelled || a.status !== 'annule') && (!host || a.host_agent_id === host));
  const selected = (q.data ?? []).find((a) => a.id === opened) ?? null;
  const absences = showAbsences ? (absQ.data ?? []).filter((a) => !host || a.agent_id === host) : [];
  const move = (n: number) => setDay(view === 'jour' ? addDays(day, n) : view === 'semaine' ? addDays(day, 7 * n) : view === 'mois'
    ? `${new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10)}` : addDays(day, 31 * n));
  const title = view === 'mois' ? dayLabel(`${day.slice(0, 7)}-15`, { month: 'long', year: 'numeric' })
    : view === 'jour' ? `${dayLabel(day, { weekday: 'long' })} ${frDate(day)}`
    : `${frDate(from)} – ${frDate(addDays(to, -1))}`;
  const agents = refs.data?.agents ?? [];
  const services = refs.data?.services ?? [];
  const agentName = (id: string | null) => agents.find((x) => x.id === id)?.full_name ?? '';

  return (
    <>
      <PageHeader eyebrow="Préfecture" title="Calendrier" subtitle={can({ any: ['calendar.read', 'calendar.write'] })
        ? 'Rendez-vous de la Préfecture. Les visiteurs attendus sont transmis à la Sécurité.' : 'Vos rendez-vous en tant qu’agent destinataire.'}
        actions={can({ all: ['calendar.write'] }) && <Button onClick={() => setCreating(view === 'liste' ? today : day)}><Plus /> Nouveau rendez-vous</Button>} />
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <div className="flex items-center gap-1">
            <Button size="sm" variant="secondary" aria-label="Précédent" onClick={() => move(-1)}><ChevronLeft /></Button>
            <Button size="sm" variant="secondary" onClick={() => setDay(today)}>Aujourd’hui</Button>
            <Button size="sm" variant="secondary" aria-label="Suivant" onClick={() => move(1)}><ChevronRight /></Button>
          </div>
          <h2 className="ml-1 text-base font-semibold first-letter:uppercase">{title}</h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select aria-label="Agent" className="field-input h-8 w-auto py-0 text-xs" value={host} onChange={(e) => setHost(e.target.value)}>
              <option value="">Tous les agents</option>{agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Annulés</label>
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={showAbsences} onChange={(e) => setShowAbsences(e.target.checked)} /> Absences</label>
            <div role="tablist" aria-label="Vue" className="flex rounded-lg border border-border p-0.5">
              {(['jour', 'semaine', 'mois', 'liste'] as View[]).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${view === v ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'}`}>{v}</button>))}
            </div>
          </div>
        </div>
        <AsyncView state={q}>{() => (
          view === 'mois' ? <MonthGrid from={from} month={day.slice(0, 7)} items={list} absences={absences} onAbsence={setAbsence} today={today} onOpen={(id) => setParams({ rdv: id })} onDay={(d) => { setDay(d); setView('jour'); }} />
          : view === 'liste' ? <div className="space-y-4 p-4">
            {absences.length > 0 && <div>
              <h3 className="mb-2 text-sm font-semibold">Absences sur la période</h3>
              <ul className="divide-y divide-border rounded-lg border border-border text-sm">{absences.map((a) => (
                <li key={a.id}><button type="button" onClick={() => setAbsence(a)} className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left hover:bg-surface-2">
                  <span className="font-medium">{a.agent_name}</span>
                  <span className="text-muted">{a.starts_on === a.ends_on ? `${dayLabel(a.starts_on, { weekday: 'short' })} ${frDate(a.starts_on)}`
                    : `${frDate(a.starts_on)} → ${frDate(a.ends_on)}`}</span>
                  {a.reason && <span className="truncate text-muted">· {a.reason}</span>}
                  <Badge tone={a.status === 'validee' ? 'warning' : 'neutral'}>{a.status === 'validee' ? 'Absent' : 'Absence demandée'}</Badge>
                </button></li>))}</ul>
            </div>}
            <DataTable rows={list} rowKey={(a) => a.id} onRowClick={(a) => setParams({ rdv: a.id })} empty="Aucun rendez-vous sur la période"
              columns={[
                { key: 'd', header: 'Date', value: (a) => a.starts_at, render: (a) => <span className="whitespace-nowrap">{dayLabel(dayKey(new Date(a.starts_at)), { weekday: 'short' })} {frDate(dayKey(new Date(a.starts_at)))} · {timeLabel(a.starts_at)}</span> },
                { key: 'v', header: 'Visiteur', value: (a) => `${a.visitor_last_name} ${a.visitor_first_name ?? ''}`, render: (a) => <span className="font-medium">{a.visitor_first_name} {a.visitor_last_name}</span> },
                { key: 'm', header: 'Motif', value: (a) => a.reason, render: (a) => a.reason },
                { key: 'h', header: 'Agent', value: (a) => agentName(a.host_agent_id), render: (a) => agentName(a.host_agent_id) || '—' },
                { key: 's', header: 'Statut', value: (a) => a.status, render: (a) => <span className="flex gap-1"><Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>{a.expected_visitor && <Badge tone="info">Sécurité</Badge>}</span> },
              ]} /></div>
          : <TimeGrid days={view === 'jour' ? [day] : Array.from({ length: 7 }, (_, i) => addDays(from, i))} items={list} absences={absences} onAbsence={setAbsence} today={today}
              onOpen={(id) => setParams({ rdv: id })} onSlot={can({ all: ['calendar.write'] }) ? (d) => setCreating(d) : undefined} agentName={agentName} />
        )}</AsyncView>
      </Card>
      {creating && <AppointmentForm defaultDay={creating} agents={agents} services={services} onClose={() => setCreating(null)} onSaved={q.reload} />}
      {editing && <AppointmentForm appointment={editing} defaultDay={day} agents={agents} services={services} onClose={() => setEditing(null)} onSaved={q.reload} />}
      {absence && <AbsenceDetail a={absence} onClose={() => setAbsence(null)} onDeleted={absQ.reload} />}
      {selected && !editing && <AppointmentDetail appointment={selected} agents={agents} services={services} onClose={() => setParams({})}
        onEdit={() => { setEditing(selected); setParams({}); }} onChanged={q.reload} />}
    </>
  );
}

function TimeGrid({ days, items, absences, onAbsence, today, onOpen, onSlot, agentName }: {
  days: string[]; items: Appointment[]; absences: CalendarAbsence[]; onAbsence: (a: CalendarAbsence) => void; today: string;
  onOpen: (id: string) => void; onSlot?: (day: string) => void; agentName: (id: string | null) => string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current?.scrollTo({ top: HOUR * 17 }); }, [days.length]);
  const nowMin = minutesOfDay(new Date());
  return (
    <div ref={scroller} className="max-h-[70vh] overflow-auto">
      <div className="grid min-w-[720px]" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="sticky top-0 z-10 border-b border-border bg-surface" />
        {days.map((d) => (
          <div key={d} className={`sticky top-0 z-10 border-b border-l border-border bg-surface px-2 py-2 text-center text-xs ${d === today ? 'text-primary' : 'text-muted'}`}>
            <span className="block font-medium capitalize">{dayLabel(d, { weekday: 'short' })}</span>
            <span className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${d === today ? 'bg-primary text-primary-ink' : 'text-ink'}`}>{Number(d.slice(8))}</span>
            {absences.some((a) => covers(a, d)) && <div className="mt-1 space-y-0.5">{absences.filter((a) => covers(a, d)).map((a) => <AbsenceChip key={a.id} a={a} onOpen={onAbsence} compact={days.length > 1} />)}</div>}
          </div>))}
        <div>{Array.from({ length: 24 }, (_, h) => <div key={h} className="tabular pr-2 text-right text-[11px] text-muted" style={{ height: HOUR }}>{String(h).padStart(2, '0')}:00</div>)}</div>
        {days.map((d) => (
          <div key={d} className="relative border-l border-border" style={{ height: HOUR * 24 }}
            onDoubleClick={() => onSlot?.(d)} title={onSlot ? 'Double-cliquez pour créer un rendez-vous' : undefined}>
            {Array.from({ length: 24 }, (_, h) => <div key={h} className="border-t border-border/60" style={{ height: HOUR }} />)}
            {d === today && <div className="absolute inset-x-0 z-[1] h-px bg-tricolor" style={{ top: (nowMin / 60) * HOUR }} aria-hidden />}
            {items.filter((a) => dayKey(new Date(a.starts_at)) === d).map((a) => {
              const top = (minutesOfDay(new Date(a.starts_at)) / 60) * HOUR;
              const h = Math.max(22, Math.min((a.duration_minutes / 60) * HOUR, HOUR * 24 - top));
              return (
                <button key={a.id} type="button" onClick={() => onOpen(a.id)} style={{ top, height: h }}
                  className={`absolute inset-x-1 z-[2] overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm ${toneBg[a.status]}`}>
                  <span className="flex items-center gap-1 font-semibold">{timeLabel(a.starts_at)} {a.visitor_last_name}{a.expected_visitor && <ShieldAlert className="h-3 w-3 shrink-0" aria-label="Visiteur attendu" />}</span>
                  <span className="block truncate opacity-80">{a.reason}{a.host_agent_id && ` · ${agentName(a.host_agent_id)}`}</span>
                </button>);
            })}
          </div>))}
      </div>
    </div>
  );
}

function MonthGrid({ from, month, items, absences, onAbsence, today, onOpen, onDay }: {
  from: string; month: string; items: Appointment[]; absences: CalendarAbsence[]; onAbsence: (a: CalendarAbsence) => void; today: string;
  onOpen: (id: string) => void; onDay: (d: string) => void;
}) {
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(from, i)), [from]);
  return (
    <div className="grid grid-cols-7">
      {['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((w) => <div key={w} className="border-b border-border px-2 py-2 text-center text-xs font-medium text-muted">{w}</div>)}
      {days.map((d) => {
        const evs = items.filter((a) => dayKey(new Date(a.starts_at)) === d);
        return (
          <div key={d} className={`min-h-[104px] border-b border-l border-border p-1.5 first:border-l-0 ${d.slice(0, 7) !== month ? 'bg-surface-2/60' : ''}`}>
            <button type="button" onClick={() => onDay(d)} className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${d === today ? 'bg-primary text-primary-ink' : d.slice(0, 7) !== month ? 'text-muted' : 'hover:bg-surface-2'}`}>{Number(d.slice(8))}</button>
            <div className="space-y-0.5">{absences.filter((a) => covers(a, d)).map((a) => <AbsenceChip key={a.id} a={a} onOpen={onAbsence} compact />)}
              {evs.slice(0, 3).map((a) => (
              <button key={a.id} type="button" onClick={() => onOpen(a.id)} className={`block w-full truncate rounded border px-1 text-left text-[11px] ${toneBg[a.status]}`}>
                {timeLabel(a.starts_at)} {a.visitor_last_name}</button>))}
              {evs.length > 3 && <button type="button" onClick={() => onDay(d)} className="text-[11px] font-medium text-primary">+{evs.length - 3} autres</button>}
            </div>
          </div>);
      })}
    </div>
  );
}

