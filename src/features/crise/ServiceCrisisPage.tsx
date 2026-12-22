import { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardList, FileText, HandHelping, MessageSquare, ScrollText, Send, ShieldAlert, Siren, UserRound, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { MOB, SITUATION, loadDispositif, typeLabel, type Mission, subscribeDispositif, type CrisisService, type FicheDetail, type MobStatus, type MyDispositif, type Situation } from './api';
import { OperationTab } from './operation/OperationTab';
import {
  ActiveBanner, Communications, DispositifFiche, DocList, FicheSummary, Info, JournalList, LevelBadge, MessageModal, MissionCard, Prose, RapportList, SituationGrid, StatusBadge, Tabs, TypeBadge,
} from './components';

const CarteTab = lazy(() => import('./map/CarteTab'));
type Tab = 'operation' | 'situation' | 'carte' | 'missions' | 'mobilisation' | 'rapports' | 'communication' | 'documents' | 'journal';

/** Onglet ORSEC / NOVI d'un service engagé. */
export function ServiceCrisisPage() {
  const { id = '', account = '' } = useParams();
  const { profile, budgetAccounts, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('onglet') ?? 'situation') as Tab;
  const q = useQuery(async () => {
    const [data, fiche] = await Promise.all([loadDispositif(id), supabase.rpc('crise_fiche', { p_account: account })]);
    return { ...data, fiche: unwrap(fiche) as FicheDetail };
  }, [id, account]);
  useEffect(() => subscribeDispositif(id, () => void q.reload()), [id, q.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AsyncView state={q}>{(data) => {
      const d = data.d;
      const s = data.services.find((x) => x.account_id === account);
      if (!d || !s) return <EmptyState title="Dispositif inaccessible">Votre service n’est pas engagé dans ce dispositif, ou il n’est pas encore activé.</EmptyState>;
      const f = data.fiche.fiche;
      const isRep = !!profile?.discord_id && !!f && (f.rep_discord === profile.discord_id || f.sup_discord === profile.discord_id);
      const member = budgetAccounts.some((b) => b.account_id === account);
      const live = d.status === 'actif';
      const canAct = live && (member || isRep || can({ all: ['crise.manage'] }));
      const missions = data.missions.filter((m) => m.account_id === account);
      const mine = data.messages.filter((m) => m.account_id === null || m.account_id === account);
      const unanswered = mine.filter((m) => m.kind === 'message' && !data.messages.some((r) => r.parent_id === m.id)).length;
      const tabs: { id: Tab; label: string; count?: number; alert?: boolean }[] = [
        { id: 'situation', label: 'Situation' }, { id: 'carte', label: 'Carte' }, { id: 'missions', label: 'Missions', count: missions.filter((m) => m.status !== 'terminee').length },
        { id: 'mobilisation', label: 'Mobilisation' }, { id: 'rapports', label: 'Comptes rendus' },
        { id: 'communication', label: 'Communication', count: unanswered, alert: true }, { id: 'documents', label: 'Documents', count: data.docs.length }, { id: 'journal', label: 'Historique' },
      ];
      if (d.type === 'OPERATION') tabs.splice(1, 0, { id: 'operation', label: 'Opération' });
      return (
        <>
          <PageHeader eyebrow={`${s.account_name} · ${typeLabel(d.type)}`} title={d.name}
            subtitle={<Link className="underline" to={`/crise/service/${account}`}>← Dispositifs du service</Link>} />
          <ActiveBanner d={d}>
            <p>Votre service est engagé dans ce dispositif. Consultez les consignes et vos missions, puis tenez la Préfecture informée.</p>
            {!s.ack_at && canAct && <AckButton d={d.id} account={account} onDone={() => void q.reload()} />}
            {s.ack_at && <p className="mt-2 flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Réception accusée le {formatDateTime(s.ack_at)} par {s.ack_by_name}</p>}
          </ActiveBanner>
          {d.status === 'cloture' && <div className="mb-5"><Alert tone="info" title="Dispositif clôturé">
            Clôturé le {formatDateTime(d.closed_at)} : {d.close_reason}. Consultation seule.</Alert></div>}
          {live && !canAct && <div className="mb-5"><Alert tone="info">Consultation : seuls les membres du service peuvent répondre, déclarer la mobilisation ou transmettre des comptes rendus.</Alert></div>}
          <Tabs<Tab> tabs={tabs} value={tab} onChange={(t) => setParams({ onglet: t })} />
          {tab === 'situation' && (
            <div className="space-y-6">
              <Card title="Tableau de situation" icon={<Siren />}><SituationGrid d={d} /></Card>
              <Card title="Fiche du dispositif" icon={<ClipboardList />}><DispositifFiche d={d} /></Card>
              <Card title="Consignes préfectorales" icon={<ShieldAlert />} description="Transmises par la Préfecture — non modifiables.">
                <div className="space-y-4">
                  <Info label="Consignes générales"><Prose text={d.consignes} empty="Aucune consigne générale." /></Info>
                  <Info label="Consignes particulières à votre service"><Prose text={s.instructions} empty="Aucune consigne particulière." /></Info>
                  {d.situation && <Info label="Description de la situation"><Prose text={d.situation} /></Info>}
                </div>
              </Card>
              <Card title="Représentant désigné" icon={<UserRound />} actions={<Link to={`/crise/fiche/${account}`} className="text-sm font-medium text-primary underline">Fiche de préparation</Link>}>
                <FicheSummary fiche={f ?? s.fiche_snapshot} compact />
              </Card>
              {d.status === 'cloture' && d.bilan && <Card title="Bilan final" icon={<ClipboardList />}><Prose text={d.bilan} /></Card>}
            </div>)}
          {tab === 'operation' && d.type === 'OPERATION' && <OperationTab d={d} account={account} manage={false} canAct={live && member}
            services={data.services.map((x) => ({ account_id: x.account_id, account_name: x.account_name }))} />}
          {tab === 'carte' && <Suspense fallback={<p className="text-sm text-muted">Chargement de la carte…</p>}><CarteTab d={d} editable={false} /></Suspense>}
          {tab === 'missions' && (
            <Card title="Missions du service" icon={<ClipboardList />}>
              {missions.length === 0 ? <EmptyState title="Aucune mission attribuée" /> : <div className="space-y-3">{missions.map((m) => (
                <MissionCard key={m.id} m={m} docs={data.docs.filter((x) => x.mission_id === m.id)} canUpdate={canAct} onChanged={() => void q.reload()}
                  rapports={data.rapports.filter((r) => r.mission_id === m.id)} />))}</div>}
            </Card>)}
          {tab === 'mobilisation' && <MobilisationCard s={s} d={d.id} canAct={canAct} defaultStaff={f?.staff_total ?? null} onDone={() => void q.reload()} />}
          {tab === 'rapports' && (
            <div className="space-y-6">
              {canAct && <RapportForm d={d.id} account={account} missions={missions} defaultFunction={isRep && f?.rep_discord === profile?.discord_id ? f?.rep_function ?? '' : ''} onDone={() => void q.reload()} />}
              <Card title="Comptes rendus transmis" icon={<ScrollText />}><RapportList rapports={data.rapports.filter((r) => r.account_id === account)} /></Card>
            </div>)}
          {tab === 'communication' && <CommunicationCard d={d.id} account={account} live={live} canAct={canAct} messages={mine} reload={() => void q.reload()} />}
          {tab === 'documents' && <Card title="Documents" icon={<FileText />}><DocList docs={data.docs} /></Card>}
          {tab === 'journal' && <Card title="Historique" icon={<ScrollText />}><JournalList entries={data.journal} /></Card>}
        </>
      );
    }}</AsyncView>
  );
}

function AckButton({ d, account, onDone }: { d: string; account: string; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button className="mt-3" loading={busy} onClick={async () => {
      setBusy(true);
      const { error } = await supabase.rpc('crise_ack', { p_dispositif: d, p_account: account });
      setBusy(false);
      if (error) toast('danger', errorMessage(error)); else { toast('success', 'Accusé de réception transmis'); onDone(); }
    }}><CheckCircle2 /> Accuser réception</Button>
  );
}

function CommunicationCard({ d, account, live, canAct, messages, reload }: { d: string; account: string; live: boolean; canAct: boolean; messages: Parameters<typeof Communications>[0]['messages']; reload: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <Card title="Communication avec la Préfecture" icon={<MessageSquare />}
      actions={canAct && <Button size="sm" onClick={() => setAsk(true)}><HandHelping /> Transmettre une demande à la Préfecture</Button>}>
      <Communications dispositifId={d} messages={messages} side="service" canWrite={canAct && live} onSent={reload} />
      {ask && <MessageModal dispositifId={d} kind="demande" accountId={account} onClose={() => setAsk(false)} onDone={reload} />}
    </Card>
  );
}

function MobilisationCard({ s, d, canAct, defaultStaff, onDone }: { s: CrisisService; d: string; canAct: boolean; defaultStaff: number | null; onDone: () => void }) {
  const toast = useToast();
  const init = () => ({
    mob_status: (s.mob_status === 'non_declare' ? 'en_cours' : s.mob_status) as MobStatus, staff_theoretical: (s.staff_theoretical ?? defaultStaff)?.toString() ?? '',
    staff_mobilized: s.staff_mobilized?.toString() ?? '', vehicles: s.vehicles?.toString() ?? '', means_available: s.means_available ?? '',
    means_unavailable: s.means_unavailable ?? '', delay: s.delay ?? '', difficulties: s.difficulties ?? '', mob_notes: s.mob_notes ?? '',
  });
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (k: 'staff_theoretical' | 'staff_mobilized' | 'vehicles') => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value.replace(/\D/g, '').slice(0, 6) }));
  return (
    <Card title="Déclaration de mobilisation" icon={<Users />} description={s.declared_at ? `Dernière déclaration le ${formatDateTime(s.declared_at)} par ${s.declared_by_name}` : 'Aucune déclaration transmise.'}
      actions={<Badge tone={MOB[s.mob_status].tone}>{MOB[s.mob_status].label}</Badge>}>
      <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        const { error } = await supabase.rpc('crise_mobilisation_declare', { p_dispositif: d, p_account: s.account_id, p: f });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Mobilisation transmise à la Préfecture'); onDone(); }
      }}>
        <fieldset disabled={!canAct} className="contents">
          <SelectField label="État de mobilisation" value={f.mob_status} onChange={set('mob_status')}>
            {(['en_cours', 'mobilise', 'partiel', 'indisponible'] as MobStatus[]).map((k) => <option key={k} value={k}>{MOB[k].label}</option>)}
          </SelectField>
          <TextField label="Effectif théorique mobilisable" inputMode="numeric" value={f.staff_theoretical} onChange={num('staff_theoretical')} />
          <TextField label="Effectif réellement mobilisé" inputMode="numeric" value={f.staff_mobilized} onChange={num('staff_mobilized')} />
          <TextField label="Véhicules disponibles" inputMode="numeric" value={f.vehicles} onChange={num('vehicles')} />
          <TextField label="Délai estimé de mobilisation" value={f.delay} onChange={set('delay')} maxLength={200} />
          <div className="hidden lg:block" />
          <TextArea label="Moyens matériels disponibles" value={f.means_available} onChange={set('means_available')} maxLength={3000} />
          <TextArea label="Moyens indisponibles" value={f.means_unavailable} onChange={set('means_unavailable')} maxLength={3000} />
          <TextArea label="Difficultés rencontrées" value={f.difficulties} onChange={set('difficulties')} maxLength={3000} />
          <div className="sm:col-span-2 lg:col-span-3"><TextArea label="Observations" value={f.mob_notes} onChange={set('mob_notes')} maxLength={3000} /></div>
        </fieldset>
        {canAct && <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" loading={busy}><Send /> Transmettre à la Préfecture</Button></div>}
      </form>
    </Card>
  );
}

