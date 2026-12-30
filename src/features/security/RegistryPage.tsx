import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CalendarClock, DoorOpen, LogIn, PackagePlus, ScanLine, Search, ShieldAlert, Users, X } from 'lucide-react';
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
import { formatDate, formatDateTime } from '@/lib/format';
import type { ExpectedVisitor, LookupResult, Service, Visit, VisitItem } from '@/types/db';
import type { DirectoryAgent } from '@/features/calendar/AppointmentModals';
import { AlertPanel } from './AlertPanel';
import { IdCardReader } from './idcard/IdCardReader';
import { VisitorPhoto } from './VisitorPhoto';

type Tab = 'accueil' | 'presents' | 'attendus' | 'historique';
export const ITEM_STATUS: Record<VisitItem['status'], { label: string; tone: 'info' | 'success' | 'warning' | 'danger' | 'neutral' }> = {
  consigne: { label: 'Consigné', tone: 'info' }, a_restituer: { label: 'À restituer', tone: 'info' }, restitue: { label: 'Restitué', tone: 'success' },
  restitue_partiel: { label: 'Restitué partiellement', tone: 'warning' }, non_restitue: { label: 'Non restitué', tone: 'danger' },
  conteste: { label: 'Contesté', tone: 'warning' }, incident: { label: 'Incident', tone: 'danger' },
};
const VISIT_STATUS: Record<Visit['status'], { label: string; tone: 'success' | 'neutral' | 'danger' }> = {
  present: { label: 'Présent', tone: 'success' }, sorti: { label: 'Sorti', tone: 'neutral' }, annule: { label: 'Entrée annulée', tone: 'danger' },
};

