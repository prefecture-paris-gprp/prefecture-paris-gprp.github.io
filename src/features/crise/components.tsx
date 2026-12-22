import { useEffect, useState, type ReactNode } from 'react';
import { AttachPicker, AttachmentLinks, PendingFiles, uploadAttachments, type Attachment } from '@/components/ui/Attachments';
import { Link } from 'react-router-dom';
import { AlertTriangle, CornerDownRight, Download, FileText, Megaphone, MessageSquare, Phone, Siren, Star, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { FAMILLES, riskValue } from './risk';
import {
  CATEGORIES, CONFIRMATION, GRAVITY, PRIORITY, delayLabel, type Gravity, type Priority,
  DEMANDE_CAT, DOC_CAT, LEVELS, MATERIEL_CAT, MISSION, SITUATION, STATUS, isLate, openDoc, repName, supName, vehiclesOf,
  type CrisisDoc, type MyDispositif, type CrisisLevel, type CrisisMessage, type CrisisStatus, type Dispositif, type Fiche, type JournalEntry, type Mission, type MissionStatus, type Rapport,
} from './api';

export function LevelBadge({ level }: { level: CrisisLevel }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${LEVELS[level].cls}`}>{LEVELS[level].label}</span>;
}
export function StatusBadge({ status }: { status: CrisisStatus }) {
  if (status === 'actif') return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold tracking-wide text-white">
      <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75 motion-reduce:animate-none" /><span className="relative inline-flex h-2 w-2 rounded-full bg-white" /></span>
      ACTIF</span>);
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}
export function TypeBadge({ type }: { type: string }) {
  return <span className={`inline-flex rounded-md px-1.5 py-0.5 text-xs font-bold tracking-wider text-white ${type === 'NOVI' ? 'bg-violet-700' : type === 'OPERATION' ? 'bg-red-700' : 'bg-blue-800'}`}>{type === 'OPERATION' ? 'OPÉRATION' : type}</span>;
}

export function GravityBadge({ g }: { g: Gravity | null | undefined }) {
  return g ? <Badge tone={GRAVITY[g].tone}>{GRAVITY[g].label}</Badge> : null;
}
export function PriorityBadge({ p }: { p: Priority | null | undefined }) {
  return p ? <Badge tone={PRIORITY[p].tone}>{PRIORITY[p].label}</Badge> : null;
}

/** Fiche détaillée d'un dispositif : scénario, localisation, déclenchement, paramètres du risque. */
export function DispositifFiche({ d }: { d: Dispositif }) {
  const fields = FAMILLES[d.famille]?.fields ?? [];
  const spec = fields.map((f) => ({ f, v: riskValue(f, d.specific?.[f.key]) })).filter((x) => x.v);
  const a = d.alert ?? {};
  const hasAlert = Object.values(a).some(Boolean);
  return (
    <div className="space-y-5">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Info label="Catégorie">{d.category ? CATEGORIES[d.category] : '—'}{d.subcategory ? ` · ${d.subcategory}` : ''}</Info>
        <Info label="Nature de l’événement">{d.nature}</Info>
        <Info label="Gravité et priorité"><span className="flex flex-wrap gap-1.5"><GravityBadge g={d.gravity} /><PriorityBadge p={d.priority} />{!d.gravity && !d.priority && '—'}</span></Info>
        {d.description && <div className="sm:col-span-2 lg:col-span-3"><Info label="Description du scénario"><span className="whitespace-pre-wrap">{d.description}</span></Info></div>}
        {d.objective && <div className="sm:col-span-2 lg:col-span-3"><Info label="Objectif du dispositif"><span className="whitespace-pre-wrap">{d.objective}</span></Info></div>}
        {d.trigger_conditions && <Info label="Conditions de déclenchement"><span className="whitespace-pre-wrap">{d.trigger_conditions}</span></Info>}
        {d.closure_conditions && <Info label="Conditions de clôture"><span className="whitespace-pre-wrap">{d.closure_conditions}</span></Info>}
      </dl>
      {(d.zones?.length ?? 0) > 0 && <section>
        <h3 className="mb-2 text-sm font-semibold">Localisation</h3>
        <ul className="grid gap-2 sm:grid-cols-2">{d.zones.map((z, i) => (
          <li key={i} className="rounded-lg border border-border p-3 text-sm">
            <p className="font-semibold">{z.lieu || `Zone ${i + 1}`}</p>
            {z.adresse && <p className="text-muted">{z.adresse}</p>}
            {z.secteur && <p><span className="text-muted">Secteur : </span>{z.secteur}</p>}
            {z.infrastructures && <p><span className="text-muted">Établissements / infrastructures : </span>{z.infrastructures}</p>}
            {z.population && <p><span className="text-muted">Population concernée : </span>{z.population}</p>}
          </li>))}</ul>
      </section>}
      {hasAlert && <section>
        <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">Déclenchement {a.confirmation && <Badge tone={a.confirmation === 'confirmee' ? 'danger' : 'warning'}>{CONFIRMATION[a.confirmation]}</Badge>}</h3>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Origine de l’alerte">{a.origine}</Info>
          <Info label="Signalement">{a.signale_at ? formatDateTime(a.signale_at) : '—'}</Info>
          <Info label="Service ayant transmis">{a.service}</Info>
          <Info label="Auteur du signalement">{a.auteur}</Info>
          {a.infos && <div className="sm:col-span-2 lg:col-span-4"><Info label="Informations disponibles"><span className="whitespace-pre-wrap">{a.infos}</span></Info></div>}
        </dl>
      </section>}
      {spec.length > 0 && <section>
        <h3 className="mb-2 text-sm font-semibold">{FAMILLES[d.famille].label} — paramètres spécifiques</h3>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{spec.map(({ f, v }) => (
          <div key={f.key} className={f.wide ? 'sm:col-span-2 lg:col-span-3' : ''}><Info label={f.label}><span className="whitespace-pre-wrap">{v}</span></Info></div>))}</dl>
      </section>}
      {d.modele_snapshot && <p className="text-xs text-muted">Créé à partir du modèle « {d.modele_snapshot.name} » (version {d.modele_version}) ; copie indépendante, les modifications ultérieures du modèle ne s’y appliquent pas.</p>}
    </div>
  );
}

/** Bandeau très visible d'un dispositif actif. */
export function ActiveBanner({ d, children }: { d: Dispositif; children?: ReactNode }) {
  if (d.status !== 'actif') return null;
  return (
    <div className="mb-5 overflow-hidden rounded-xl border-2 border-red-600 bg-red-600/10 shadow-card">
      <div className="flex flex-wrap items-center gap-3 bg-red-600 px-4 py-2.5 text-white">
        <Siren className="h-5 w-5 animate-pulse motion-reduce:animate-none" aria-hidden />
        <p className="text-sm font-bold uppercase tracking-wider">Dispositif {d.type} actif — mobilisation en cours</p>
        <span className="ml-auto text-xs opacity-90">depuis le {formatDateTime(d.activated_at)}</span>
      </div>
      {children && <div className="px-4 py-3 text-sm">{children}</div>}
    </div>
  );
}

export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children ?? '—'}</dd>
    </div>
  );
}
export function Prose({ text, empty = 'Non renseigné.' }: { text: string | null | undefined; empty?: string }) {
  return text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p> : <p className="text-sm text-muted">{empty}</p>;
}

/** Tableau de situation (en-tête d'un dispositif). */
export function SituationGrid({ d }: { d: Dispositif }) {
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      <Info label="Type"><TypeBadge type={d.type} /></Info>
      <Info label="État"><StatusBadge status={d.status} /></Info>
      <Info label="Niveau de mobilisation"><LevelBadge level={d.level} /></Info>
      {(d.gravity || d.priority) && <Info label="Gravité / priorité"><span className="flex flex-wrap gap-1"><GravityBadge g={d.gravity} /><PriorityBadge p={d.priority} /></span></Info>}
      <Info label="Référence">{d.ref}</Info>
      <Info label="Activation">{d.activated_at ? formatDateTime(d.activated_at) : d.planned_at ? `Prévue le ${formatDateTime(d.planned_at)}` : '—'}</Info>
      <Info label="Autorité responsable">{d.authority}</Info>
      <Info label="Zone concernée">{d.zone || (d.zones ?? []).map((z) => z.lieu).filter(Boolean).join(' · ') || null}</Info>
      <Info label="Créé le">{formatDateTime(d.created_at)}{d.created_by_name ? ` par ${d.created_by_name}` : ''}</Info>
      {d.reason && <div className="col-span-2 sm:col-span-3 lg:col-span-4"><Info label="Motif du déclenchement"><span className="whitespace-pre-wrap">{d.reason}</span></Info></div>}
      {d.status === 'cloture' && <div className="col-span-2 sm:col-span-3 lg:col-span-4"><Info label="Clôture">
        {formatDateTime(d.closed_at)} — {d.close_reason} (décision : {d.close_authority}{d.closed_by_name ? `, saisie par ${d.closed_by_name}` : ''})</Info></div>}
    </dl>
  );
}

/** Représentant, suppléant, effectifs, moyens et consignes permanentes d'un service. */
export function FicheSummary({ fiche, compact = false }: { fiche: Fiche | null | undefined; compact?: boolean }) {
  if (!fiche) return <p className="text-sm text-warning">Fiche de préparation non renseignée par le service.</p>;
  const groups = Object.entries(MATERIEL_CAT).map(([k, label]) => ({ label, items: fiche.materiel.filter((m) => m.categorie === k) })).filter((g) => g.items.length > 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Représentant principal</p>
          <p className="mt-1 font-semibold">{repName(fiche)}</p>
          <p className="text-sm text-muted">{fiche.rep_function}{fiche.rep_service ? ` · ${fiche.rep_service}` : ''}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm"><Phone className="h-3.5 w-3.5 text-muted" aria-hidden /> {fiche.rep_phone}</p>
          {fiche.rep_email && <p className="text-sm text-muted">{fiche.rep_email}</p>}
          {fiche.rep_notes && !compact && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{fiche.rep_notes}</p>}
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Suppléant</p>
          {supName(fiche) ? <>
            <p className="mt-1 font-semibold">{supName(fiche)}</p>
            <p className="text-sm text-muted">{fiche.sup_function}</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm"><Phone className="h-3.5 w-3.5 text-muted" aria-hidden /> {fiche.sup_phone}</p>
          </> : <p className="mt-1 text-sm text-muted">Aucun suppléant désigné.</p>}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Info label="Effectif mobilisable">{fiche.staff_total ?? '—'}</Info>
        <Info label="Encadrement">{fiche.staff_lead ?? '—'}</Info>
        <Info label="Véhicules">{vehiclesOf(fiche)}</Info>
        <Info label="Disponibilité">{fiche.availability}</Info>
      </dl>
      {fiche.skills && <Info label="Spécialités et compétences"><span className="whitespace-pre-wrap">{fiche.skills}</span></Info>}
      {groups.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g.label}>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{g.label}</p>
              <ul className="mt-1 space-y-0.5 text-sm">{g.items.map((m, i) => <li key={i} className="flex justify-between gap-2"><span>{m.designation}</span><span className="tabular font-semibold">{m.quantite}</span></li>)}</ul>
            </div>))}
        </div>)}
      {!compact && <>
        <Info label="Consignes permanentes"><Prose text={fiche.consignes} /></Info>
        <Info label="Observations"><Prose text={fiche.observations} /></Info>
      </>}
      <p className="text-xs text-muted">Fiche mise à jour le {formatDateTime(fiche.updated_at)}{fiche.updated_by_name ? ` par ${fiche.updated_by_name}` : ''}.</p>
    </div>
  );
}

/** Mission, avec actualisation de son état par le service (ou la Préfecture). */
export function MissionCard({ m, docs, canUpdate, onChanged, actions, rapports = [] }: {
  m: Mission; docs: CrisisDoc[]; canUpdate: boolean; onChanged: () => void; actions?: ReactNode; rapports?: Rapport[];
}) {
  const [open, setOpen] = useState(false);
  const late = isLate(m);
  const st = MISSION[m.status];
  return (
    <article className={`rounded-lg border p-4 ${m.status === 'bloquee' || m.status === 'intervention' ? 'border-danger/40 bg-danger/5' : late ? 'border-warning/50 bg-warning/5' : 'border-border'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{m.title}</h3>
          <p className="text-xs text-muted">Attribuée le {formatDateTime(m.created_at)}{m.created_by_name ? ` par ${m.created_by_name}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {late && <Badge tone="warning">En retard</Badge>}
          {m.priority !== 'normale' && <PriorityBadge p={m.priority} />}
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
      </div>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        {m.description && <div className="sm:col-span-2"><Info label="Description"><span className="whitespace-pre-wrap">{m.description}</span></Info></div>}
        {m.objective && <Info label="Objectif attendu"><span className="whitespace-pre-wrap">{m.objective}</span></Info>}
        {m.responsible && <Info label="Responsable de la mission">{m.responsible}</Info>}
        {m.due_at ? <Info label="Échéance">{formatDateTime(m.due_at)}</Info> : m.due_minutes ? <Info label="Échéance">{delayLabel(m.due_minutes)} après l’activation</Info> : null}
        {m.instructions && <div className="sm:col-span-2"><Info label="Consignes"><span className="whitespace-pre-wrap">{m.instructions}</span></Info></div>}
        {m.info && <div className="sm:col-span-2"><Info label="Informations complémentaires"><span className="whitespace-pre-wrap">{m.info}</span></Info></div>}
      </dl>
      {docs.length > 0 && <div className="mt-3"><DocList docs={docs} /></div>}
      {rapports.length > 0 && <details className="mt-3 rounded-lg border border-border p-2 text-sm">
        <summary className="cursor-pointer font-medium">{rapports.length} compte(s) rendu(s) de mission</summary>
        <div className="mt-2"><RapportList rapports={rapports} /></div></details>}
      {m.status_at && <p className="mt-3 text-xs text-muted">État mis à jour le {formatDateTime(m.status_at)} par {m.status_by_name}{m.status_note ? ` : « ${m.status_note} »` : ''}</p>}
      {(canUpdate || actions) && <div className="mt-3 flex flex-wrap gap-2">
        {canUpdate && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Actualiser l’état</Button>}
        {actions}
      </div>}
      {open && <MissionStatusModal m={m} onClose={() => setOpen(false)} onDone={onChanged} />}
    </article>
  );
}

function MissionStatusModal({ m, onClose, onDone }: { m: Mission; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<MissionStatus>(m.status);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const needNote = status === 'bloquee' || status === 'intervention';
  return (
    <Modal open title={`État de la mission — ${m.title}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={needNote && !note.trim()} onClick={async () => {
        setBusy(true);
        const { error } = await supabase.rpc('crise_mission_status', { p_id: m.id, p_status: status, p_note: note || null });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', 'État de la mission mis à jour'); onDone(); onClose(); }
      }}>Enregistrer</Button>
    </>}>
      <SelectField label="État" value={status} onChange={(e) => setStatus(e.target.value as MissionStatus)}>
        {Object.entries(MISSION).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
      </SelectField>
      <TextArea label={needNote ? 'Difficulté rencontrée' : 'Commentaire (facultatif)'} required={needNote} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      {needNote && <p className="text-xs text-muted">La Préfecture est prévenue immédiatement.</p>}
    </Modal>
  );
}

export function RapportList({ rapports, showService = false }: { rapports: Rapport[]; showService?: boolean }) {
  if (rapports.length === 0) return <EmptyState title="Aucun compte rendu" />;
  return (
    <ol className="space-y-3">
      {rapports.map((r) => (
        <li key={r.id} className="rounded-lg border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{r.subject}</p>
              <p className="text-xs text-muted">{formatDateTime(r.created_at)} · {r.author_name} ({r.author_function}){showService ? ` · ${r.account_name}` : ''}</p>
            </div>
            <Badge tone={SITUATION[r.situation].tone}>Situation {SITUATION[r.situation].label.toLowerCase()}</Badge>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm">{r.description}</p>
          {r.difficulties && <p className="mt-2 text-sm"><span className="font-medium">Difficultés : </span><span className="whitespace-pre-wrap">{r.difficulties}</span></p>}
          {r.needs && <p className="mt-1 text-sm"><span className="font-medium">Besoins : </span><span className="whitespace-pre-wrap">{r.needs}</span></p>}
        </li>))}
    </ol>
  );
}

export function DocList({ docs, onRemove, accountName }: { docs: CrisisDoc[]; onRemove?: (d: CrisisDoc) => void; accountName?: (id: string) => string }) {
  const toast = useToast();
  if (docs.length === 0) return <EmptyState title="Aucun document" icon={<FileText />} />;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {docs.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
          <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{d.name}</p>
            <p className="text-xs text-muted">{DOC_CAT[d.category] ?? d.category} · {formatDateTime(d.created_at)}
              {accountName && ` · ${d.accounts ? d.accounts.map(accountName).join(', ') : 'Tous les services engagés'}`}</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => openDoc(d.path).catch((e) => toast('danger', errorMessage(e)))}><Download /> Ouvrir</Button>
          {onRemove && <Button size="sm" variant="ghost" aria-label={`Retirer ${d.name}`} onClick={() => onRemove(d)}><Trash2 /></Button>}
        </li>))}
    </ul>
  );
}

