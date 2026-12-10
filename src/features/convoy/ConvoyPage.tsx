import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarClock, CheckCheck, Landmark, Printer, Truck, UserPlus, Users, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { DataTable } from '@/components/ui/DataTable';
import { TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatEuro } from '@/lib/format';
import { Kpi, Tabs, useTab } from '@/features/mgmt/ui';
import { DEPOSIT_STATUS, listDeposits, listOrders, totals, type ConvoyDeposit, type ConvoyOrder } from './api';
import { DayTimeFields, DirectionBadge, futureIso, OrderDetail, OrderStatusBadge, PassageModal, ScheduleModal } from './components';

const TABS = ['collectes', 'depots', 'bulletin', 'collecteurs'] as const;
const FILTERS = { encours: 'En cours', afixer: 'Rendez-vous à fixer', adeposer: 'À déposer', tout: 'Toutes' } as const;

/** Espace du convoyeur de fonds (entreprise désignée). */
export function ConvoyPage() {
  const { id = '' } = useParams();
  const { companies, convoys, can } = useAuth();
  const [tab, setTab] = useTab(TABS, 'collectes');
  const [filter, setFilter] = useState<keyof typeof FILTERS>('encours');
  const [open, setOpen] = useState<ConvoyOrder | null>(null);
  const [passage, setPassage] = useState<ConvoyOrder | null>(null);
  const [deposit, setDeposit] = useState(false);
  const [schedule, setSchedule] = useState<ConvoyOrder | null>(null);
  const [unbook, setUnbook] = useState<ConvoyOrder | null>(null);
  const toast = useToast();
  const companyMember = companies.some((c) => c.company_id === id);
  const agent = convoys.find((c) => c.company_id === id);
  const member = companyMember || !!agent;
  // Le dirigeant (ou la Préfecture) gère les collecteurs ; un collecteur n'a que les collectes.
  const manageAgents = companies.some((c) => c.company_id === id && c.role === 'dirigeant') || can({ any: ['convoy.manage'] });
  const tabs = TABS.filter((t) => t !== 'collecteurs' || manageAgents || can({ any: ['finance.read'] }));
  const q = useQuery(async () => {
    const [orders, deposits, co] = await Promise.all([listOrders(id), listDeposits(id),
      supabase.from('companies').select('name, code, convoyeur').eq('id', id).maybeSingle()]);
    return { orders, deposits, company: (co.data as { name: string; code: string; convoyeur: boolean } | null) ?? (agent ? { name: agent.name, code: agent.code, convoyeur: true } : null) };
  }, [id]);
  return (
    <AsyncView state={q}>{(d) => {
      const toDeposit = d.orders.filter((o) => o.status === 'effectue' && !o.deposit_id);
      const t = totals(toDeposit);
      const rows = d.orders.filter((o) => (filter === 'encours' ? o.status === 'a_planifier' || o.status === 'planifie' : filter === 'afixer' ? o.status === 'a_planifier' : filter === 'adeposer' ? o.status === 'effectue' && !o.deposit_id : true));
      const pending = d.deposits.filter((x) => x.status === 'prevu');
      const canAct = member;
      const toFix = d.orders.filter((o) => o.status === 'a_planifier');
      const ready = toFix.filter((o) => o.has_availability);
      return (
        <>
          <PageHeader eyebrow="Convoyage de fonds" title={d.company?.name ?? 'Convoyeur'}
            subtitle={<>Collectes auprès des entreprises, rendez-vous et dépôts à la Préfecture.{companyMember && <> · <Link className="text-primary hover:underline" to={`/entreprise/${id}`}>Espace de l’entreprise</Link></>}{agent && !companyMember && <> · vous êtes collecteur</>}</>}
            actions={canAct && <Button disabled={toDeposit.length === 0} onClick={() => setDeposit(true)}><CheckCheck /> Valider la collecte</Button>} />
          {d.company && !d.company.convoyeur && <Alert tone="warning" title="Entreprise non désignée">Cette entreprise n’est plus convoyeur de fonds : l’historique reste consultable.</Alert>}
          {!member && can({ any: ['convoy.manage', 'finance.read'] }) && <Alert tone="info">Vue de la Préfecture (lecture seule).</Alert>}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Rendez-vous à fixer" value={toFix.length} icon={<CalendarClock />} hint={toFix.length ? `${ready.length} avec disponibilités` : 'aucun'} tone={ready.length ? 'warning' : 'default'} />
            <Kpi label="Rendez-vous à venir" value={d.orders.filter((o) => o.status === 'planifie').length} icon={<Truck />} />
            <Kpi label="Passages à déposer" value={toDeposit.length} icon={<Wallet />} hint={toDeposit.length ? `${formatEuro(t.net)} net à déposer` : 'aucun'} tone={toDeposit.length ? 'success' : 'default'} />
            <Kpi label="Dépôts prévus" value={pending.length} icon={<Landmark />} hint={pending[0] ? `prochain le ${formatDateTime(pending[0].scheduled_at)}` : undefined} />
          </div>
          {canAct && ready.length > 0 && <Alert tone="warning" title="Rendez-vous à fixer">{ready.length > 1 ? `${ready.length} entreprises ont` : 'Une entreprise a'} publié ses disponibilités : choisissez l’heure de votre passage (« Fixer le RDV »).</Alert>}
          <Tabs tabs={tabs} value={tabs.includes(tab) ? tab : 'collectes'} onChange={setTab} labels={{ collectes: 'Collectes', depots: 'Dépôts', bulletin: 'Bulletin de collecte', collecteurs: 'Collecteurs' }}
            counts={{ collectes: d.orders.filter((o) => o.status === 'planifie' || o.status === 'a_planifier').length, depots: pending.length }} />
          {tab === 'collectes' && (
            <Card title="Collectes" actions={<select aria-label="Filtre" className="field-input w-auto" value={filter} onChange={(e) => setFilter(e.target.value as keyof typeof FILTERS)}>
              {Object.entries(FILTERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}>
              <DataTable rows={rows} rowKey={(o) => o.id} onRowClick={setOpen} empty="Aucune collecte" columns={[
                { key: 'rdv', header: 'Rendez-vous', value: (o) => o.appointment_at ?? '9', render: (o) => o.appointment_at ? <span>{formatDateTime(o.appointment_at)}<span className="block text-xs text-muted">{o.place}</span></span>
                  : o.status === 'a_planifier' ? <span className="text-xs text-muted">{o.has_availability ? 'Disponibilités publiées' : 'En attente des disponibilités'}</span> : <span className="text-muted">—</span> },
                { key: 'co', header: 'Entreprise', value: (o) => o.company_name, render: (o) => <span className="font-medium">{o.company_name}<span className="block font-mono text-xs text-muted">{o.ref}</span></span> },
                { key: 'dir', header: 'Sens', value: (o) => o.direction, render: (o) => <DirectionBadge d={o.direction} /> },
                { key: 'amt', header: 'Montant', value: (o) => o.amount, className: 'text-right', render: (o) => <span className="tabular-nums">{formatEuro(o.passage_amount ?? o.amount)}</span> },
                { key: 'st', header: 'Statut', value: (o) => o.status, render: (o) => <OrderStatusBadge o={o} /> },
                ...(canAct ? [{ key: 'a', header: '', render: (o: ConvoyOrder) => (o.status === 'a_planifier' || o.status === 'planifie') && <span className="flex flex-wrap justify-end gap-2">
                  {(o.status === 'planifie' || o.has_availability) && <Button size="sm" variant={o.status === 'planifie' ? 'secondary' : 'primary'} onClick={(e) => { e.stopPropagation(); setSchedule(o); }}>{o.status === 'planifie' ? 'Déplacer' : 'Fixer le RDV'}</Button>}
                  <Button size="sm" variant={o.status === 'planifie' ? 'primary' : 'secondary'} onClick={(e) => { e.stopPropagation(); setPassage(o); }}>Passage</Button></span> }] : []),
              ]} />
            </Card>)}
          {tab === 'depots' && <DepositsList deposits={d.deposits} canReschedule={canAct} reload={q.reload} />}
          {tab === 'collecteurs' && tabs.includes('collecteurs') && <AgentsCard convoy={id} canManage={manageAgents} />}
          {tab === 'bulletin' && <Bulletin name={d.company?.name ?? ''} code={d.company?.code ?? ''} orders={d.orders} />}
          {open && <OrderDetail o={open} onClose={() => setOpen(null)} footer={canAct && (open.status === 'a_planifier' || open.status === 'planifie') && <>
            {open.status === 'planifie' && <Button variant="ghost" onClick={() => { setUnbook(open); setOpen(null); }}>Annuler le RDV</Button>}
            <Button variant="secondary" onClick={() => { setSchedule(open); setOpen(null); }}>{open.status === 'planifie' ? 'Déplacer' : 'Fixer le RDV'}</Button>
            <Button onClick={() => { setPassage(open); setOpen(null); }}>Passage</Button></>} />}
          {schedule && <ScheduleModal o={schedule} onClose={() => setSchedule(null)} onDone={q.reload} />}
          {unbook && <ConfirmDialog open title="Annuler le rendez-vous" reason="optional" confirmLabel="Annuler le rendez-vous" tone="danger"
            message={`${unbook.company_name} est prévenue. Fixez ensuite un nouvel horaire dans ses disponibilités.`}
            onClose={() => setUnbook(null)} onConfirm={async (r) => { unwrap(await supabase.rpc('convoy_unbook', { p_order: unbook.id, p_reason: r.trim() || null })); toast('success', 'Rendez-vous annulé'); await q.reload(); }} />}
          {passage && <PassageModal o={passage} onClose={() => setPassage(null)} onDone={q.reload} />}
          {deposit && <DepositModal convoy={id} orders={toDeposit} onClose={() => setDeposit(false)} onDone={q.reload} />}
        </>
      );
    }}</AsyncView>
  );
}

function DepositModal({ convoy, orders, onClose, onDone }: { convoy: string; orders: ConvoyOrder[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const t = totals(orders);
  const at = futureIso(day, time);
  return (
    <Modal open title="Valider la collecte" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!at} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('convoy_deposit_create', { p_convoy: convoy, p_at: at, p_note: note.trim() || null }));
          toast('success', 'Collecte validée : la Préfecture est prévenue du dépôt'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Valider et prévenir la Préfecture</Button></>}>
      <p className="text-sm">{orders.length} passage(s) validé(s) seront regroupés dans un dépôt à la Préfecture.</p>
      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        <li className="flex justify-between px-3 py-2"><span>Récupéré auprès des entreprises</span><span className="tabular-nums">{formatEuro(t.collect)}</span></li>
        <li className="flex justify-between px-3 py-2"><span>Remis aux entreprises</span><span className="tabular-nums">− {formatEuro(t.give)}</span></li>
        <li className="flex justify-between px-3 py-2 font-semibold"><span>À déposer à la Préfecture</span><span className="tabular-nums">{formatEuro(t.net)}</span></li>
      </ul>
      <DayTimeFields day={day} time={time} onDay={setDay} onTime={setTime} labelDay="Date du dépôt à la Préfecture" labelTime="Heure (Paris)" />
      <TextArea label="Note pour la Préfecture (facultatif)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Véhicule, équipage, remarque…" />
    </Modal>
  );
}

export function DepositsList({ deposits, canReschedule, onReceive, reload }: { deposits: ConvoyDeposit[]; canReschedule?: boolean; onReceive?: (d: ConvoyDeposit) => void; reload: () => Promise<void> }) {
  const toast = useToast();
  const [resched, setResched] = useState<ConvoyDeposit | null>(null);
  const [v, setV] = useState({ day: '', time: '', reason: '' });
  const at = futureIso(v.day, v.time);
  if (deposits.length === 0) return <EmptyState title="Aucun dépôt">Les dépôts apparaissent ici après « Valider la collecte ».</EmptyState>;
  return (
    <ul className="space-y-3">{deposits.map((x) => (
      <li key={x.id} className="rounded-xl border border-border bg-surface p-4 text-sm shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{x.ref}</span><Badge tone={DEPOSIT_STATUS[x.status].t}>{DEPOSIT_STATUS[x.status].l}</Badge>
            <span className="font-medium">{x.convoy_name}</span></span>
          <span className="flex gap-2">
            {canReschedule && x.status === 'prevu' && <Button size="sm" variant="secondary" onClick={() => { setResched(x); setV({ day: '', time: '', reason: '' }); }}>Reporter</Button>}
            {onReceive && x.status === 'prevu' && <Button size="sm" onClick={() => onReceive(x)}>Réceptionner</Button>}
          </span>
        </div>
        <p className="mt-1">Dépôt prévu le <strong>{formatDateTime(x.scheduled_at)}</strong> · {x.orders_count} collecte(s) · <strong>{formatEuro(x.net)}</strong> à déposer
          {x.given > 0 && <span className="text-muted"> ({formatEuro(x.collected)} récupérés − {formatEuro(x.given)} remis)</span>}</p>
        {x.note && <p className="text-xs text-muted">Note : {x.note}</p>}
        {x.received_at && <p className="mt-1 text-xs">Réceptionné le {formatDateTime(x.received_at)} par {x.received_by_name} : <strong>{formatEuro(x.received_amount)}</strong>{x.received_note && ` — ${x.received_note}`}</p>}
        <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">Détail des collectes</summary>
          <ul className="mt-1 divide-y divide-border text-xs">{x.orders.map((o) => (
            <li key={o.ref} className="flex flex-wrap justify-between gap-2 py-1"><span>{o.company_name} <span className="font-mono text-muted">{o.ref}</span>{o.observations && <span className="block text-muted">{o.observations}</span>}</span>
              <span className="tabular-nums">{o.direction === 'remettre' ? '− ' : ''}{formatEuro(o.passage_amount)}</span></li>))}</ul></details>
      </li>))}
      {resched && (
        <Modal open title={`Reporter le dépôt ${resched.ref}`} onClose={() => setResched(null)} footer={<>
          <Button variant="secondary" onClick={() => setResched(null)}>Annuler</Button>
          <Button disabled={!at} onClick={async () => {
            try { unwrap(await supabase.rpc('convoy_deposit_reschedule', { p_deposit: resched.id, p_at: at, p_reason: v.reason.trim() || null })); toast('success', 'Dépôt reporté : la Préfecture est prévenue'); setResched(null); await reload(); }
            catch (e) { toast('danger', errorMessage(e)); }
          }}>Reporter</Button></>}>
          <DayTimeFields day={v.day} time={v.time} onDay={(day) => setV({ ...v, day })} onTime={(time) => setV({ ...v, time })} labelDay="Nouvelle date" labelTime="Heure (Paris)" />
          <TextField label="Motif (facultatif)" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} maxLength={300} />
        </Modal>)}
    </ul>
  );
}

/** Bulletin imprimable : ce qu'il reste à récupérer ou à remettre à chaque entreprise. */
function Bulletin({ name, code, orders }: { name: string; code: string; orders: ConvoyOrder[] }) {
  const open = orders.filter((o) => o.status === 'a_planifier' || o.status === 'planifie')
    .sort((a, b) => (a.appointment_at ?? '9').localeCompare(b.appointment_at ?? '9') || a.company_name.localeCompare(b.company_name));
  const t = totals(open);
  return (
    <Card title="Bulletin de collecte" actions={<Button variant="secondary" onClick={() => window.print()}><Printer /> Imprimer / PDF</Button>}>
      {open.length === 0 ? <EmptyState title="Aucune collecte en cours" /> : (
        <div className="print-area overflow-x-auto bg-white p-2 text-ink">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b-2 border-primary pb-2">
            <div><p className="text-xs font-semibold uppercase tracking-wider text-muted">Préfecture de police · Finances publiques</p>
              <p className="text-lg font-bold text-primary">Bulletin de collecte — {name}</p><p className="font-mono text-xs">{code}</p></div>
            <p className="text-xs text-muted">Édité le {formatDateTime(new Date().toISOString())}</p>
          </div>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted"><th className="py-1">Entreprise</th><th>Motif</th><th>Rendez-vous</th><th>Sens</th><th className="text-right">Montant</th></tr></thead>
            <tbody>{open.map((o) => (
              <tr key={o.id} className="border-b border-border align-top">
                <td className="py-1.5 font-medium">{o.company_name}<span className="block font-mono text-xs font-normal text-muted">{o.company_code} · {o.ref}</span></td>
                <td className="text-xs">{o.label}</td>
                <td className="text-xs">{o.appointment_at ? <>{formatDateTime(o.appointment_at)}<span className="block text-muted">{o.place}</span></> : <span className="text-amber-700">à fixer</span>}</td>
                <td className="text-xs">{o.direction === 'recuperer' ? 'Récupérer' : 'Remettre'}</td>
                <td className="text-right tabular-nums">{formatEuro(o.amount)}</td>
              </tr>))}</tbody>
            <tfoot className="text-sm">
              <tr><td colSpan={4} className="pt-2 text-right">Total à récupérer</td><td className="pt-2 text-right tabular-nums">{formatEuro(t.collect)}</td></tr>
              <tr><td colSpan={4} className="text-right">Total à remettre</td><td className="text-right tabular-nums">{formatEuro(t.give)}</td></tr>
              <tr className="font-bold"><td colSpan={4} className="text-right">Solde à déposer à la Préfecture</td><td className="text-right tabular-nums">{formatEuro(t.net)}</td></tr>
            </tfoot>
          </table>
        </div>)}
    </Card>
  );
}

interface ConvoyAgent { id: string; discord_id: string; name: string; added_by_name: string | null; created_at: string }

/** Collecteurs : comptes limités aux collectes (aucun accès à la gestion de l'entreprise). */
function AgentsCard({ convoy, canManage }: { convoy: string; canManage: boolean }) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ConvoyAgent | null>(null);
  const q = useQuery(async () => unwrap(await supabase.from('convoy_agents').select('id, discord_id, name, added_by_name, created_at')
    .eq('convoy_id', convoy).is('revoked_at', null).order('name')) as ConvoyAgent[], [convoy]);
  return (
    <Card title="Collecteurs" icon={<Users />} description="Ils voient et traitent les collectes, rendez-vous, passages et dépôts, sans accès à la gestion de l’entreprise."
      actions={canManage && <Button size="sm" onClick={() => setAdding(true)}><UserPlus /> Ajouter un collecteur</Button>}>
      <AsyncView state={q}>{(rows) => rows.length === 0 ? <EmptyState title="Aucun collecteur">{canManage ? 'Ajoutez les personnes chargées des collectes avec leur identifiant Discord.' : null}</EmptyState> : (
        <DataTable rows={rows} rowKey={(a) => a.id} columns={[
          { key: 'n', header: 'Nom', value: (a) => a.name, render: (a) => <span className="font-medium">{a.name}</span> },
          { key: 'd', header: 'Discord', value: (a) => a.discord_id, render: (a) => <span className="font-mono text-xs">{a.discord_id}</span> },
          { key: 's', header: 'Depuis', value: (a) => a.created_at, render: (a) => <span className="text-sm">{formatDateTime(a.created_at)}{a.added_by_name && <span className="block text-xs text-muted">par {a.added_by_name}</span>}</span> },
          ...(canManage ? [{ key: 'x', header: '', render: (a: ConvoyAgent) => <span className="flex justify-end"><Button size="sm" variant="ghost" onClick={() => setRemoving(a)}>Retirer</Button></span> }] : []),
        ]} />)}</AsyncView>
      {adding && <AgentModal convoy={convoy} onClose={() => setAdding(false)} onDone={q.reload} />}
      {removing && <ConfirmDialog open title="Retirer le collecteur" tone="danger" reason="optional" confirmLabel="Retirer"
        message={`${removing.name} n’aura plus accès aux collectes.`} onClose={() => setRemoving(null)}
        onConfirm={async (r) => { unwrap(await supabase.rpc('convoy_agent_remove', { p_agent: removing.id, p_reason: r.trim() || null })); toast('success', 'Collecteur retiré'); await q.reload(); }} />}
    </Card>
  );
}

function AgentModal({ convoy, onClose, onDone }: { convoy: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', discord: '' });
  const [busy, setBusy] = useState(false);
  const ok = v.name.trim().length >= 2 && /^[0-9]{5,25}$/.test(v.discord.trim());
  return (
    <Modal open title="Ajouter un collecteur" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!ok} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('convoy_agent_add', { p_convoy: convoy, p_discord: v.discord.trim(), p_name: v.name.trim() })); toast('success', 'Collecteur ajouté'); await onDone(); onClose(); }
        catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Ajouter</Button></>}>
      <TextField label="Nom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} placeholder="Prénom NOM" />
      <TextField label="Identifiant Discord" required inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value })}
        hint="Identifiant numérique (clic droit sur le profil → Copier l’identifiant)." error={v.discord && !/^[0-9]{5,25}$/.test(v.discord.trim()) ? 'Identifiant numérique attendu' : null} />
      <p className="text-sm text-muted">La personne se connecte avec Discord : elle accède uniquement à l’espace Convoyage de fonds, sans attendre de validation et sans voir la gestion de l’entreprise.</p>
    </Modal>
  );
}