export function RegistryPage() {
  const { can } = useAuth();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(location.pathname.endsWith('/attendus') ? 'attendus' : 'accueil');
  const [prefill, setPrefill] = useState<ExpectedVisitor | null>(null);
  const refs = useQuery(async () => {
    const [d, s] = await Promise.all([supabase.rpc('agent_directory'), supabase.from('services').select('*').order('sort_order')]);
    return { agents: unwrap(d) as DirectoryAgent[], services: unwrap(s) as Service[] };
  }, []);
  const q = useQuery(async () => {
    const since = new Date(Date.now() - 12 * 3600_000).toISOString(), until = new Date(Date.now() + 24 * 3600_000).toISOString();
    const [v, e, it] = await Promise.all([
      supabase.from('visits_registry').select('*').order('arrived_at', { ascending: false }).limit(300),
      supabase.from('expected_visitors').select('*').gte('expected_at', since).lte('expected_at', until).order('expected_at'),
      supabase.from('visit_items').select('*').in('status', ['consigne', 'a_restituer']),
    ]);
    return { visits: unwrap(v) as Visit[], expected: unwrap(e) as ExpectedVisitor[], openItems: unwrap(it) as VisitItem[] };
  }, []);
  // Temps réel (visiteurs attendus, objets) + rafraîchissement régulier du registre.
  useEffect(() => {
    const ch = supabase.channel(`secu-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expected_visitors' }, () => void q.reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'visit_items' }, () => void q.reload()).subscribe();
    const t = window.setInterval(() => { if (!document.hidden) void q.reload(); }, 20_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(t); };
  }, [q.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const opened = params.get('visite');
  const present = (q.data?.visits ?? []).filter((v) => v.status === 'present');
  const waiting = (q.data?.expected ?? []).filter((e) => e.status === 'attendu');
  const tabs: [Tab, string, number?][] = [['accueil', 'Accueil'], ['presents', 'Présents', present.length], ['attendus', 'Visiteurs attendus', waiting.length], ['historique', 'Registre']];

  return (
    <>
      <PageHeader eyebrow="Sécurité" title="Registre des visiteurs" subtitle="Entrées, sorties, objets consignés et contrôle des signalements."
        actions={<>{can({ any: ['security.watchlist', 'security.watchlist_write'] }) && <Link to="/securite/signalements"><Button variant="secondary"><ShieldAlert /> Signalements</Button></Link>}
          <Link to="/securite/incidents"><Button variant="secondary">Incidents</Button></Link></>} />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-border">
        {tabs.map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
            {label}{n != null && n > 0 && <span className="rounded-full bg-primary-soft px-1.5 text-xs text-primary">{n}</span>}</button>))}
      </div>
      <AsyncView state={q}>{({ visits, openItems }) => (<>
        {tab === 'accueil' && <ArrivalForm agents={refs.data?.agents ?? []} services={refs.data?.services ?? []} prefill={prefill}
          onDone={async (id) => { setPrefill(null); await q.reload(); setTab('presents'); setParams({ visite: id }); }} />}
        {tab === 'presents' && (present.length === 0 ? <EmptyState icon={<Users />} title="Aucun visiteur présent" /> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{present.map((v) => (
            <VisitCard key={v.id} v={v} items={openItems.filter((i) => i.visit_id === v.id)} onOpen={() => setParams({ visite: v.id })} />))}</div>))}
        {tab === 'attendus' && <ExpectedList rows={q.data?.expected ?? []} onArrive={(e) => { setPrefill(e); setTab('accueil'); }} reload={q.reload} />}
        {tab === 'historique' && <Card padded><DataTable rows={visits} rowKey={(v) => v.id} onRowClick={(v) => setParams({ visite: v.id })} searchPlaceholder="Nom, référence, motif…"
          columns={[
            { key: 'a', header: 'Arrivée', value: (v) => v.arrived_at, render: (v) => formatDateTime(v.arrived_at) },
            { key: 'n', header: 'Visiteur', value: (v) => `${v.last_name} ${v.first_name ?? ''} ${v.ref}`, render: (v) => <Link onClick={(e) => e.stopPropagation()} className="font-medium text-primary hover:underline" to={`/securite/visiteurs/${v.visitor_id}`}>{v.first_name} {v.last_name}</Link> },
            { key: 'm', header: 'Motif', value: (v) => v.reason, render: (v) => v.reason },
            { key: 'k', header: 'Type', value: (v) => v.kind, render: (v) => (v.kind === 'rendez_vous' ? 'Rendez-vous' : 'Spontané') },
            { key: 's', header: 'Statut', value: (v) => v.status, render: (v) => <span className="flex gap-1"><Badge tone={VISIT_STATUS[v.status].tone}>{VISIT_STATUS[v.status].label}</Badge>
              {v.match_status === 'confirme' && <Badge tone="danger">Signalé</Badge>}{v.match_status === 'a_verifier' && <Badge tone="warning">À vérifier</Badge>}</span> },
            { key: 'd', header: 'Sortie', value: (v) => v.departed_at, render: (v) => formatDateTime(v.departed_at) },
          ]} /></Card>}
        {opened && <VisitModal visitId={opened} onClose={() => setParams({})} onChanged={q.reload} />}
      </>)}</AsyncView>
    </>
  );
}

function VisitCard({ v, items, onOpen }: { v: Visit; items: VisitItem[]; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={`rounded-xl border bg-surface p-4 text-left shadow-card transition hover:-translate-y-0.5 ${v.match_status === 'confirme' ? 'border-2 border-red-600' : 'border-border'}`}>
      <div className="flex items-start justify-between gap-2">
        <VisitorPhoto path={v.photo_path} className="h-14 w-11" />
        <div className="min-w-0 flex-1"><p className="font-semibold">{v.first_name} {v.last_name}</p><p className="text-xs text-muted">{v.ref} · arrivé(e) {formatDateTime(v.arrived_at)}</p></div>
        {v.match_status === 'confirme' ? <Badge tone="danger">Alerte</Badge> : v.match_status === 'a_verifier' ? <Badge tone="warning">À vérifier</Badge> : <Badge tone="success">Présent</Badge>}
      </div>
      <p className="mt-2 text-sm">{v.reason}</p>
      <p className="mt-2 text-xs text-muted">{items.length} objet(s) consigné(s) · {v.kind === 'rendez_vous' ? 'rendez-vous' : 'spontané'}</p>
    </button>
  );
}

function ArrivalForm({ agents, services, prefill, onDone }: { agents: DirectoryAgent[]; services: Service[]; prefill: ExpectedVisitor | null; onDone: (id: string) => Promise<void> }) {
  const toast = useToast();
  const empty = { last_name: '', first_name: '', birth_date: '', discord_id: '', organization: '', quality: '', reason: '', requested_agent_id: '', requested_service_id: '', notes: '', expected_visitor_id: '',
    sex: '', nationality: '', height_cm: '', id_number: '' };
  const [v, setV] = useState(empty);
  const [scan, setScan] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const [res, setRes] = useState<LookupResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (prefill) setV({ ...empty, last_name: prefill.visitor_last_name, first_name: prefill.visitor_first_name ?? '', birth_date: prefill.visitor_birth_date ?? '',
      discord_id: prefill.visitor_discord_id ?? '', organization: prefill.organization ?? '', reason: prefill.authorized_reason, expected_visitor_id: prefill.id });
  }, [prefill]); // eslint-disable-line react-hooks/exhaustive-deps
  // Contrôle en direct (rendez-vous + signalements), anti-rebond 400 ms.
  useEffect(() => {
    if (!v.last_name.trim() && !v.discord_id) { setRes(null); return; }
    const t = window.setTimeout(async () => {
      const r = await supabase.rpc('security_lookup', { p_last: v.last_name, p_first: v.first_name || null, p_birth: v.birth_date || null, p_discord: v.discord_id || null });
      if (!r.error) {
        const data = r.data as LookupResult;
        setRes(data);
        if (!v.expected_visitor_id && data.appointments.length === 1 && data.appointments[0]!.match === 'confirmee')
          setV((x) => ({ ...x, expected_visitor_id: data.appointments[0]!.expected_visitor_id, reason: x.reason || data.appointments[0]!.authorized_reason }));
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [v.last_name, v.first_name, v.birth_date, v.discord_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const invalid = !v.last_name.trim() || !v.reason.trim() || (!!v.discord_id && !/^[0-9]{5,25}$/.test(v.discord_id));
  return (
    <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
      <Card title="Enregistrer une arrivée" icon={<LogIn />} actions={<Button loading={busy} disabled={invalid} onClick={async () => {
        setBusy(true);
        try {
          let photo_path = '';
          if (photo) {
            photo_path = `${crypto.randomUUID()}.jpg`;
            const up = await supabase.storage.from('visitor-photos').upload(photo_path, photo.blob, { contentType: 'image/jpeg' });
            if (up.error) throw up.error;
          }
          const r = unwrap(await supabase.rpc('security_register_arrival', { p_data: { ...v, photo_path } })) as { visit_id: string; ref: string };
          toast('success', `Entrée ${r.ref} enregistrée`); setV(empty); setPhoto(null); setRes(null); await onDone(r.visit_id);
        } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
      }}>Enregistrer l’entrée</Button>}>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-3">
          {photo ? <img src={photo.url} alt="Photo d’identité" className="h-20 w-16 rounded object-cover" /> : <ScanLine className="h-6 w-6 text-primary" />}
          <p className="min-w-0 flex-1 text-sm">{photo ? <>Informations lues sur la carte d’identité{v.id_number && <> · n° <span className="font-mono">{v.id_number}</span></>}. Vérifiez-les avant d’enregistrer.</>
            : 'Gagnez du temps : lisez la carte d’identité du visiteur (capture d’écran ou photo).'}</p>
          <Button size="sm" variant="secondary" onClick={() => setScan(true)}><ScanLine /> {photo ? 'Relire une carte' : 'Lire une carte d’identité'}</Button>
          {photo && <Button size="sm" variant="ghost" onClick={() => { setPhoto(null); setV({ ...v, sex: '', nationality: '', height_cm: '', id_number: '' }); }}><X /> Retirer</Button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Nom" required value={v.last_name} onChange={set('last_name')} autoComplete="off" />
          <TextField label="Prénom" value={v.first_name} onChange={set('first_name')} autoComplete="off" />
          <TextField label="Date de naissance" type="date" value={v.birth_date} onChange={set('birth_date')} />
          <TextField label="Identifiant Discord (facultatif)" inputMode="numeric" value={v.discord_id} onChange={set('discord_id')} />
          {(photo || v.id_number || v.sex || v.nationality || v.height_cm) && (<>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-[2fr_1fr_2fr_1fr]">
              <TextField label="N° de la pièce d’identité" value={v.id_number} onChange={set('id_number')} />
              <SelectField label="Sexe" value={v.sex} onChange={set('sex')}><option value="">—</option><option value="M">M</option><option value="F">F</option><option value="X">X</option></SelectField>
              <TextField label="Nationalité" value={v.nationality} onChange={set('nationality')} />
              <TextField label="Taille (cm)" inputMode="numeric" value={v.height_cm} onChange={set('height_cm')} />
            </div></>)}
          <TextField label="Entreprise / organisme" value={v.organization} onChange={set('organization')} />
          <TextField label="Fonction ou qualité" value={v.quality} onChange={set('quality')} />
          <SelectField label="Agent demandé" value={v.requested_agent_id} onChange={set('requested_agent_id')}>
            <option value="">—</option>{agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
          </SelectField>
          <SelectField label="Service demandé" value={v.requested_service_id} onChange={set('requested_service_id')}>
            <option value="">—</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectField>
          <div className="sm:col-span-2"><TextArea label="Motif de la visite" required value={v.reason} onChange={set('reason')} /></div>
          <div className="sm:col-span-2"><TextArea label="Notes" value={v.notes} onChange={set('notes')} /></div>
        </div>
        {res && res.appointments.length > 0 && (
          <div className="mt-3"><SelectField label="Rendez-vous associé" value={v.expected_visitor_id} onChange={set('expected_visitor_id')}>
            <option value="">— Aucun (visiteur spontané) —</option>
            {res.appointments.map((a) => <option key={a.expected_visitor_id} value={a.expected_visitor_id}>{formatDateTime(a.expected_at)} · {a.visitor} · {a.host_name ?? a.service_name}</option>)}
          </SelectField></div>)}
        {scan && <IdCardReader onClose={() => setScan(false)} onUse={({ fields, photo: blob }) => {
          setScan(false);
          setPhoto({ blob, url: URL.createObjectURL(blob) });
          setV((x) => ({ ...x, ...fields }));
        }} />}
      </Card>
      <div className="space-y-4 xl:sticky xl:top-24 xl:self-start">
        <Card title="Contrôle d’entrée" icon={<Search />}>{res ? <AlertPanel r={res} /> : <p className="text-sm text-muted">Saisissez le nom du visiteur : rendez-vous et signalements sont vérifiés automatiquement.</p>}</Card>
      </div>
    </div>
  );
}

function ExpectedList({ rows, onArrive, reload }: { rows: ExpectedVisitor[]; onArrive: (e: ExpectedVisitor) => void; reload: () => Promise<void> }) {
  const toast = useToast();
  const [absent, setAbsent] = useState<ExpectedVisitor | null>(null);
  const tone = { attendu: 'info', arrive: 'success', absent: 'warning', annule: 'neutral' } as const;
  const label = { attendu: 'Attendu', arrive: 'Arrivé', absent: 'Absent', annule: 'Annulé' };
  return (
    <Card padded={false} title="Visiteurs attendus (12 h passées → 24 h à venir)" icon={<CalendarClock />}>
      {rows.length === 0 ? <div className="p-5"><EmptyState title="Aucun visiteur attendu" /></div> : (
        <ul className="divide-y divide-border">{rows.map((e) => (
          <li key={e.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 ${e.status === 'annule' ? 'opacity-60' : ''}`}>
            <span className="tabular w-28 text-sm font-semibold">{formatDateTime(e.expected_at)}</span>
            <div className="min-w-0 flex-1"><p className="font-medium">{e.visitor_first_name} {e.visitor_last_name}</p>
              <p className="text-xs text-muted">{e.authorized_reason} · {e.host_name ?? '—'}{e.service_name && ` · ${e.service_name}`}</p></div>
            <Badge tone={tone[e.status]}>{label[e.status]}</Badge>
            {e.status === 'attendu' && <><Button size="sm" onClick={() => onArrive(e)}><LogIn /> Arrivée</Button>
              <Button size="sm" variant="secondary" onClick={() => setAbsent(e)}>Absent</Button></>}
          </li>))}</ul>)}
      {absent && <ConfirmDialog open title="Absent au rendez-vous" reason="optional" message={`${absent.visitor_last_name} ne s’est pas présenté(e). Le rendez-vous sera marqué « absent ».`}
        onClose={() => setAbsent(null)} onConfirm={async (r) => { unwrap(await supabase.rpc('security_mark_absent', { p_expected: absent.id, p_reason: r || null })); toast('success', 'Absence enregistrée'); await reload(); }} />}
    </Card>
  );
}

