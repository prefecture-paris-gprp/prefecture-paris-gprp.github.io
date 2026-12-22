import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Archive, CheckCircle2, ClipboardList, FileText, Megaphone, MessageSquare, Pencil, Plus, Power, RotateCcw, ScrollText, Send, Siren, Trash2, Upload, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import {
  DOC_CAT, MOB, typeLabel, groupAccounts, PRIORITY, PRIORITY_ORDER, isLate, type Priority, loadDispositif, repName, subscribeDispositif, type CrisisDoc, type CrisisMessage, type CrisisService, type DispositifData, type Fiche,
  type FicheOverview, type Mission,
} from './api';
import {
  ActiveBanner, Communications, DispositifFiche, DocList, FicheSummary, Info, JournalList, LevelBadge, MessageModal, MissionCard, Prose, RapportList, SituationGrid, Tabs, TypeBadge,
  isoToLocal, localToIso,
} from './components';
import { DispositifModal } from './DispositifForm';
import { OperationTab } from './operation/OperationTab';
import { bilanText, type OpBilan } from './operation/model';

type Tab = 'operation' | 'situation' | 'carte' | 'services' | 'consignes' | 'communication' | 'rapports' | 'documents' | 'journal';
const CarteTab = lazy(() => import('./map/CarteTab'));

/** Pilotage d'un dispositif par la Préfecture. */
export function DispositifPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const manage = can({ all: ['crise.manage'] });
  const [params, setParams] = useSearchParams();
  const tab = (params.get('onglet') ?? 'situation') as Tab;
  const q = useQuery(async () => {
    const data = await loadDispositif(id);
    const ids = data.services.map((s) => s.account_id);
    const [f, all] = await Promise.all([
      ids.length ? supabase.from('crise_fiches').select('*').in('account_id', ids) : Promise.resolve({ data: [], error: null }),
      supabase.rpc('crise_fiches_overview'),
    ]);
    const fiches = new Map(((unwrap(f) ?? []) as (Fiche & { account_id: string })[]).map((x) => [x.account_id, x as Fiche]));
    return { ...data, fiches, all: unwrap(all) as FicheOverview[] };
  }, [id]);
  useEffect(() => subscribeDispositif(id, () => void q.reload()), [id, q.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AsyncView state={q}>{(data) => !data.d ? <EmptyState title="Dispositif introuvable" /> : (
      <Content data={data as Loaded} manage={manage} tab={tab} setTab={(t) => setParams({ onglet: t })} reload={q.reload} />
    )}</AsyncView>
  );
}

type Loaded = DispositifData & { d: NonNullable<DispositifData['d']>; fiches: Map<string, Fiche>; all: FicheOverview[] };