function RapportForm({ d, account, missions, defaultFunction, onDone }: { d: string; account: string; missions: Mission[]; defaultFunction: string; onDone: () => void }) {
  const toast = useToast();
  const { profile } = useAuth();
  const empty = { subject: '', description: '', difficulties: '', needs: '', situation: 'maitrisee' as Situation, author_function: defaultFunction, mission_id: '' };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Card title="Nouveau compte rendu de situation" icon={<ScrollText />} description={`Auteur : ${profile?.rp_name ?? profile?.discord_username ?? '—'} · date et heure ajoutées automatiquement.`}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        const { error } = await supabase.rpc('crise_rapport_add', { p_dispositif: d, p_account: account, p: f });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'Compte rendu transmis'); setF(empty); onDone(); }
      }}>
        <TextField label="Objet du compte rendu" required value={f.subject} onChange={set('subject')} maxLength={160} />
        <TextField label="Votre fonction" required value={f.author_function} onChange={set('author_function')} maxLength={120} />
        <div className="sm:col-span-2"><TextArea label="Description" required rows={5} value={f.description} onChange={set('description')} maxLength={6000} /></div>
        <TextArea label="Difficultés rencontrées" value={f.difficulties} onChange={set('difficulties')} maxLength={3000} />
        <TextArea label="Besoins éventuels" value={f.needs} onChange={set('needs')} maxLength={3000} />
        <SelectField label="Mission concernée (facultatif)" value={f.mission_id} onChange={set('mission_id')}>
          <option value="">— Compte rendu général —</option>{missions.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </SelectField>
        <SelectField label="État de la situation" value={f.situation} onChange={set('situation')}>
          {(Object.keys(SITUATION) as Situation[]).map((k) => <option key={k} value={k}>{SITUATION[k].label}</option>)}
        </SelectField>
        <div className="flex items-end"><Button type="submit" loading={busy} disabled={!f.subject.trim() || !f.description.trim() || !f.author_function.trim()}><Send /> Transmettre</Button></div>
      </form>
    </Card>
  );
}