const OUTCOMES = [['rendu', 'Rendu'], ['partiel', 'Rendu partiellement'], ['non_rendu', 'Non rendu'], ['conteste', 'Contesté'], ['incident', 'Incident']] as const;

function VisitModal({ visitId, onClose, onChanged }: { visitId: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const { can } = useAuth();
  const toast = useToast();
  const q = useQuery(async () => {
    const [v, it] = await Promise.all([
      supabase.from('visits_registry').select('*').eq('id', visitId).maybeSingle(),
      supabase.from('visit_items').select('*').eq('visit_id', visitId).order('deposited_at'),
    ]);
    return { v: unwrap(v) as Visit | null, items: unwrap(it) as VisitItem[] };
  }, [visitId]);
  const [deposit, setDeposit] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [cancel, setCancel] = useState(false);
  const reload = async () => { await q.reload(); await onChanged(); };
  return (
    <Modal open size="lg" title="Fiche de passage" onClose={onClose}>
      <AsyncView state={q}>{({ v, items }) => !v ? <Alert tone="danger">Passage introuvable.</Alert> : (<>
        {v.match_status === 'confirme' && <div className="rounded-lg bg-red-600 p-3 font-bold text-white">ALERTE ROUGE — PERSONNE SIGNALÉE</div>}
        {v.match_status === 'a_verifier' && <Alert tone="warning" title="Correspondance à vérifier">Une décision doit être prise dans « Signalements ».</Alert>}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-3"><VisitorPhoto path={v.photo_path} className="h-24 w-20" />
          <div><p className="text-lg font-semibold">{v.first_name} {v.last_name}</p>
            {(v.birth_date || v.id_number) && <p className="text-sm">{v.birth_date && <>Né(e) le {formatDate(v.birth_date)}</>}{v.birth_date && v.id_number && ' · '}{v.id_number && <>pièce n° <span className="font-mono">{v.id_number}</span></>}</p>}
            {(v.sex || v.nationality || v.height_cm) && <p className="text-xs text-muted">{[v.sex && `Sexe ${v.sex}`, v.nationality, v.height_cm && `${v.height_cm} cm`].filter(Boolean).join(' · ')}</p>}
            <p className="text-xs text-muted">{v.ref} · <Link className="underline" to={`/securite/visiteurs/${v.visitor_id}`}>fiche visiteur</Link></p></div></div>
          <Badge tone={VISIT_STATUS[v.status].tone}>{VISIT_STATUS[v.status].label}</Badge>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm">
          <dt className="text-muted">Motif</dt><dd>{v.reason}</dd>
          <dt className="text-muted">Arrivée</dt><dd>{formatDateTime(v.arrived_at)} par {v.registered_by_name}</dd>
          {v.departed_at && <><dt className="text-muted">Sortie</dt><dd>{formatDateTime(v.departed_at)} par {v.departed_by_name}{v.exit_observations && ` — ${v.exit_observations}`}</dd></>}
          {v.organization && <><dt className="text-muted">Organisme</dt><dd>{v.organization}</dd></>}
          {v.notes && <><dt className="text-muted">Notes</dt><dd>{v.notes}</dd></>}
        </dl>
        <div>
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold">Objets consignés ({items.length})</p>
            {v.status === 'present' && can({ all: ['security.items'] }) && <Button size="sm" variant="secondary" onClick={() => setDeposit(true)}><PackagePlus /> Consigner un objet</Button>}</div>
          {items.length === 0 ? <p className="text-sm text-muted">Aucun objet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">{items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-mono text-xs">{i.receipt}</span><span className="font-medium">{i.item_type}</span><span className="text-muted">{i.description}{i.quantity > 1 && ` ×${i.quantity}`}</span>
                {i.storage_location && <span className="text-xs text-muted">· {i.storage_location}</span>}
                <span className="ml-auto"><Badge tone={ITEM_STATUS[i.status].tone}>{ITEM_STATUS[i.status].label}</Badge></span>
                {i.return_note && <p className="w-full text-xs text-muted">{i.return_note}</p>}
              </li>))}</ul>)}
        </div>
        {v.status === 'present' && <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={() => setCancel(true)}>Annuler l’entrée</Button>
          <Button onClick={() => setCheckout(true)}><DoorOpen /> Enregistrer la sortie</Button></div>}
        {deposit && <DepositModal visitId={v.id} onClose={() => setDeposit(false)} onDone={reload} />}
        {checkout && <CheckoutModal visit={v} items={items.filter((i) => i.status === 'consigne' || i.status === 'a_restituer')} onClose={() => setCheckout(false)} onDone={reload} />}
        {cancel && <ConfirmDialog open title="Annuler l’entrée" tone="danger" reason="required" message="L’entrée est conservée avec le statut « annulée »."
          onClose={() => setCancel(false)} onConfirm={async (r) => { unwrap(await supabase.rpc('security_cancel_entry', { p_visit: v.id, p_reason: r })); toast('success', 'Entrée annulée'); await reload(); }} />}
      </>)}</AsyncView>
    </Modal>
  );
}