function Content({ data, manage, tab, setTab, reload }: { data: Loaded; manage: boolean; tab: Tab; setTab: (t: Tab) => void; reload: () => Promise<void> }) {
  const { d, services, missions, rapports, messages, docs, journal } = data;
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [activate, setActivate] = useState(false);
  const [close, setClose] = useState(false);
  const [reactivate, setReactivate] = useState(false);
  const [bilan, setBilan] = useState(false);
  const [msg, setMsg] = useState<'annonce' | 'message' | null>(null);
  const [msgTo, setMsgTo] = useState<string | undefined>();
  const [detail, setDetail] = useState<CrisisService | null>(null);
  const name = (aid: string) => services.find((s) => s.account_id === aid)?.account_name ?? data.all.find((a) => a.account_id === aid)?.name ?? '—';
  const pending = messages.filter((m) => m.kind === 'demande' && m.status === 'attente');
  const open = d.status !== 'cloture';
  const live = d.status === 'actif';
  const reloadNow = () => void reload();
  async function closeDemande(m: CrisisMessage) {
    const { error } = await supabase.rpc('crise_demande_close', { p_id: m.id });
    if (error) toast('danger', errorMessage(error)); else reloadNow();
  }
  const tabs: { id: Tab; label: string; count?: number; alert?: boolean }[] = [
    { id: 'situation', label: 'Tableau de situation' }, { id: 'carte', label: 'Carte' }, { id: 'services', label: 'Services et missions', count: services.length },
    { id: 'consignes', label: 'Fiche et consignes' }, { id: 'communication', label: 'Communication', count: pending.length, alert: true },
    { id: 'rapports', label: 'Comptes rendus', count: rapports.length }, { id: 'documents', label: 'Documents', count: docs.length }, { id: 'journal', label: 'Journal' },
  ];
  if (d.type === 'OPERATION') tabs.splice(1, 0, { id: 'operation', label: 'Opération' });
  return (
    <>
      <PageHeader eyebrow={`${typeLabel(d.type)} · ${d.ref}`} title={d.name} subtitle={<Link className="underline" to="/crise">← Gestion des crises</Link>}
        actions={manage && <>
          {open && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil /> Modifier</Button>}
          {d.status === 'preparation' && <Button variant="danger" onClick={() => setActivate(true)}><Siren /> ACTIVER LE DISPOSITIF</Button>}
          {live && <Button variant="secondary" onClick={() => setMsg('annonce')}><Megaphone /> Annonce</Button>}
          {open && <Button variant="secondary" onClick={() => setClose(true)}><Power /> Clôturer le dispositif</Button>}
          {d.status === 'cloture' && <Button variant="secondary" onClick={() => setBilan(true)}><ClipboardList /> Bilan final</Button>}
          {d.status === 'cloture' && <Button variant="secondary" onClick={() => setReactivate(true)}><RotateCcw /> Réactiver</Button>}
        </>} />
      <ActiveBanner d={d}>
        <div className="flex flex-wrap gap-2">
          <Badge tone="info">{services.filter((s) => s.mob_status === 'mobilise' || s.mob_status === 'partiel').length}/{services.length} service(s) mobilisé(s)</Badge>
          {services.some((s) => !s.ack_at) && <Badge tone="warning">{services.filter((s) => !s.ack_at).length} sans accusé de réception</Badge>}
          {pending.length > 0 && <Badge tone="danger">{pending.length} demande(s) en attente</Badge>}
          {missions.some(isLate) && <Badge tone="warning">{missions.filter(isLate).length} mission(s) en retard</Badge>}
        </div>
      </ActiveBanner>
      {d.status === 'preparation' && <div className="mb-5"><Alert tone="info" title="Dispositif en préparation">
        Les services ne voient rien tant que le dispositif n’est pas activé. Sélectionnez les services, attribuez les missions, puis activez.</Alert></div>}
      {d.status === 'cloture' && <div className="mb-5"><Alert tone="success" title="Dispositif clôturé et archivé">
        Clôturé le {formatDateTime(d.closed_at)} : {d.close_reason}. Les informations restent consultables.</Alert></div>}
      <Card className="mb-6"><SituationGrid d={d} /></Card>
      <Tabs<Tab> tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'operation' && d.type === 'OPERATION' && <OperationTab d={d} account={null} manage={manage && open} canAct={manage && live}
        services={services.map((s) => ({ account_id: s.account_id, account_name: s.account_name }))} />}
      {tab === 'situation' && <SituationTab data={data} onOpen={setDetail} />}
      {tab === 'carte' && <Suspense fallback={<p className="text-sm text-muted">Chargement de la carte…</p>}><CarteTab d={d} editable={manage && open} /></Suspense>}
      {tab === 'services' && <ServicesTab data={data} manage={manage && open} reload={reloadNow} />}
      {tab === 'consignes' && (
        <div className="space-y-6">
          <Card title="Fiche du dispositif" icon={<ClipboardList />} description="Scénario, localisation, déclenchement et paramètres propres au risque."
            actions={manage && open && <Button size="sm" variant="secondary" onClick={() => setEdit(true)}><Pencil /> Modifier</Button>}>
            <DispositifFiche d={d} />
          </Card>
          <Card title="Consignes générales" icon={<ScrollText />} description="Applicables à tous les services engagés." actions={manage && open && <Button size="sm" variant="secondary" onClick={() => setEdit(true)}><Pencil /> Modifier</Button>}>
            <Prose text={d.consignes} empty="Aucune consigne générale." />
          </Card>
          <Card title="Situation" icon={<ClipboardList />}><div className="space-y-4">
            <Info label="Description de la situation"><Prose text={d.situation} /></Info>
            <Info label="Observations générales"><Prose text={d.observations} /></Info>
          </div></Card>
          {d.status === 'cloture' && <Card title="Clôture et bilan final" icon={<Archive />}><div className="space-y-4">
            <Info label="Observations finales"><Prose text={d.close_observations} /></Info>
            <Info label="Bilan final"><Prose text={d.bilan} empty="Bilan non renseigné." /></Info>
          </div></Card>}
        </div>)}
      {tab === 'communication' && (
        <Card title="Centre de communication de crise" icon={<MessageSquare />} actions={manage && live && <>
          <Button size="sm" onClick={() => setMsg('annonce')}><Megaphone /> Annonce</Button>
          <Button size="sm" variant="secondary" onClick={() => { setMsgTo(undefined); setMsg('message'); }}><Send /> Message à un service</Button>
        </>}>
          <Communications dispositifId={d.id} messages={messages} side="prefecture" canWrite={manage && live} accountName={name} onSent={reloadNow} onCloseDemande={(m) => void closeDemande(m)} />
        </Card>)}
      {tab === 'rapports' && <Card title="Comptes rendus de situation" icon={<ClipboardList />}><RapportList rapports={rapports} showService /></Card>}
      {tab === 'documents' && <DocumentsTab data={data} manage={manage && open} name={name} reload={reloadNow} />}
      {tab === 'journal' && <Card title="Journal chronologique" icon={<ScrollText />} description="Non modifiable."><JournalList entries={journal} /></Card>}

      {edit && <DispositifModal d={d} onClose={() => setEdit(false)} onSaved={reloadNow} />}
      {msg && <MessageModal dispositifId={d.id} kind={msg} accountId={msgTo} accounts={services.map((s) => ({ id: s.account_id, name: s.account_name }))}
        onClose={() => setMsg(null)} onDone={reloadNow} />}
      {activate && <ActivateModal data={data} onClose={() => setActivate(false)} onDone={reloadNow} />}
      {close && <CloseModal id={d.id} operation={d.type === 'OPERATION'} onClose={() => setClose(false)} onDone={reloadNow} />}
      <ConfirmDialog open={reactivate} title="Réactiver le dispositif" tone="danger" reason="required" confirmLabel="Réactiver"
        message="Le dispositif redevient actif ; les services engagés sont de nouveau prévenus. L’opération est tracée au journal."
        onClose={() => setReactivate(false)} onConfirm={async (reason) => {
          const { error } = await supabase.rpc('crise_reactivate', { p_id: d.id, p_reason: reason });
          if (error) throw error; toast('success', 'Dispositif réactivé'); reloadNow();
        }} />
      {bilan && <BilanModal id={d.id} initial={d.bilan ?? ''} onClose={() => setBilan(false)} onDone={reloadNow} />}
      {detail && <ServiceDetail data={data} s={detail} manage={manage && live} onClose={() => setDetail(null)}
        onMessage={() => { setMsgTo(detail.account_id); setDetail(null); setMsg('message'); }} reload={reloadNow} />}
    </>
  );
}

