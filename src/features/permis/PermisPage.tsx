import { useMemo, useState } from 'react';
import { Camera, CarFront, Eye, EyeOff, KeyRound, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField, frToIso, isoToFr, maskDate } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { DEPOT_MOTIFS, ETATS, INFRACTIONS, UNITES, avecDuree, dansLaBoite, permisNorm, dureeText, etat, suspensionEnd, type Decision, type DureeUnite, type Etat, type Infraction, type Retention } from './model';

type Filtre = 'boite' | 'en_attente' | 'traitees' | 'suspendus' | 'toutes';
const FILTRES: { v: Filtre; label: string; keep: (e: Etat, r: Retention) => boolean }[] = [
  { v: 'boite', label: 'Dans la boîte aux lettres', keep: (_e, r) => dansLaBoite(r) },
  { v: 'en_attente', label: 'En attente', keep: (e) => e === 'en_attente' },
  { v: 'suspendus', label: 'Suspensions et interdictions en cours', keep: (e) => e === 'suspendu' || e === 'interdit' },
  { v: 'traitees', label: 'Traitées', keep: (e) => e !== 'en_attente' },
  { v: 'toutes', label: 'Toutes', keep: () => true },
];

const PHOTO_BUCKET = 'permis-photos';

/** Photo du permis : réduite (1400 px max) en JPEG, envoyée dans le stockage privé. */
export async function uploadPermisPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Traitement d’image indisponible dans ce navigateur.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Conversion de l’image impossible.');
  const path = `${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  return path;
}

function usePhotoUrl(path: string | null): string | null {
  const q = useQuery(async () => {
    if (!path) return null;
    const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, 600);
    return data?.signedUrl ?? null;
  }, [path]);
  return q.data ?? null;
}

export function PermisPhoto({ path, className = '' }: { path: string | null; className?: string }) {
  const url = usePhotoUrl(path);
  if (!path) return null;
  return url ? <a href={url} target="_blank" rel="noreferrer" title="Ouvrir la photo en grand"><img src={url} alt="Photo du permis" className={`rounded-lg border border-border object-contain ${className}`} /></a>
    : <div className={`animate-pulse rounded-lg bg-surface-2 ${className}`} />;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (iso: string | Date) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function PermisPage() {
  const { can } = useAuth();
  const canWrite = can({ all: ['permis.write'] });
  const canDecide = can({ all: ['permis.decide'] });
  const [filtre, setFiltre] = useState<Filtre>('en_attente');
  const [edit, setEdit] = useState<Retention | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery(async () => unwrap(await supabase.from('permis_retentions').select('*').order('retained_at', { ascending: false }).limit(2000)) as Retention[], []);
  const rows = useMemo(() => q.data ?? [], [q.data]);
  const counts = useMemo(() => Object.fromEntries(FILTRES.map((f) => [f.v, rows.filter((r) => f.keep(etat(r), r)).length])) as Record<Filtre, number>, [rows]);
  const current = rows.find((r) => r.id === open) ?? null;

  return (
    <>
      <PageHeader eyebrow="Préfecture" title="Permis de conduire" subtitle="Rétentions de permis, décisions d’annulation ou de suspension."
        actions={canWrite && <Button onClick={() => setEdit('new')}><Plus /> Saisir une rétention</Button>} />
      <CasierCode canEdit={canDecide} />
      {canDecide && <DepotConfig />}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {FILTRES.map((f) => (
          <button key={f.v} type="button" role="tab" aria-selected={filtre === f.v} onClick={() => setFiltre(f.v)}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${filtre === f.v ? 'border-primary bg-primary text-white' : 'border-border bg-surface hover:bg-surface-2'}`}>
            {f.label} <span className={`ml-1 rounded-full px-1.5 text-xs ${filtre === f.v ? 'bg-white/20' : 'bg-surface-2'}`}>{counts[f.v] ?? 0}</span>
          </button>))}
      </div>
      <Card padded><AsyncView state={q}>{(all) => (
        <DataTable rows={all.filter((r) => FILTRES.find((f) => f.v === filtre)!.keep(etat(r), r))} rowKey={(r) => r.id} onRowClick={(r) => setOpen(r.id)}
          searchPlaceholder="Rechercher un nom, une référence, un n° de permis…"
          empty={filtre === 'boite' ? 'Aucun permis dans la boîte aux lettres' : filtre === 'en_attente' ? 'Aucune rétention en attente' : 'Aucune rétention'} columns={[
          { key: 'h', header: 'Titulaire', value: (r) => `${r.holder_name} ${r.locker ?? ''}`, render: (r) => <span><strong>{r.holder_name}</strong>{r.origin === 'boite' && <> <Badge tone={dansLaBoite(r) ? 'warning' : 'neutral'}>Boîte · {DEPOT_MOTIFS[r.depot_motif ?? 'retention']}</Badge></>}{(r.permit_number || r.locker) && <><br /><span className="text-xs text-muted">{[r.permit_number && `Permis ${r.permit_number}`, r.locker && `Casier ${r.locker}`].filter(Boolean).join(' · ')}</span></>}</span> },
          { key: 's', header: 'Statut', value: (r) => ETATS[etat(r)].label, render: (r) => {
            const e = etat(r);
            return <span><Badge tone={ETATS[e].tone} wrap>{ETATS[e].label}</Badge>
              {(e === 'suspendu' || e === 'interdit') && <span className="mt-0.5 block text-xs text-muted">jusqu’au {formatDateTime(r.suspension_end)}</span>}</span>;
          } },
          { key: 'd', header: 'Rétention', value: (r) => r.retained_at, render: (r) => formatDateTime(r.retained_at) },
          { key: 'i', header: 'Infraction', value: (r) => `${INFRACTIONS[r.infraction]} ${r.facts}`, render: (r) => INFRACTIONS[r.infraction] },
          { key: 'r', header: 'Réf.', value: (r) => `${r.ref} ${r.permit_number ?? ''}`, render: (r) => <span className="font-mono text-xs">{r.ref}</span> },
        ]} />)}</AsyncView></Card>

      {edit && <RetentionForm initial={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={async (id) => { setEdit(null); await q.reload(); setOpen(id); }} />}
      {current && !edit && <RetentionDetail r={current} all={rows} history={rows.filter((x) => x.id !== current.id && (x.holder_name.trim().toLowerCase() === current.holder_name.trim().toLowerCase() || (!!permisNorm(x.permit_number) && permisNorm(x.permit_number) === permisNorm(current.permit_number))))}
        canWrite={canWrite} canDecide={canDecide} onClose={() => setOpen(null)} onEdit={() => setEdit(current)} onChanged={q.reload} onOpen={setOpen}
        onGone={async (keep) => { setOpen(keep); await q.reload(); }} />}
    </>
  );
}