function DepositModal({ visitId, onClose, onDone }: { visitId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ item_type: '', description: '', brand: '', quantity: '1', condition: '', storage_location: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open title="Consigner un objet" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!v.item_type.trim() || !v.description.trim() || !(Number(v.quantity) >= 1)} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('security_deposit_item', { p_visit: visitId, p_data: { ...v, quantity: Number(v.quantity) } })); toast('success', 'Objet consigné'); await onDone(); onClose(); }
        catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Consigner</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Type" required placeholder="Arme, téléphone, sac…" value={v.item_type} onChange={set('item_type')} />
        <TextField label="Quantité" inputMode="numeric" value={v.quantity} onChange={set('quantity')} />
        <div className="sm:col-span-2"><TextField label="Description" required value={v.description} onChange={set('description')} /></div>
        <TextField label="Marque / référence" value={v.brand} onChange={set('brand')} />
        <TextField label="État apparent" value={v.condition} onChange={set('condition')} />
        <TextField label="Emplacement de stockage" value={v.storage_location} onChange={set('storage_location')} />
        <TextField label="Notes" value={v.notes} onChange={set('notes')} />
      </div>
      <p className="text-xs text-muted">Un reçu (référence de dépôt) est attribué automatiquement.</p>
    </Modal>
  );
}