/** Dispositifs d'un service (en cours et archives) et accès à sa fiche de préparation. */
export function ServiceCrisisList() {
  const { account = '' } = useParams();
  const q = useQuery(async () => {
    const [list, fiche] = await Promise.all([supabase.rpc('crise_my_dispositifs'), supabase.rpc('crise_fiche', { p_account: account })]);
    return { list: (unwrap(list) as MyDispositif[]).filter((x) => x.account_id === account), fiche: unwrap(fiche) as FicheDetail };
  }, [account]);
  return (
    <AsyncView state={q}>{({ list, fiche }) => {
      const active = list.filter((x) => x.status === 'actif');
      const archived = list.filter((x) => x.status === 'cloture');
      return (
        <>
          <PageHeader eyebrow={fiche.name} title="ORSEC / NOVI" subtitle="Dispositifs de gestion de crise dans lesquels votre service est engagé."
            actions={<Link to={`/crise/fiche/${account}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-2"><ClipboardList className="h-4 w-4" /> Fiche de préparation</Link>} />
          {!fiche.fiche && <div className="mb-5"><Alert tone="warning" title="Fiche de préparation à compléter">
            {fiche.canEdit ? <>Désignez votre représentant et déclarez vos moyens : <Link className="underline" to={`/crise/fiche/${account}`}>compléter la fiche</Link>.</> : 'Un membre du service doit la compléter.'}</Alert></div>}
          <div className="space-y-6">
            {active.length === 0 ? <EmptyState title="Aucun dispositif actif" icon={<Siren />}>Lorsqu’un dispositif concernant votre service sera activé par la Préfecture, il apparaîtra ici et dans le menu.</EmptyState>
              : active.map((x) => (
                <Link key={x.dispositif_id} to={`/crise/${x.dispositif_id}/service/${account}`} className="fx-lift block overflow-hidden rounded-xl border-2 border-red-600 bg-surface shadow-card">
                  <div className="flex items-center gap-2 bg-red-600 px-4 py-2 text-white"><Siren className="h-4 w-4 animate-pulse motion-reduce:animate-none" aria-hidden />
                    <span className="text-xs font-bold uppercase tracking-wider">{x.type} actif — votre service est engagé</span></div>
                  <div className="flex flex-wrap items-center gap-3 p-4"><p className="text-lg font-semibold">{x.name}</p><LevelBadge level={x.level} />
                    <span className="text-sm text-muted">Activé le {formatDateTime(x.activated_at)}</span></div>
                </Link>))}
            <Card title="Archives" icon={<ScrollText />}>
              {archived.length === 0 ? <p className="text-sm text-muted">Aucun dispositif clôturé.</p> : (
                <ul className="divide-y divide-border">{archived.map((x) => (
                  <li key={x.dispositif_id}><Link to={`/crise/${x.dispositif_id}/service/${account}`} className="flex flex-wrap items-center gap-2 py-2.5 hover:text-primary">
                    <TypeBadge type={x.type} /><span className="font-medium">{x.name}</span><StatusBadge status={x.status} />
                    <span className="ml-auto text-xs text-muted">Clôturé le {formatDateTime(x.closed_at)}</span></Link></li>))}</ul>)}
            </Card>
          </div>
        </>
      );
    }}</AsyncView>
  );
}