function RetentionForm({ initial, onClose, onSaved }: { initial: Retention | null; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    holder_name: initial?.holder_name ?? '', holder_birth: initial?.holder_birth ? isoToFr(initial.holder_birth) : '', holder_phone: initial?.holder_phone ?? '',
    permit_number: initial?.permit_number ?? '', vehicle: initial?.vehicle ?? '', locker: initial?.locker ?? '', photo_path: initial?.photo_path ?? '', retained_at: toLocalInput(initial?.retained_at ?? new Date()),
    place: initial?.place ?? '', service: initial?.service ?? '', officer: initial?.officer ?? '', infraction: (initial?.infraction ?? 'alcool') as Infraction, facts: initial?.facts ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const birthOk = !f.holder_birth || frToIso(f.holder_birth) !== null;
  const [uploading, setUploading] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { const path = await uploadPermisPhoto(file); setF((x) => ({ ...x, photo_path: path })); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setUploading(false); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const id = unwrap(await supabase.rpc('permis_retention_save', { p_id: initial?.id ?? null, p: {
        ...f, holder_birth: f.holder_birth ? frToIso(f.holder_birth) : null, retained_at: f.retained_at ? new Date(f.retained_at).toISOString() : null } })) as string;
      toast('success', initial ? 'Rétention modifiée' : 'Rétention enregistrée : en attente de traitement'); await onSaved(id);
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open size="lg" title={initial ? `Modifier la rétention ${initial.ref}` : 'Saisir une rétention de permis'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={uploading || f.holder_name.trim().length < 2 || f.facts.trim().length < 3 || !birthOk} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom et prénom du titulaire" required value={f.holder_name} onChange={set('holder_name')} maxLength={120} />
        <TextField label="Date de naissance" placeholder="JJ/MM/AAAA" inputMode="numeric" value={f.holder_birth} error={birthOk ? undefined : 'Date invalide'}
          onChange={(e) => setF({ ...f, holder_birth: maskDate(e.target.value) })} />
        <TextField label="N° de permis" value={f.permit_number} onChange={set('permit_number')} maxLength={40} />
        <TextField label="Téléphone" value={f.holder_phone} onChange={set('holder_phone')} maxLength={40} />
        <TextField label="Casier (nom attribué)" placeholder="Ex. : Casier B-12" value={f.locker} onChange={set('locker')} maxLength={60}
          hint="Le casier où le permis retenu est rangé." />
        <div>
          <span className="mb-1 block text-sm font-medium">Photo du permis</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium hover:bg-surface-2 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
              <Camera className="h-4 w-4" aria-hidden />{uploading ? 'Envoi…' : f.photo_path ? 'Changer la photo' : 'Ajouter une photo'}
              <input type="file" accept="image/*" className="sr-only" aria-label="Photo du permis" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {f.photo_path && <Button size="sm" variant="secondary" onClick={() => setF({ ...f, photo_path: '' })}><Trash2 /> Retirer</Button>}
          </div>
          {f.photo_path && <PermisPhoto path={f.photo_path} className="mt-2 max-h-40 w-full" />}
        </div>
        <TextField label="Date et heure de la rétention" type="datetime-local" required value={f.retained_at} onChange={set('retained_at')} />
        <TextField label="Lieu" value={f.place} onChange={set('place')} maxLength={200} />
        <TextField label="Service ayant procédé à la rétention" placeholder="Police nationale, Gendarmerie…" value={f.service} onChange={set('service')} maxLength={120} />
        <TextField label="Agent (nom, matricule)" value={f.officer} onChange={set('officer')} maxLength={120} />
        <TextField label="Véhicule (modèle, plaque)" value={f.vehicle} onChange={set('vehicle')} maxLength={120} />
        <SelectField label="Infraction" value={f.infraction} onChange={set('infraction')}>
          {Object.entries(INFRACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
      </div>
      <TextArea label="Faits constatés" required rows={4} value={f.facts} onChange={set('facts')} maxLength={4000}
        hint="Circonstances, taux d’alcoolémie, vitesse relevée, dépistage…" />
    </Modal>
  );
}

function RetentionDetail({ r, all, history, canWrite, canDecide, onClose, onEdit, onChanged, onOpen, onGone }: {
  r: Retention; all: Retention[]; history: Retention[]; onGone: (keep: string | null) => Promise<void>; canWrite: boolean; canDecide: boolean; onClose: () => void; onEdit: () => void; onChanged: () => Promise<void> | void; onOpen: (id: string) => void;
}) {
  const toast = useToast();
  const [deciding, setDeciding] = useState(false);
  const [lifting, setLifting] = useState(false);
  const [modifying, setModifying] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [merging, setMerging] = useState(false);
  const e = etat(r);
  const row = (label: string, v: React.ReactNode) => v ? <><dt className="text-muted">{label}</dt><dd>{v}</dd></> : null;
  return (
    <>
      <Modal open size="lg" title={`Rétention ${r.ref}`} onClose={onClose} footer={<>
        {canWrite && r.status === 'en_attente' && <Button variant="secondary" onClick={onEdit}><Pencil /> Modifier</Button>}
        {canDecide && r.status === 'traitee' && <Button variant="secondary" onClick={() => setModifying(true)}>Modifier la sanction</Button>}
        {canDecide && (e === 'suspendu' || e === 'interdit') && <Button variant="secondary" onClick={() => setLifting(true)}>{e === 'interdit' ? 'Lever l’interdiction' : 'Lever la suspension'}</Button>}
        {(canWrite || canDecide) && dansLaBoite(r) && <Button variant="secondary" onClick={() => setReceiving(true)}>Récupéré dans la boîte</Button>}
        {canDecide && r.status === 'en_attente' && <Button onClick={() => setDeciding(true)}>{r.depot_motif === 'trouve' ? 'Traiter le dépôt' : 'Traiter la rétention'}</Button>}
        {canDecide && <Button variant="secondary" onClick={() => setMerging(true)}><Link2 /> Rattacher</Button>}
        {canDecide && <Button variant="danger" onClick={() => setDeleting(true)}><Trash2 /> Supprimer</Button>}
        <Button variant="secondary" onClick={onClose}>Fermer</Button></>}>
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={ETATS[e].tone}>{ETATS[e].label}</Badge>
            {r.origin === 'boite' && <Badge tone={dansLaBoite(r) ? 'warning' : 'neutral'}>Boîte aux lettres · {DEPOT_MOTIFS[r.depot_motif ?? 'retention']}</Badge>}
            {history.length > 0 && <Badge tone="warning">{history.length} autre{history.length > 1 ? 's' : ''} rétention{history.length > 1 ? 's' : ''} pour ce titulaire</Badge>}</div>
          {r.origin === 'boite' && (
            <Alert tone={dansLaBoite(r) ? 'warning' : 'info'} title={dansLaBoite(r) ? 'Déposé dans la boîte aux lettres — à récupérer' : 'Déposé dans la boîte aux lettres — récupéré'}>
              {DEPOT_MOTIFS[r.depot_motif ?? 'retention']}, déclaré par {r.created_by_name ?? '—'} le {formatDateTime(r.created_at)}.
              {r.received_at && <><br />Récupéré par {r.received_by_name ?? '—'} le {formatDateTime(r.received_at)}{r.locker ? ` — casier ${r.locker}` : ''}.</>}
            </Alert>)}
          {r.status === 'traitee' && (
            <Alert tone={r.decision === 'annulee' ? 'success' : e === 'suspendu' || e === 'interdit' ? 'danger' : 'info'}
              title={r.decision === 'annulee' ? (r.depot_motif === 'trouve' ? 'Permis trouvé : restitué' : 'Rétention annulée : permis restitué')
                : r.decision === 'annulation' ? `Permis annulé — interdiction de conduire de ${dureeText(r.suspension_amount ?? 0, r.suspension_unit ?? 'jours')}`
                : `Suspension de ${dureeText(r.suspension_amount ?? 0, r.suspension_unit ?? 'jours')}`}>
              {avecDuree(r.decision) && <>{r.decision === 'annulation' ? 'Interdiction de conduire du' : 'Du'} {formatDateTime(r.suspension_start)} au {formatDateTime(r.suspension_end)}.{r.decision === 'annulation' ? ' Le permis devra ensuite être repassé.' : ''}<br /></>}
              <strong>Motifs :</strong> {r.decision_reasons}<br />
              <span className="text-xs">Décision de {r.decided_by_name ?? '—'} le {formatDateTime(r.decided_at)}</span>
              {r.modified_at && <><br /><span className="text-xs">Sanction modifiée par {r.modified_by_name ?? '—'} le {formatDateTime(r.modified_at)} : {r.modify_reason}</span></>}
              {r.lifted_at && <><br /><strong>{r.decision === 'annulation' ? 'Interdiction levée' : 'Suspension levée'}</strong> le {formatDateTime(r.lifted_at)} par {r.lifted_by_name} : {r.lift_reason}</>}
            </Alert>)}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {row('Titulaire', <strong>{r.holder_name}</strong>)}
            {row('Casier', r.locker && <strong>{r.locker}</strong>)}
            {row('Né(e) le', r.holder_birth && formatDate(r.holder_birth))}
            {row('N° de permis', r.permit_number)}
            {row('Téléphone', r.holder_phone)}
            {row('Rétention', formatDateTime(r.retained_at))}
            {row('Lieu', r.place)}
            {row('Service', r.service)}
            {row('Agent', r.officer)}
            {row('Véhicule', r.vehicle)}
            {row('Infraction', INFRACTIONS[r.infraction])}
          </dl>
          {r.photo_path && <div><p className="mb-1 font-medium">Photo du permis</p><PermisPhoto path={r.photo_path} className="max-h-72 w-full" /></div>}
          <div><p className="font-medium">Faits constatés</p><p className="whitespace-pre-wrap">{r.facts}</p></div>
          <p className="text-xs text-muted">Saisie par {r.created_by_name ?? '—'} le {formatDateTime(r.created_at)}</p>
          {history.length > 0 && <div><p className="mb-1 font-medium">Antécédents du titulaire</p>
            <ul className="space-y-1">{history.map((h) => (
              <li key={h.id}><button type="button" className="underline" onClick={() => onOpen(h.id)}>{h.ref}</button> · {formatDate(h.retained_at)} · {INFRACTIONS[h.infraction]} · {ETATS[etat(h)].label}</li>))}</ul></div>}
        </div>
      </Modal>
      {deleting && <ConfirmDialog open title={`Supprimer la fiche ${r.ref}`} tone="danger" confirmLabel="Supprimer" reason="required"
        message={<>La fiche de <strong>{r.holder_name}</strong> sera supprimée{r.origin === 'boite' ? ', y compris pour le déclarant' : ''}. Elle reste conservée dans le journal d’audit.</>}
        onClose={() => setDeleting(false)} onConfirm={async (reason) => {
          unwrap(await supabase.rpc('permis_retention_delete', { p_id: r.id, p_reason: reason })); toast('success', `Fiche ${r.ref} supprimée`); setDeleting(false); await onGone(null);
        }} />}
      {merging && <MergeModal r={r} all={all} suggested={history} onClose={() => setMerging(false)} onDone={async (keep) => { setMerging(false); await onGone(keep); }} />}
      {receiving && <ReceiveModal r={r} onClose={() => setReceiving(false)} onDone={async () => { setReceiving(false); await onChanged(); }} />}
      {deciding && <DecisionModal r={r} onClose={() => setDeciding(false)} onDone={async () => { setDeciding(false); await onChanged(); }} />}
      {modifying && <DecisionModal r={r} edit onClose={() => setModifying(false)} onDone={async () => { setModifying(false); await onChanged(); }} />}
      {lifting && <ConfirmDialog open title={r.decision === 'annulation' ? 'Lever l’interdiction de conduire' : 'Lever la suspension'} reason="required"
        message={r.decision === 'annulation' ? `${r.holder_name} peut de nouveau repasser son permis ; le permis annulé reste annulé.` : `Le permis de ${r.holder_name} redevient valide immédiatement.`}
        onClose={() => setLifting(false)} onConfirm={async (reason) => {
          unwrap(await supabase.rpc('permis_suspension_lift', { p_id: r.id, p_reason: reason })); toast('success', r.decision === 'annulation' ? 'Interdiction levée' : 'Suspension levée'); await onChanged();
        }} />}
    </>
  );
}

function DecisionModal({ r, edit = false, onClose, onDone }: { r: Retention; edit?: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<Decision>(edit && r.decision ? r.decision : r.depot_motif === 'trouve' ? 'annulee' : 'suspension');
  const [amount, setAmount] = useState(edit && r.suspension_amount ? String(r.suspension_amount) : '1');
  const [unit, setUnit] = useState<DureeUnite>(edit && r.suspension_unit ? r.suspension_unit : 'mois');
  const [start, setStart] = useState(toLocalInput(edit && r.suspension_start ? r.suspension_start : r.retained_at));
  const [reasons, setReasons] = useState(edit ? r.decision_reasons ?? '' : '');
  const [why, setWhy] = useState('');
  const n = Number.parseInt(amount, 10);
  const okAmount = Number.isFinite(n) && n >= 1 && n <= 1000;
  const end = okAmount && start ? suspensionEnd(new Date(start), n, unit) : null;
  const submit = async () => {
    setBusy(true);
    try {
      const args = { p_id: r.id, p_decision: decision, p_reasons: reasons,
        p_amount: avecDuree(decision) ? n : null, p_unit: avecDuree(decision) ? unit : null,
        p_start: avecDuree(decision) ? new Date(start).toISOString() : null };
      if (edit) { unwrap(await supabase.rpc('permis_retention_modify', { ...args, p_why: why })); toast('success', 'Sanction modifiée'); await onDone(); return; }
      unwrap(await supabase.rpc('permis_retention_decide', args));
      toast('success', decision === 'annulee' ? 'Rétention annulée' : decision === 'annulation' ? 'Permis annulé avec interdiction de conduire' : 'Suspension prononcée'); await onDone();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open title={edit ? `Modifier la sanction ${r.ref}` : `Traiter la rétention ${r.ref}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Retour</Button>
      <Button variant={avecDuree(decision) ? 'danger' : 'primary'} loading={busy}
        disabled={reasons.trim().length < 3 || (edit && why.trim().length < 3) || (avecDuree(decision) && (!okAmount || !start))} onClick={() => void submit()}>
        {edit ? 'Enregistrer la modification' : decision === 'annulee' ? 'Annuler la rétention' : decision === 'annulation' ? 'Annuler le permis' : 'Prononcer la suspension'}</Button></>}>
      <p className="mb-3 text-sm"><strong>{r.holder_name}</strong> · {INFRACTIONS[r.infraction]} · {formatDateTime(r.retained_at)}</p>
      <fieldset className="mb-3 grid gap-2 sm:grid-cols-3">
        <legend className="mb-1 text-sm font-medium">Décision</legend>
        {([['annulee', r.depot_motif === 'trouve' ? 'Restituer le permis' : 'Annuler la rétention', 'Le permis est restitué.'], ['suspension', 'Suspendre le permis', 'Pour une durée à préciser.'], ['annulation', 'Annuler le permis', 'Avec interdiction de conduire d’une durée à préciser.']] as const).map(([v, l, h]) => (
          <label key={v} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${decision === v ? 'border-primary bg-primary-soft/40' : 'border-border'}`}>
            <input type="radio" name="decision" checked={decision === v} onChange={() => setDecision(v)} />
            <span><span className="font-medium">{l}</span><br /><span className="text-xs text-muted">{h}</span></span>
          </label>))}
      </fieldset>
      {avecDuree(decision) && (
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <TextField label="Durée" type="number" min={1} max={1000} required value={amount} onChange={(e) => setAmount(e.target.value)} error={okAmount ? undefined : 'Entre 1 et 1000'} />
          <SelectField label="Unité" value={unit} onChange={(e) => setUnit(e.target.value as DureeUnite)}>
            {Object.entries(UNITES).map(([k, [, pl]]) => <option key={k} value={k}>{pl}</option>)}
          </SelectField>
          <TextField label="À compter du" type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          {end && <p className="text-sm sm:col-span-3"><CarFront className="mr-1 inline h-4 w-4" aria-hidden />{decision === 'annulation' ? 'Interdiction de conduire de' : 'Suspension de'} <strong>{dureeText(n, unit)}</strong>, jusqu’au <strong>{formatDateTime(end.toISOString())}</strong>.</p>}
        </div>)}
      <TextArea label="Motifs de la décision" required rows={4} value={reasons} onChange={(e) => setReasons(e.target.value)} maxLength={4000}
        hint={decision === 'annulee' ? 'Ex. : vice de procédure, dépistage négatif…' : decision === 'annulation' ? 'Ex. : récidive d’alcoolémie, homicide involontaire…' : 'Ex. : alcoolémie délictuelle, récidive…'} />
      {edit && <div className="mt-3"><TextArea label="Motif de la modification" required rows={2} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={2000}
        hint="Ex. : recours accepté, erreur de saisie, récidive constatée… Inscrit au journal avec l’ancienne sanction." /></div>}
    </Modal>
  );
}

/** Code du casier des permis retenus : visible des seuls comptes habilités, modifiable par ceux qui traitent. */
function CasierCode({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('permis_casier_code')) as string | null, []);
  const [shown, setShown] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.loading || q.error) return null;
  const code = q.data;
  if (!code && !canEdit) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <KeyRound className="h-5 w-5 text-primary" aria-hidden />
      <span className="text-sm font-medium">Code du casier</span>
      {code ? <>
        <span className="rounded-lg bg-surface-2 px-3 py-1 font-mono text-lg font-bold tracking-[0.3em]" data-testid="casier-code">{shown ? code : '•'.repeat(code.length)}</span>
        <Button size="sm" variant="secondary" onClick={() => setShown((s) => !s)}>{shown ? <><EyeOff /> Masquer</> : <><Eye /> Afficher</>}</Button>
      </> : <span className="text-sm text-muted">Non renseigné</span>}
      {canEdit && <Button size="sm" variant="secondary" onClick={() => setEdit(code ?? '')}><Pencil /> {code ? 'Changer' : 'Renseigner'}</Button>}
      {edit !== null && <Modal open title="Code du casier" onClose={() => setEdit(null)} footer={<>
        <Button variant="secondary" onClick={() => setEdit(null)}>Annuler</Button>
        <Button loading={busy} onClick={async () => {
          setBusy(true);
          try { unwrap(await supabase.rpc('permis_casier_code_save', { p_code: edit })); toast('success', 'Code du casier enregistré'); setEdit(null); await q.reload(); }
          catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
        }}>Enregistrer</Button></>}>
        <TextField label="Code" value={edit} onChange={(e) => setEdit(e.target.value)} maxLength={40} autoComplete="off"
          hint="Visible uniquement par les comptes qui ont un droit « Permis de conduire »." />
      </Modal>}
    </div>
  );
}