function CheckoutModal({ visit, items, onClose, onDone }: { visit: Visit; items: VisitItem[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [obs, setObs] = useState('');
  const [out, setOut] = useState<Record<string, { outcome: string; reason: string }>>({});
  const [busy, setBusy] = useState(false);
  const missing = useMemo(() => items.filter((i) => !out[i.id]?.outcome || (out[i.id]!.outcome !== 'rendu' && !out[i.id]!.reason.trim())), [items, out]);
  return (
    <Modal open size="lg" title={`Sortie de ${visit.first_name ?? ''} ${visit.last_name}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={missing.length > 0} onClick={async () => {
        setBusy(true);
        try {
          const r = unwrap(await supabase.rpc('security_checkout', { p_visit: visit.id, p_observations: obs,
            p_items: items.map((i) => ({ item_id: i.id, outcome: out[i.id]!.outcome, reason: out[i.id]!.reason })) })) as { incidents: string[] };
          toast('success', r.incidents.length ? `Sortie enregistrée — ${r.incidents.length} incident(s) créé(s)` : 'Sortie enregistrée'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Valider la sortie</Button></>}>
      {items.length > 0 ? <>
        <Alert tone="info">Indiquez la restitution de chaque objet. Un objet non rendu exige un motif et crée un incident.</Alert>
        <ul className="space-y-3">{items.map((i) => (
          <li key={i.id} className="rounded-lg border border-border p-3">
            <p className="text-sm"><span className="font-mono text-xs">{i.receipt}</span> · <strong>{i.item_type}</strong> — {i.description}{i.quantity > 1 && ` ×${i.quantity}`}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{OUTCOMES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setOut({ ...out, [i.id]: { outcome: k, reason: out[i.id]?.reason ?? '' } })}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${out[i.id]?.outcome === k ? (k === 'rendu' ? 'bg-success text-white ring-success' : 'bg-danger text-white ring-danger') : 'ring-border hover:bg-surface-2'}`}>{l}</button>))}</div>
            {out[i.id] && out[i.id]!.outcome !== 'rendu' && (
              <input aria-label={`Motif pour ${i.receipt}`} className="field-input mt-2" placeholder="Motif (obligatoire)" value={out[i.id]!.reason}
                onChange={(e) => setOut({ ...out, [i.id]: { ...out[i.id]!, reason: e.target.value } })} />)}
          </li>))}</ul>
        {missing.length > 0 && <p className="text-sm text-warning">{missing.length} objet(s) sans statut ou sans motif : la sortie ne peut pas être clôturée.</p>}
      </> : <p className="text-sm text-muted">Aucun objet consigné.</p>}
      <TextArea label="Observations" value={obs} onChange={(e) => setObs(e.target.value)} />
    </Modal>
  );
}