/** Annonces, messages, demandes et réponses (vue Préfecture ou vue service). */
export function Communications({ dispositifId, messages, side, canWrite, accountName, onSent, onCloseDemande }: {
  dispositifId: string; messages: CrisisMessage[]; side: 'prefecture' | 'service'; canWrite: boolean; accountName?: (id: string) => string;
  onSent: () => void; onCloseDemande?: (m: CrisisMessage) => void;
}) {
  const toast = useToast();
  const [reply, setReply] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const annonces = messages.filter((m) => m.kind === 'annonce').reverse();
  const threads = messages.filter((m) => m.kind === 'message' || m.kind === 'demande').reverse();
  const replies = (id: string) => messages.filter((m) => m.parent_id === id);
  async function send() {
    if (!reply || (!reply.text.trim() && !files.length)) return;
    setBusy(true);
    let att: Attachment[] = [];
    try { att = await uploadAttachments(files); } catch (e) { setBusy(false); toast('danger', errorMessage(e)); return; }
    const { error } = await supabase.rpc('crise_message_send', { p_dispositif: dispositifId, p_kind: 'reponse', p_account: null, p_parent: reply.id, p_category: null,
      p_subject: null, p_body: reply.text.trim() || '(pièce jointe)', p_important: false, p_attachments: att.length ? att : null });
    setBusy(false);
    if (error) toast('danger', errorMessage(error)); else { setReply(null); setFiles([]); onSent(); }
  }
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Megaphone className="h-4 w-4 text-primary" /> Annonces préfectorales</h3>
        {annonces.length === 0 ? <p className="text-sm text-muted">Aucune annonce.</p> : (
          <ul className="space-y-2">{annonces.map((a) => (
            <li key={a.id} className={`rounded-lg border p-3 ${a.important ? 'border-red-500 bg-red-500/10' : 'border-border'}`}>
              <p className="flex flex-wrap items-center gap-2 font-semibold">{a.important && <Badge tone="danger"><Star className="h-3 w-3" /> Important</Badge>}{a.subject}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{a.body}</p><AttachmentLinks items={a.attachments} />
              <p className="mt-1 text-xs text-muted">{formatDateTime(a.created_at)} · {a.author_name} (Préfecture)</p>
            </li>))}</ul>)}
      </section>
      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><MessageSquare className="h-4 w-4 text-primary" /> Messages et demandes</h3>
        {threads.length === 0 ? <p className="text-sm text-muted">Aucun échange.</p> : (
          <ul className="space-y-3">{threads.map((t) => (
            <li key={t.id} className={`rounded-lg border p-3 ${t.kind === 'demande' && t.status === 'attente' ? 'border-warning/60 bg-warning/5' : 'border-border'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={t.kind === 'demande' ? 'warning' : 'info'}>{t.kind === 'demande' ? DEMANDE_CAT[t.category ?? 'autre'] : 'Message de la Préfecture'}</Badge>
                {t.kind === 'demande' && <Badge tone={t.status === 'attente' ? 'danger' : t.status === 'repondue' ? 'success' : 'neutral'}>
                  {t.status === 'attente' ? 'En attente de réponse' : t.status === 'repondue' ? 'Répondue' : 'Traitée'}</Badge>}
                {side === 'prefecture' && t.account_id && accountName && <span className="text-xs text-muted">{t.kind === 'demande' ? 'De' : 'À'} {accountName(t.account_id)}</span>}
              </div>
              <p className="mt-1.5 font-semibold">{t.subject}</p>
              <p className="whitespace-pre-wrap text-sm">{t.body}</p><AttachmentLinks items={t.attachments} />
              <p className="mt-1 text-xs text-muted">{formatDateTime(t.created_at)} · {t.author_name} ({t.author_service})</p>
              {replies(t.id).map((r) => (
                <div key={r.id} className="ml-3 mt-2 flex gap-2 border-l-2 border-border pl-3">
                  <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
                  <div className="min-w-0"><p className="whitespace-pre-wrap text-sm">{r.body}</p><AttachmentLinks items={r.attachments} />
                    <p className="text-xs text-muted">{formatDateTime(r.created_at)} · {r.author_name} ({r.author_service})</p></div>
                </div>))}
              {canWrite && (reply?.id === t.id ? (
                <div className="mt-3 space-y-2">
                  <TextArea label="Réponse" value={reply.text} onChange={(e) => setReply({ id: t.id, text: e.target.value })} maxLength={6000} />
                  <PendingFiles files={files} onChange={setFiles} />
                  <div className="flex flex-wrap gap-2"><AttachPicker files={files} onChange={setFiles} disabled={busy} compact />
                    <Button size="sm" loading={busy} disabled={!reply.text.trim() && !files.length} onClick={() => void send()}>Envoyer</Button>
                    <Button size="sm" variant="ghost" onClick={() => setReply(null)}>Annuler</Button></div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setReply({ id: t.id, text: '' })}>Répondre</Button>
                  {side === 'prefecture' && t.kind === 'demande' && t.status !== 'close' && onCloseDemande &&
                    <Button size="sm" variant="ghost" onClick={() => onCloseDemande(t)}>Marquer comme traitée</Button>}
                </div>))}
            </li>))}</ul>)}
      </section>
    </div>
  );
}

/** Saisie d'un message (annonce, message individuel ou demande). */
export function MessageModal({ dispositifId, kind, accountId, accounts, onClose, onDone }: {
  dispositifId: string; kind: 'annonce' | 'message' | 'demande'; accountId?: string; accounts?: { id: string; name: string }[];
  onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({ account: accountId ?? accounts?.[0]?.id ?? '', category: 'moyens', subject: '', body: '', important: false });
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const title = kind === 'annonce' ? 'Publier une annonce' : kind === 'message' ? 'Message à un service' : 'Transmettre une demande à la Préfecture';
  return (
    <Modal open title={title} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!f.subject.trim() || !f.body.trim() || (kind !== 'annonce' && !f.account)} onClick={async () => {
        setBusy(true);
        let att: Attachment[] = [];
        try { att = await uploadAttachments(files); } catch (e) { setBusy(false); toast('danger', errorMessage(e)); return; }
        const { error } = await supabase.rpc('crise_message_send', { p_dispositif: dispositifId, p_kind: kind, p_account: kind === 'annonce' ? null : f.account,
          p_parent: null, p_category: kind === 'demande' ? f.category : null, p_subject: f.subject, p_body: f.body, p_important: f.important, p_attachments: att.length ? att : null });
        setBusy(false);
        if (error) toast('danger', errorMessage(error)); else { toast('success', kind === 'demande' ? 'Demande transmise à la Préfecture' : 'Message envoyé'); onDone(); onClose(); }
      }}>{kind === 'annonce' ? 'Publier' : 'Envoyer'}</Button>
    </>}>
      {kind === 'message' && accounts && (
        <SelectField label="Service destinataire" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </SelectField>)}
      {kind === 'demande' && (
        <SelectField label="Nature de la demande" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
          {Object.entries(DEMANDE_CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>)}
      <TextField label="Objet" required value={f.subject} maxLength={160} onChange={(e) => setF({ ...f, subject: e.target.value })} />
      <TextArea label="Message" required rows={6} value={f.body} maxLength={6000} onChange={(e) => setF({ ...f, body: e.target.value })} />
      <div className="space-y-2"><AttachPicker files={files} onChange={setFiles} disabled={busy} /><PendingFiles files={files} onChange={setFiles} /></div>
      {kind === 'annonce' && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.important} onChange={(e) => setF({ ...f, important: e.target.checked })} />
          <AlertTriangle className="h-4 w-4 text-danger" aria-hidden /> Mettre en évidence (annonce importante)</label>)}
    </Modal>
  );
}

const ACTION_LABEL: Record<string, string> = {
  creation: 'Création', modification: 'Modification', consignes: 'Consignes', niveau: 'Niveau', service_ajout: 'Service ajouté', service_retrait: 'Service retiré',
  consignes_service: 'Consignes particulières', mission_ajout: 'Mission', mission_modification: 'Mission', mission_retrait: 'Mission', mission_etat: 'Avancement',
  activation: 'Activation', cloture: 'Clôture', reactivation: 'Réactivation', bilan: 'Bilan', accuse_reception: 'Accusé de réception', mobilisation: 'Mobilisation',
  compte_rendu: 'Compte rendu', annonce: 'Annonce', message: 'Message', demande: 'Demande', reponse: 'Réponse', demande_close: 'Demande', representant: 'Représentant',
  document_ajout: 'Document', document_retrait: 'Document', fiche_creation: 'Fiche', fiche_modification: 'Fiche',
};
export function JournalList({ entries }: { entries: JournalEntry[] }) {
  if (entries.length === 0) return <EmptyState title="Journal vide" />;
  return (
    <ol className="relative space-y-3 border-l border-border pl-4">
      {entries.map((e) => (
        <li key={e.id} className="relative">
          <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${e.action === 'activation' || e.action === 'reactivation' ? 'bg-red-600' : e.action === 'cloture' ? 'bg-emerald-600' : 'bg-primary'}`} aria-hidden />
          <p className="text-sm"><span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted">{ACTION_LABEL[e.action] ?? e.action}</span>{e.label}</p>
          <p className="text-xs text-muted">{formatDateTime(e.created_at)} · {e.actor_name ?? 'Système'}</p>
        </li>))}
    </ol>
  );
}

/** Onglets d'une page. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number; alert?: boolean }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" aria-label="Rubriques" className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${value === t.id ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
          {t.label}
          {!!t.count && <span className={`rounded-full px-1.5 text-[11px] font-bold text-white ${t.alert ? 'bg-red-600' : 'bg-primary'}`}>{t.count}</span>}
        </button>))}
    </div>
  );
}

/** Conversion d'une valeur datetime-local en ISO (et inversement). */
export const localToIso = (v: string) => (v ? new Date(v).toISOString() : null);
export const isoToLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Bandeau dans l'espace d'un service quand un dispositif actif l'engage. */
export function ServiceCrisisBanner({ account }: { account: string }) {
  const [list, setList] = useState<MyDispositif[]>([]);
  useEffect(() => {
    let alive = true;
    void supabase.rpc('crise_my_dispositifs').then(({ data }) => {
      if (alive) setList(((data ?? []) as MyDispositif[]).filter((d) => d.account_id === account && d.status === 'actif'));
    });
    return () => { alive = false; };
  }, [account]);
  if (list.length === 0) return null;
  return (
    <div className="mb-5 space-y-2">
      {list.map((d) => (
        <Link key={d.dispositif_id} to={`/crise/${d.dispositif_id}/service/${account}`}
          className="fx-lift flex flex-wrap items-center gap-3 rounded-xl border-2 border-red-600 bg-red-600 px-4 py-3 text-white shadow-card">
          <Siren className="h-5 w-5 animate-pulse motion-reduce:animate-none" aria-hidden />
          <span className="font-bold uppercase tracking-wide">{d.type} actif</span>
          <span className="min-w-0 flex-1 truncate">{d.name} — votre service est engagé</span>
          <span className="text-sm font-semibold underline">Ouvrir l’onglet ORSEC / NOVI →</span>
        </Link>))}
    </div>
  );
}