function ReceiveModal({ r, onClose, onDone }: { r: Retention; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [locker, setLocker] = useState(r.locker ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="Permis récupéré dans la boîte aux lettres" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('permis_depot_receive', { p_id: r.id, p_locker: locker })); toast('success', 'Permis marqué récupéré'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
      }}>Confirmer</Button></>}>
      <p className="mb-3 text-sm"><strong>{r.holder_name}</strong> · {DEPOT_MOTIFS[r.depot_motif ?? 'retention']} · déclaré par {r.created_by_name ?? '—'}</p>
      <TextField label="Casier attribué" value={locker} onChange={(e) => setLocker(e.target.value)} maxLength={60} placeholder="Ex. : Casier B3" />
    </Modal>
  );
}

/** Dépôt dans la boîte aux lettres : serveur Discord et rôles autorisés à déclarer. */
function DepotConfig() {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('permis_depot_config')) as { guild_id: string | null; role_ids: string[] }, []);
  const [f, setF] = useState<{ guild: string; roles: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.loading || q.error || !q.data) return null;
  const d = q.data;
  const set = !!d.guild_id && d.role_ids.length > 0;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <CarFront className="h-5 w-5 text-primary" aria-hidden />
      <span className="text-sm font-medium">Dépôt dans la boîte aux lettres</span>
      <span className="text-sm text-muted">{set ? `${d.role_ids.length} rôle${d.role_ids.length > 1 ? 's' : ''} Discord autorisé${d.role_ids.length > 1 ? 's' : ''}` : 'Rôles Discord non configurés'}</span>
      <Button size="sm" variant="secondary" onClick={() => setF({ guild: d.guild_id ?? '', roles: d.role_ids.join('\n') })}><Pencil /> Configurer</Button>
      {f && <Modal open title="Dépôt de permis : rôles autorisés" onClose={() => setF(null)} footer={<>
        <Button variant="secondary" onClick={() => setF(null)}>Annuler</Button>
        <Button loading={busy} onClick={async () => {
          setBusy(true);
          try {
            unwrap(await supabase.rpc('permis_depot_config_save', { p_guild: f.guild, p_roles: f.roles.split(/[\s,;]+/).filter(Boolean) }));
            toast('success', 'Configuration enregistrée'); setF(null); await q.reload();
          } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
        }}>Enregistrer</Button></>}>
        <div className="space-y-3 text-sm">
          <p className="text-muted">Les personnes qui ont l’un de ces rôles sur ce serveur peuvent déclarer qu’elles ont déposé un permis dans la boîte aux lettres (permis trouvé ou rétention).
            Leurs rôles sont lus à chaque connexion au site avec Discord.</p>
          <TextField label="ID du serveur Discord" inputMode="numeric" value={f.guild} onChange={(e) => setF({ ...f, guild: e.target.value.replace(/\D/g, '') })} />
          <TextArea label="ID des rôles autorisés (un par ligne)" rows={3} value={f.roles} onChange={(e) => setF({ ...f, roles: e.target.value })}
            hint="Sur Discord (mode développeur) : Paramètres du serveur → Rôles → clic droit sur le rôle → Copier l’identifiant." />
        </div>
      </Modal>}
    </div>
  );
}