function progress(ms: Mission[]) {
  const done = ms.filter((m) => m.status === 'terminee').length;
  return { done, total: ms.length, pct: ms.length ? Math.round((done / ms.length) * 100) : 0 };
}

function SituationTab({ data, onOpen }: { data: Loaded; onOpen: (s: CrisisService) => void }) {
  const { services, missions, rapports, messages, fiches } = data;
  if (services.length === 0) return <EmptyState title="Aucun service engagé">Sélectionnez les services dans « Services et missions ».</EmptyState>;
  return (
    <Card title="Services engagés" icon={<Users />} padded={false} description="Cliquez sur un service pour ouvrir sa fiche détaillée dans le dispositif.">
      <DataTable rows={services} rowKey={(s) => s.id} onRowClick={onOpen} pageSize={50}
        rowClassName={(s) => (messages.some((m) => m.account_id === s.account_id && m.kind === 'demande' && m.status === 'attente') || missions.some((m) => m.account_id === s.account_id && (m.status === 'bloquee' || m.status === 'intervention'))
          ? 'border-l-4 border-l-red-600' : !s.ack_at && data.d.status === 'actif' ? 'border-l-4 border-l-amber-500' : '')}
        columns={[
          { key: 'svc', header: 'Service', value: (s) => s.account_name, sortable: true, render: (s) => <span className="font-medium">{s.account_name}</span> },
          { key: 'rep', header: 'Représentant', value: (s) => repName(fiches.get(s.account_id) ?? s.fiche_snapshot), render: (s) => repName(fiches.get(s.account_id) ?? s.fiche_snapshot) ?? <Badge tone="warning">Non désigné</Badge> },
          { key: 'tel', header: 'Contact', render: (s) => (fiches.get(s.account_id) ?? s.fiche_snapshot)?.rep_phone ?? '—' },
          { key: 'mob', header: 'Mobilisation', value: (s) => s.mob_status, sortable: true, render: (s) => <div className="flex flex-col items-start gap-1">
            <Badge tone={MOB[s.mob_status].tone}>{MOB[s.mob_status].label}</Badge>
            {s.ack_at ? <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3 w-3" /> Reçu</span> : <span className="text-xs text-warning">Pas d’accusé de réception</span>}</div> },
          { key: 'eff', header: 'Effectifs', value: (s) => s.staff_mobilized ?? -1, sortable: true,
            render: (s) => s.staff_mobilized != null ? `${s.staff_mobilized}${s.staff_theoretical != null ? ` / ${s.staff_theoretical}` : ''}` : '—' },
          { key: 'mis', header: 'Missions', value: (s) => missions.filter((m) => m.account_id === s.account_id).length, render: (s) => missions.filter((m) => m.account_id === s.account_id).length },
          { key: 'av', header: 'Avancement', render: (s) => { const p = progress(missions.filter((m) => m.account_id === s.account_id)); return p.total === 0 ? '—' : (
            <div className="w-28"><div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${p.pct}%` }} /></div>
              <p className="mt-0.5 text-xs text-muted">{p.done}/{p.total} terminée(s)</p></div>); } },
          { key: 'cr', header: 'Dernier rapport', render: (s) => formatDateTime(rapports.find((r) => r.account_id === s.account_id)?.created_at) },
          { key: 'al', header: 'Alertes', render: (s) => {
            const dem = messages.filter((m) => m.account_id === s.account_id && m.kind === 'demande' && m.status === 'attente').length;
            const ms = missions.filter((m) => m.account_id === s.account_id);
            const blocked = ms.filter((m) => m.status === 'bloquee' || m.status === 'intervention').length;
            const late = ms.filter(isLate).length;
            return <div className="flex flex-wrap gap-1">
              {dem > 0 && <Badge tone="danger">{dem} demande(s)</Badge>}{blocked > 0 && <Badge tone="danger">{blocked} bloquée(s)</Badge>}
              {late > 0 && <Badge tone="warning">{late} en retard</Badge>}{s.difficulties && <Badge tone="warning">Difficultés</Badge>}
              {!dem && !blocked && !late && !s.difficulties && <span className="text-xs text-muted">—</span>}</div>; } },
        ]} />
    </Card>
  );
}

function ServiceDetail({ data, s, manage, onClose, onMessage, reload }: { data: Loaded; s: CrisisService; manage: boolean; onClose: () => void; onMessage: () => void; reload: () => void }) {
  const fiche = data.fiches.get(s.account_id) ?? s.fiche_snapshot;
  const ms = data.missions.filter((m) => m.account_id === s.account_id);
  return (
    <Modal open size="lg" title={s.account_name} onClose={onClose} footer={manage && <Button onClick={onMessage}><Send /> Envoyer un message</Button>}>
      <section><h3 className="mb-2 text-sm font-semibold">Représentants et moyens déclarés</h3><FicheSummary fiche={fiche} compact /></section>
      <section className="rounded-lg border border-border p-3">
        <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">Mobilisation <Badge tone={MOB[s.mob_status].tone}>{MOB[s.mob_status].label}</Badge></h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Info label="Accusé de réception">{s.ack_at ? `${formatDateTime(s.ack_at)} (${s.ack_by_name})` : 'Non'}</Info>
          <Info label="Effectif théorique">{s.staff_theoretical ?? '—'}</Info>
          <Info label="Effectif mobilisé">{s.staff_mobilized ?? '—'}</Info>
          <Info label="Véhicules disponibles">{s.vehicles ?? '—'}</Info>
          <Info label="Délai de mobilisation">{s.delay}</Info>
          <div className="col-span-2 sm:col-span-3"><Info label="Déclarée">{s.declared_at ? `${formatDateTime(s.declared_at)} par ${s.declared_by_name}` : 'Pas encore'}</Info></div>
        </dl>
        {(s.means_available || s.means_unavailable || s.difficulties || s.mob_notes) && <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {s.means_available && <Info label="Moyens disponibles"><span className="whitespace-pre-wrap">{s.means_available}</span></Info>}
          {s.means_unavailable && <Info label="Moyens indisponibles"><span className="whitespace-pre-wrap">{s.means_unavailable}</span></Info>}
          {s.difficulties && <Info label="Difficultés"><span className="whitespace-pre-wrap">{s.difficulties}</span></Info>}
          {s.mob_notes && <Info label="Observations"><span className="whitespace-pre-wrap">{s.mob_notes}</span></Info>}
        </dl>}
      </section>
      {s.instructions && <section><h3 className="mb-1 text-sm font-semibold">Consignes particulières</h3><Prose text={s.instructions} /></section>}
      <section><h3 className="mb-2 text-sm font-semibold">Missions ({ms.length})</h3>
        {ms.length === 0 ? <p className="text-sm text-muted">Aucune mission.</p> : <div className="space-y-3">{ms.map((m) => (
          <MissionCard key={m.id} m={m} docs={data.docs.filter((x) => x.mission_id === m.id)} canUpdate={manage} onChanged={reload} />))}</div>}
      </section>
      <section><h3 className="mb-2 text-sm font-semibold">Comptes rendus</h3><RapportList rapports={data.rapports.filter((r) => r.account_id === s.account_id)} /></section>
    </Modal>
  );
}

function ServicesTab({ data, manage, reload }: { data: Loaded; manage: boolean; reload: () => void }) {
  const { d, services, missions, docs, all, fiches } = data;
  const toast = useToast();
  const [selecting, setSelecting] = useState(false);
  const [mission, setMission] = useState<{ m?: Mission; account: string } | null>(null);
  const [instr, setInstr] = useState<CrisisService | null>(null);
  const [remove, setRemove] = useState<Mission | null>(null);
  return (
    <div className="space-y-6">
      {manage && <div className="flex justify-end"><Button onClick={() => setSelecting(true)}><Users /> Sélectionner les services</Button></div>}
      {services.length === 0 && <EmptyState title="Aucun service sélectionné" icon={<Users />}>Sélectionnez les services concernés par le dispositif.</EmptyState>}
      {services.map((s) => {
        const ms = missions.filter((m) => m.account_id === s.account_id).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
        return (
          <Card key={s.id} title={s.account_name} icon={<Users />}
            description={`${ms.length} mission(s) · ajouté le ${formatDateTime(s.added_at)}`}
            actions={manage && <>
              <Button size="sm" variant="secondary" onClick={() => setInstr(s)}><Pencil /> Consignes particulières</Button>
              <Button size="sm" onClick={() => setMission({ account: s.account_id })}><Plus /> Mission</Button>
            </>}>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="space-y-4">
                <FicheSummary fiche={fiches.get(s.account_id) ?? s.fiche_snapshot} compact />
                <Info label="Consignes permanentes du service"><Prose text={(fiches.get(s.account_id) ?? s.fiche_snapshot)?.consignes} /></Info>
              </div>
              <div className="space-y-3">
                <Info label="Consignes particulières de la Préfecture"><Prose text={s.instructions} empty="Aucune consigne particulière." /></Info>
                {ms.length === 0 ? <p className="text-sm text-muted">Aucune mission attribuée.</p> : ms.map((m) => (
                  <MissionCard key={m.id} m={m} docs={docs.filter((x) => x.mission_id === m.id)} canUpdate={manage && d.status === 'actif'} onChanged={reload}
                    rapports={data.rapports.filter((r) => r.mission_id === m.id)}
                    actions={manage && <>
                      <Button size="sm" variant="ghost" onClick={() => setMission({ m, account: s.account_id })}><Pencil /> Modifier</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemove(m)}><Trash2 /> Retirer</Button>
                    </>} />))}
              </div>
            </div>
          </Card>);
      })}
      {selecting && <SelectServicesModal d={d.id} all={all} current={services.map((s) => s.account_id)} live={d.status === 'actif'} onClose={() => setSelecting(false)} onDone={reload} />}
      {mission && <MissionModal dispositif={d.id} account={mission.account} m={mission.m} name={services.find((s) => s.account_id === mission.account)?.account_name ?? ''}
        onClose={() => setMission(null)} onDone={reload} />}
      {instr && <InstructionsModal dispositif={d.id} s={instr} onClose={() => setInstr(null)} onDone={reload} />}
      <ConfirmDialog open={!!remove} title="Retirer la mission" tone="danger" reason="optional" confirmLabel="Retirer"
        message={<>La mission « {remove?.title} » ne sera plus visible par le service. Le retrait est tracé au journal.</>}
        onClose={() => setRemove(null)} onConfirm={async (reason) => {
          const { error } = await supabase.rpc('crise_mission_remove', { p_id: remove!.id, p_reason: reason || null });
          if (error) throw error; toast('success', 'Mission retirée'); reload();
        }} />
    </div>
  );
}

function SelectServicesModal({ d, all, current, live, onClose, onDone }: { d: string; all: FicheOverview[]; current: string[]; live: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [sel, setSel] = useState<Set<string>>(new Set(current));
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const removed = current.filter((c) => !sel.has(c)).length;
  return (
    <Modal open size="lg" title="Services concernés" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_services_set', { p_dispositif: d, p_accounts: [...sel] });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Services enregistrés'); onDone(); onClose(); }
      }}>Enregistrer ({sel.size})</Button>
    </>}>
      {live && <Alert tone="warning">Le dispositif est actif : les services ajoutés sont prévenus immédiatement, les services retirés perdent l’accès.</Alert>}
      {removed > 0 && <Alert tone="warning">{removed} service(s) seront retirés du dispositif.</Alert>}
      <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => setSel(new Set(all.map((a) => a.account_id)))}>Tout sélectionner</Button>
        <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Tout désélectionner</Button></div>
      <div className="space-y-3">{groupAccounts(all).map((g) => (
        <div key={g.label}>
          <p className="mb-1 text-sm font-semibold">{g.label}</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {g.items.map((a) => (
              <li key={a.account_id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-2">
                  <input type="checkbox" className="mt-1" checked={sel.has(a.account_id)} onChange={() => toggle(a.account_id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{a.name}</span>
                    <span className="block text-xs text-muted">{a.fiche ? `${repName(a.fiche)} · ${a.fiche.rep_phone} · effectif ${a.fiche.staff_total ?? '—'}` : 'Fiche de préparation non renseignée'}</span>
                  </span>
                </label>
              </li>))}
          </ul>
        </div>))}</div>
    </Modal>
  );
}

function MissionModal({ dispositif, account, m, name, onClose, onDone }: { dispositif: string; account: string; m?: Mission; name: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: m?.title ?? '', description: m?.description ?? '', objective: m?.objective ?? '', instructions: m?.instructions ?? '',
    responsible: m?.responsible ?? '', due_at: isoToLocal(m?.due_at), info: m?.info ?? '', priority: (m?.priority ?? 'normale') as Priority,
    due_minutes: m?.due_minutes?.toString() ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open size="lg" title={`${m ? 'Modifier la mission' : 'Nouvelle mission'} — ${name}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={f.title.trim().length < 3} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_mission_save', { p_id: m?.id ?? null, p_dispositif: dispositif, p_account: account, p: { ...f, due_at: localToIso(f.due_at) } });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', m ? 'Mission modifiée' : 'Mission attribuée'); onDone(); onClose(); }
      }}>Enregistrer</Button>
    </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Mission attribuée (intitulé)" required value={f.title} onChange={set('title')} maxLength={160} /></div>
        <div className="sm:col-span-2"><TextArea label="Description" value={f.description} onChange={set('description')} maxLength={6000} /></div>
        <TextArea label="Objectif attendu" value={f.objective} onChange={set('objective')} maxLength={3000} />
        <TextArea label="Consignes particulières" value={f.instructions} onChange={set('instructions')} maxLength={6000} />
        <TextField label="Responsable de la mission" value={f.responsible} onChange={set('responsible')} maxLength={160} />
        <SelectField label="Priorité" value={f.priority} onChange={set('priority')}>
          {(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}
        </SelectField>
        <TextField label="Délai ou échéance" type="datetime-local" value={f.due_at} onChange={set('due_at')} />
        <TextField label="Ou échéance relative (minutes après l’activation)" inputMode="numeric" value={f.due_minutes} maxLength={5}
          onChange={(e) => setF((x) => ({ ...x, due_minutes: e.target.value.replace(/\D/g, '') }))} hint="Utilisée si aucune date n’est fixée." />
        <div className="sm:col-span-2"><TextArea label="Informations complémentaires" value={f.info} onChange={set('info')} maxLength={4000} /></div>
      </div>
      <p className="text-xs text-muted">Les documents de la mission se joignent depuis l’onglet « Documents ».</p>
    </Modal>
  );
}

function InstructionsModal({ dispositif, s, onClose, onDone }: { dispositif: string; s: CrisisService; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(s.instructions ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={`Consignes particulières — ${s.account_name}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_service_instructions', { p_dispositif: dispositif, p_account: s.account_id, p_text: text });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Consignes enregistrées'); onDone(); onClose(); }
      }}>Enregistrer</Button>
    </>}>
      <TextArea label="Consignes pour ce service" rows={8} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} />
    </Modal>
  );
}

function ActivateModal({ data, onClose, onDone }: { data: Loaded; onClose: () => void; onDone: () => void }) {
  const { d, services, missions, fiches } = data;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Modal open size="lg" title="Activer le dispositif" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button variant="danger" loading={busy} disabled={services.length === 0} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_activate', { p_id: d.id });
        if (error) { setBusy(false); toast('danger', errorMessage(error)); return; }
        toast('success', 'Dispositif activé : les services engagés sont prévenus'); onDone(); onClose();
      }}><Siren /> Confirmer l’activation</Button>
    </>}>
      <Alert tone="warning" title="Récapitulatif avant activation">À la confirmation, l’onglet ORSEC / NOVI apparaît chez les services sélectionnés et ils sont notifiés (site et Discord).</Alert>
      <dl className="grid gap-3 sm:grid-cols-2">
        <Info label="Dispositif">{d.name}</Info>
        <Info label="Type"><TypeBadge type={d.type} /></Info>
        <Info label="Niveau"><LevelBadge level={d.level === 'veille' || d.level === 'pre_alerte' || d.level === 'levee' ? 'activation' : d.level} /></Info>
        <Info label="Zone">{d.zone}</Info>
      </dl>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Services concernés et représentants ({services.length})</h3>
        {services.length === 0 ? <Alert tone="danger">Aucun service sélectionné.</Alert> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">{services.map((s) => {
            const f = fiches.get(s.account_id);
            const n = missions.filter((m) => m.account_id === s.account_id).length;
            return <li key={s.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span className="font-medium">{s.account_name}</span>
              <span className="text-muted">{f ? `${repName(f)} · ${f.rep_phone}` : <span className="text-warning">Représentant non désigné</span>} · {n} mission(s)</span></li>;
          })}</ul>)}
      </section>
      <section><h3 className="mb-1 text-sm font-semibold">Consignes générales</h3><div className="max-h-40 overflow-y-auto rounded-lg bg-surface-2 p-3"><Prose text={d.consignes} empty="Aucune consigne générale." /></div></section>
      <section><h3 className="mb-1 text-sm font-semibold">Missions attribuées ({missions.length})</h3>
        <ul className="list-inside list-disc text-sm">{missions.map((m) => <li key={m.id}>{m.title} — <span className="text-muted">{services.find((s) => s.account_id === m.account_id)?.account_name}</span></li>)}</ul>
      </section>
    </Modal>
  );
}

function CloseModal({ id, operation, onClose, onDone }: { id: string; operation?: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ reason: '', at: isoToLocal(new Date().toISOString()), authority: '', observations: '', bilan: '' });
  // Opération : bilan chiffré proposé à partir des résultats saisis.
  useEffect(() => {
    if (!operation) return;
    void supabase.rpc('crise_op_bilan', { p_dispositif: id }).then(({ data }) => {
      if (data) setF((x) => (x.bilan ? x : { ...x, bilan: bilanText(data as OpBilan) }));
    });
  }, [id, operation]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open size="lg" title="Clôturer le dispositif" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button variant="danger" loading={busy} disabled={!f.reason.trim() || !f.authority.trim()} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_close', { p_id: id, p_reason: f.reason, p_closed_at: localToIso(f.at), p_authority: f.authority,
          p_observations: f.observations || null, p_bilan: f.bilan || null });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Dispositif clôturé et archivé'); onDone(); onClose(); }
      }}><Power /> Clôturer</Button>
    </>}>
      <Alert tone="warning">L’onglet disparaît chez les services, qui ne peuvent plus envoyer de comptes rendus ni modifier les missions. Tout reste consultable.</Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextArea label="Motif de clôture" required value={f.reason} onChange={set('reason')} maxLength={2000} /></div>
        <TextField label="Date et heure" type="datetime-local" value={f.at} onChange={set('at')} />
        <TextField label="Autorité ayant décidé la clôture" required value={f.authority} onChange={set('authority')} maxLength={160} />
        <div className="sm:col-span-2"><TextArea label="Observations finales" value={f.observations} onChange={set('observations')} maxLength={6000} /></div>
        <div className="sm:col-span-2"><TextArea label="Bilan final (facultatif, modifiable ensuite)" rows={5} value={f.bilan} onChange={set('bilan')} maxLength={20000} /></div>
      </div>
    </Modal>
  );
}

function BilanModal({ id, initial, onClose, onDone }: { id: string; initial: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open size="lg" title="Bilan final" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_bilan_save', { p_id: id, p_bilan: text });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Bilan enregistré'); onDone(); onClose(); }
      }}>Enregistrer</Button>
    </>}>
      <TextArea label="Bilan final du dispositif" rows={12} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} />
    </Modal>
  );
}

function DocumentsTab({ data, manage, name, reload }: { data: Loaded; manage: boolean; name: (id: string) => string; reload: () => void }) {
  const { d, services, missions, docs } = data;
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ name: '', category: 'arrete', scope: 'tous', mission: '' });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<CrisisDoc | null>(null);
  const missionName = useMemo(() => new Map(missions.map((m) => [m.id, m.title])), [missions]);
  async function upload() {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { toast('danger', 'Fichier trop volumineux (15 Mo au plus)'); return; }
    setBusy(true);
    try {
      const safe = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-120) || 'fichier';
      const path = `${d.id}/${crypto.randomUUID()}/${safe}`;
      const up = await supabase.storage.from('crise').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (up.error) throw up.error;
      const { error } = await supabase.rpc('crise_document_add', { p_dispositif: d.id, p_mission: f.scope === 'mission' ? f.mission || null : null,
        p_name: (f.name.trim() || file.name).slice(0, 160), p_category: f.category, p_path: path, p_size: file.size, p_mime: file.type || null,
        p_accounts: f.scope === 'services' ? [...sel] : null });
      if (error) throw error;
      toast('success', 'Document joint'); setFile(null); setF({ ...f, name: '' }); reload();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-6">
      {manage && (
        <Card title="Joindre un document" icon={<Upload />} description="Arrêtés, notes de service, instructions, cartographies, annexes… 15 Mo au plus.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="field-label" htmlFor="crise-file">Fichier</label>
              <input id="crise-file" type="file" className="field-input" onChange={(e) => { const x = e.target.files?.[0] ?? null; setFile(x); if (x && !f.name) setF({ ...f, name: x.name.replace(/\.[^.]+$/, '') }); }} /></div>
            <TextField label="Intitulé" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} />
            <SelectField label="Catégorie" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {Object.entries(DOC_CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectField>
            <SelectField label="Services autorisés à le consulter" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
              <option value="tous">Tous les services engagés</option><option value="services">Services choisis</option><option value="mission">Joint à une mission</option>
            </SelectField>
            {f.scope === 'services' && <div className="sm:col-span-2 flex flex-wrap gap-3">{services.map((s) => (
              <label key={s.account_id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.has(s.account_id)}
                onChange={() => setSel((x) => { const n = new Set(x); if (n.has(s.account_id)) n.delete(s.account_id); else n.add(s.account_id); return n; })} />{s.account_name}</label>))}</div>}
            {f.scope === 'mission' && <SelectField label="Mission" value={f.mission} onChange={(e) => setF({ ...f, mission: e.target.value })}>
              <option value="">— Choisir —</option>{missions.map((m) => <option key={m.id} value={m.id}>{m.title} ({name(m.account_id)})</option>)}
            </SelectField>}
          </div>
          <div className="mt-4"><Button loading={busy} disabled={!file || (f.scope === 'services' && sel.size === 0) || (f.scope === 'mission' && !f.mission)} onClick={() => void upload()}><Upload /> Joindre</Button></div>
        </Card>)}
      <Card title="Documents du dispositif" icon={<FileText />}>
        <DocList docs={docs} accountName={name} onRemove={manage ? setRemove : undefined} />
        {docs.some((x) => x.mission_id) && <p className="mt-2 text-xs text-muted">Documents de mission : {docs.filter((x) => x.mission_id).map((x) => `${x.name} → ${missionName.get(x.mission_id!) ?? 'mission retirée'}`).join(' · ')}</p>}
      </Card>
      <ConfirmDialog open={!!remove} title="Retirer le document" tone="danger" confirmLabel="Retirer" message={<>« {remove?.name} » ne sera plus visible par les services.</>}
        onClose={() => setRemove(null)} onConfirm={async () => {
          const { error } = await supabase.rpc('crise_document_remove', { p_id: remove!.id });
          if (error) throw error; reload();
        }} />
    </div>
  );
}