/** Rattache deux fiches : on choisit celle qu'on garde et celle qu'on supprime. */
function MergeModal({ r, all, suggested, onClose, onDone }: { r: Retention; all: Retention[]; suggested: Retention[]; onClose: () => void; onDone: (keep: string) => Promise<void> }) {
  const toast = useToast();
  const [other, setOther] = useState(suggested[0]?.id ?? '');
  const [keepThis, setKeepThis] = useState(true);
  const [take, setTake] = useState(true);
  const [busy, setBusy] = useState(false);
  const o = all.find((x) => x.id === other) ?? null;
  const keep = keepThis ? r : o; const remove = keepThis ? o : r;
  const sugIds = new Set(suggested.map((s) => s.id));
  const options = [...suggested, ...all.filter((x) => x.id !== r.id && !sugIds.has(x.id))];
  const label = (x: Retention) => `${x.ref} — ${x.holder_name}${x.permit_number ? ` (${x.permit_number})` : ''} — ${ETATS[etat(x)].label}${x.origin === 'boite' ? ` — dépôt de ${x.created_by_name ?? '?'}` : ''}`;
  const submit = async () => {
    if (!keep || !remove) return;
    setBusy(true);
    try {
      unwrap(await supabase.rpc('permis_retention_merge', { p_keep: keep.id, p_remove: remove.id, p_take_decision: take && remove.status === 'traitee' }));
      toast('success', `Fiches rattachées : ${keep.ref} gardée, ${remove.ref} supprimée`); await onDone(keep.id);
    } catch (ex) { toast('danger', errorMessage(ex)); } finally { setBusy(false); }
  };
  const card = (x: Retention | null, title: string, tone: 'success' | 'danger') => x && (
    <div className={`rounded-lg border p-3 text-sm ${tone === 'success' ? 'border-green-300 bg-green-50 dark:bg-green-950/30' : 'border-red-300 bg-red-50 dark:bg-red-950/30'}`}>
      <p className="font-medium">{title} : {x.ref}</p>
      <p>{x.holder_name}{x.permit_number ? ` · ${x.permit_number}` : ''}</p>
      <p className="text-xs text-muted">{ETATS[etat(x)].label} · {x.origin === 'boite' ? `dépôt de ${x.created_by_name ?? '?'}` : `saisie par ${x.created_by_name ?? '?'}`} · {formatDateTime(x.created_at)}</p>
    </div>);
  return (
    <Modal open size="lg" title={`Rattacher la fiche ${r.ref}`} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!o} onClick={() => void submit()}><Link2 /> Rattacher</Button></>}>
      <div className="space-y-4 text-sm">
        <SelectField label="Autre fiche" value={other} onChange={(ev) => setOther(ev.target.value)}>
          <option value="">— Choisir —</option>
          {options.map((x) => <option key={x.id} value={x.id}>{sugIds.has(x.id) ? '★ ' : ''}{label(x)}</option>)}
        </SelectField>
        {suggested.length > 0 && <p className="-mt-2 text-xs text-muted">★ même titulaire ou même n° de permis.</p>}
        {o && <>
          <fieldset className="space-y-1"><legend className="mb-1 font-medium">Fiche à garder</legend>
            <label className="flex items-center gap-2"><input type="radio" checked={keepThis} onChange={() => setKeepThis(true)} /> {r.ref} (cette fiche){r.origin === 'boite' ? ` — dépôt de ${r.created_by_name ?? '?'}` : ''}</label>
            <label className="flex items-center gap-2"><input type="radio" checked={!keepThis} onChange={() => setKeepThis(false)} /> {o.ref}{o.origin === 'boite' ? ` — dépôt de ${o.created_by_name ?? '?'}` : ''}</label>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">{card(keep, 'Gardée', 'success')}{card(remove, 'Supprimée', 'danger')}</div>
          {remove?.status === 'traitee' && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={take} onChange={(ev) => setTake(ev.target.checked)} />
            <span>Reprendre la décision de la fiche supprimée ({ETATS[etat(remove)].label}{avecDuree(remove.decision) && remove.suspension_end ? ` jusqu’au ${formatDateTime(remove.suspension_end)}` : ''})</span></label>}
          <p className="text-xs text-muted">La fiche gardée récupère aussi les informations qui lui manquent (casier, photo, n° de permis…). La fiche supprimée reste conservée dans le journal d’audit.</p>
        </>}
      </div>
    </Modal>
  );
}
