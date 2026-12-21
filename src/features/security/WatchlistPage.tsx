import { useState } from 'react';
import { Camera, FileDown, FileText, ImageDown, Plus, ShieldAlert, Trash2, TriangleAlert } from 'lucide-react';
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
import type { WatchEntry } from '@/types/db';
import { checkImageFile } from '@/features/profile/image';
import { DANGER_FLAGS, DETAIL_FIELDS, sheetFileName, watchSheetSvg, type SheetEntry, type WatchDetails } from './watchSheet';

interface Level { code: string; label: string; severity: number }
interface Check { id: number; visit_id: string; entry_id: string; match: string; criteria: string[]; decision: string | null; created_at: string }
const STATUS: Record<WatchEntry['status'], { label: string; tone: 'warning' | 'danger' | 'neutral' | 'info' }> = {
  a_valider: { label: 'À valider', tone: 'warning' }, actif: { label: 'Actif', tone: 'danger' }, leve: { label: 'Levé', tone: 'neutral' },
  expire: { label: 'Expiré', tone: 'neutral' }, rejete: { label: 'Rejeté', tone: 'neutral' },
};

export function WatchlistPage() {
  const { can, userId } = useAuth();
  const toast = useToast();
  const write = can({ all: ['security.watchlist_write'] });
  const [edit, setEdit] = useState<Partial<WatchEntry> | null>(null);
  const [act, setAct] = useState<{ e: WatchEntry; action: 'valider' | 'lever' | 'rejeter' } | null>(null);
  const [decide, setDecide] = useState<{ c: Check; decision: 'confirmee' | 'ecartee' } | null>(null);
  const [sheet, setSheet] = useState<WatchEntry | null>(null);
  const q = useQuery(async () => {
    const [e, l, c] = await Promise.all([
      supabase.from('watchlist_entries').select('*').order('created_at', { ascending: false }),
      supabase.from('watchlist_levels').select('*').order('severity'),
      can({ all: ['security.watchlist'] }) ? supabase.from('watchlist_checks').select('*').is('decision', null).eq('match', 'a_verifier').order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
    ]);
    return { entries: unwrap(e) as WatchEntry[], levels: unwrap(l) as Level[], checks: unwrap(c) as Check[] };
  }, []);
  return (
    <>
      <PageHeader eyebrow="Sécurité" title="Signalements" subtitle="Accès restreint. Un signalement n’est actif qu’après validation par une seconde personne habilitée."
        actions={write && <Button onClick={() => setEdit({ level: 'vigilance' })}><Plus /> Nouveau signalement</Button>} />
      <AsyncView state={q}>{({ entries, levels, checks }) => (<div className="space-y-6">
        {checks.length > 0 && (
          <Card title="Correspondances à vérifier" icon={<TriangleAlert />}>
            <ul className="divide-y divide-border text-sm">{checks.map((c) => {
              const e = entries.find((x) => x.id === c.entry_id);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className="flex-1">{formatDateTime(c.created_at)} — ressemblance avec <strong>{e?.ref}</strong> ({e?.first_name} {e?.last_name}) sur : {c.criteria.join(', ')}</span>
                  <Button size="sm" variant="danger" onClick={() => setDecide({ c, decision: 'confirmee' })}>Confirmer</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDecide({ c, decision: 'ecartee' })}>Écarter</Button>
                </li>);
            })}</ul>
          </Card>)}
        <Card padded>
          {entries.length === 0 ? <EmptyState icon={<ShieldAlert />} title="Aucun signalement" /> : (
            <DataTable rows={entries} rowKey={(e) => e.id} searchPlaceholder="Nom, référence, motif…" columns={[
              { key: 'r', header: 'Réf.', value: (e) => e.ref, render: (e) => <span className="font-mono text-xs">{e.ref}</span> },
              { key: 'n', header: 'Personne', value: (e) => `${e.last_name} ${e.first_name ?? ''} ${e.aliases.join(' ')}`, render: (e) => <span><strong>{e.first_name} {e.last_name}</strong>{e.birth_date && <span className="text-xs text-muted"> · {formatDate(e.birth_date)}</span>}</span> },
              { key: 'l', header: 'Niveau', value: (e) => levels.find((l) => l.code === e.level)?.severity, render: (e) => levels.find((l) => l.code === e.level)?.label },
              { key: 'm', header: 'Motif', value: (e) => e.reason, render: (e) => <span className="line-clamp-2">{e.reason}</span> },
              { key: 's', header: 'Statut', value: (e) => e.status, render: (e) => <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge> },
              { key: 'u', header: 'Jusqu’au', value: (e) => e.valid_until, render: (e) => formatDate(e.valid_until) },
              { key: 'f', header: 'Fiche', render: (e) => <Button size="sm" variant="ghost" onClick={() => setSheet(e)}><FileText /> Fiche</Button> },
              ...(write ? [{ key: 'a', header: '', render: (e: WatchEntry) => <span className="flex gap-1">
                {(e.status === 'a_valider' || e.status === 'actif') && <Button size="sm" variant="ghost" onClick={() => setEdit(e)}>Modifier</Button>}
                {e.status === 'a_valider' && e.created_by !== userId && <Button size="sm" onClick={() => setAct({ e, action: 'valider' })}>Valider</Button>}
                {e.status === 'a_valider' && <Button size="sm" variant="secondary" onClick={() => setAct({ e, action: 'rejeter' })}>Rejeter</Button>}
                {e.status === 'actif' && <Button size="sm" variant="secondary" onClick={() => setAct({ e, action: 'lever' })}>Lever</Button>}
              </span> }] : []),
            ]} />)}
        </Card>
        {sheet && <SheetModal e={sheet} levels={levels} onClose={() => setSheet(null)} />}
        {edit && <EntryForm value={edit} levels={levels} onClose={() => setEdit(null)} onDone={q.reload} />}
        {act && <ConfirmDialog open title={act.action === 'valider' ? 'Valider le signalement' : act.action === 'lever' ? 'Lever le signalement' : 'Rejeter le signalement'}
          reason={act.action === 'valider' ? undefined : 'required'} tone={act.action === 'valider' ? 'primary' : 'danger'}
          message={<>{act.e.ref} — {act.e.first_name} {act.e.last_name}</>} onClose={() => setAct(null)}
          onConfirm={async (r) => { unwrap(await supabase.rpc('watchlist_transition', { p_id: act.e.id, p_action: act.action, p_reason: r || null })); toast('success', 'Signalement mis à jour'); await q.reload(); }} />}
        {decide && <ConfirmDialog open title={decide.decision === 'confirmee' ? 'Confirmer la correspondance' : 'Écarter la correspondance'} reason="required"
          tone={decide.decision === 'confirmee' ? 'danger' : 'primary'} message="Décision humaine journalisée. Une confirmation déclenche l’alerte rouge sur le passage."
          onClose={() => setDecide(null)} onConfirm={async (r) => { unwrap(await supabase.rpc('security_resolve_match', { p_check: decide.c.id, p_decision: decide.decision, p_reason: r })); toast('success', 'Décision enregistrée'); await q.reload(); }} />}
      </div>)}</AsyncView>
    </>
  );
}

function EntryForm({ value, levels, onClose, onDone }: { value: Partial<WatchEntry>; levels: Level[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ last_name: value.last_name ?? '', first_name: value.first_name ?? '', birth_date: value.birth_date ?? '', discord_id: value.discord_id ?? '',
    aliases: (value.aliases ?? []).join(', '), level: value.level ?? 'vigilance', reason: value.reason ?? '', instructions: value.instructions ?? '', valid_until: value.valid_until ?? '' });
  const [details, setDetails] = useState<WatchDetails>((value.details ?? {}) as WatchDetails);
  const [photo, setPhoto] = useState<string | null>(value.photo_path ?? null);
  const [uploading, setUploading] = useState(false);
  const preview = usePhotoUrl(photo);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const invalid = !v.last_name.trim() || !v.reason.trim() || (!!value.id && !why.trim()) || (!!v.discord_id && !/^[0-9]{5,25}$/.test(v.discord_id));
  return (
    <Modal open size="lg" title={value.id ? `Modifier ${value.ref}` : 'Nouveau signalement'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={invalid || uploading} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('watchlist_save', { p_id: value.id ?? null, p_data: { ...v, aliases: v.aliases.split(',').map((x) => x.trim()).filter(Boolean), photo_path: photo, details }, p_reason: why || null }));
          toast('success', value.id ? 'Signalement modifié' : 'Signalement créé — en attente de validation'); await onDone(); onClose();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <Alert tone="info">Pour limiter les erreurs d’identification, renseignez au moins le prénom et la date de naissance : le nom seul ne produit qu’une « correspondance à vérifier ».</Alert>
      <div className="flex flex-wrap items-center gap-4">
        {preview ? <img src={preview} alt="Photo de la personne signalée" className="h-32 w-24 rounded-md border border-border object-cover" />
          : <span className="flex h-32 w-24 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted">Pas de photo</span>}
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface-2">
            <Camera className="h-4 w-4" /> {uploading ? 'Envoi…' : photo ? 'Changer la photo' : 'Ajouter une photo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={async (ev) => {
              const f = ev.target.files?.[0]; ev.target.value = '';
              if (!f) return;
              const bad = checkImageFile(f); if (bad) { toast('danger', bad); return; }
              setUploading(true);
              try { setPhoto(await uploadWatchPhoto(f)); } catch (e) { toast('danger', errorMessage(e)); } finally { setUploading(false); }
            }} />
          </label>
          {photo && <Button size="sm" variant="ghost" onClick={() => setPhoto(null)}><Trash2 /> Retirer</Button>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom" required value={v.last_name} onChange={set('last_name')} />
        <TextField label="Prénom" value={v.first_name} onChange={set('first_name')} />
        <TextField label="Date de naissance" type="date" value={v.birth_date} onChange={set('birth_date')} />
        <TextField label="Identifiant Discord" inputMode="numeric" value={v.discord_id} onChange={set('discord_id')} />
        <div className="sm:col-span-2"><TextField label="Alias (séparés par des virgules)" value={v.aliases} onChange={set('aliases')} /></div>
        <SelectField label="Niveau" value={v.level} onChange={set('level')}>{levels.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</SelectField>
        <TextField label="Valable jusqu’au" type="date" value={v.valid_until} onChange={set('valid_until')} />
        <div className="sm:col-span-2"><TextArea label="Motif" required value={v.reason} onChange={set('reason')} /></div>
        <div className="sm:col-span-2"><TextArea label="Consigne pour l’accueil" value={v.instructions} onChange={set('instructions')} /></div>
      </div>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Signalement détaillé (fiche)</legend>
        <div className="flex flex-wrap gap-4">{DANGER_FLAGS.map((f) => (
          <label key={f.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!details[f.key]}
            onChange={(e) => setDetails({ ...details, [f.key]: e.target.checked })} /> {f.label}</label>))}</div>
        <div className="grid gap-3 sm:grid-cols-2">{DETAIL_FIELDS.map((f) => {
          const val = String(details[f.key] ?? '');
          const on = (e: { target: { value: string } }) => setDetails({ ...details, [f.key]: e.target.value });
          return f.long
            ? <div key={f.key} className="sm:col-span-2"><TextArea label={f.label} rows={2} maxLength={600} value={val} placeholder={f.placeholder} onChange={on} /></div>
            : <TextField key={f.key} label={f.label} maxLength={120} value={val} placeholder={f.placeholder} onChange={on} />;
        })}</div>
      </fieldset>
      {value.id && <TextArea label="Motif de la modification" required value={why} onChange={(e) => setWhy(e.target.value)} />}
    </Modal>
  );
}

// ── Photo et fiche ──────────────────────────────────────────────────────────
const PHOTO_BUCKET = 'watchlist-photos';

/** Recadrage portrait 3:4 (450 × 600) en JPEG, envoyé dans le stockage privé. */
async function uploadWatchPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const W = 450, H = 600, ratio = W / H;
  const sw = Math.min(bitmap.width, bitmap.height * ratio), sh = sw / ratio;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Traitement d’image indisponible dans ce navigateur.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, Math.max(0, (bitmap.height - sh) / 3), sw, sh, 0, 0, W, H);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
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

function SheetModal({ e, levels, onClose }: { e: WatchEntry; levels: Level[]; onClose: () => void }) {
  const toast = useToast();
  const { profile } = useAuth();
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);
  const q = useQuery(async () => {
    let photo: string | null = null;
    if (e.photo_path) {
      const { data } = await supabase.storage.from(PHOTO_BUCKET).download(e.photo_path);
      if (data) photo = await (await import('@/lib/svgExport')).blobToDataUrl(data);
    }
    const lv = levels.find((l) => l.code === e.level);
    const entry: SheetEntry = { ...e, level_label: lv?.label ?? e.level, severity: lv?.severity ?? 1, details: (e.details ?? {}) as WatchDetails };
    return watchSheetSvg(entry, { photo, issuedBy: profile?.rp_name ?? null });
  }, [e.id]);
  const exportAs = async (kind: 'png' | 'pdf') => {
    if (!q.data) return;
    setBusy(kind);
    try {
      const x = await import('@/lib/svgExport');
      const png = await x.svgToPng(q.data, 2);
      if (kind === 'png') x.downloadBytes(png, sheetFileName(e, 'png'), 'image/png');
      else x.downloadBytes(await x.pngToPdf(png, `Fiche de signalement ${e.ref}`), sheetFileName(e, 'pdf'), 'application/pdf');
    } catch (err) { toast('danger', errorMessage(err)); } finally { setBusy(null); }
  };
  return (
    <Modal open size="lg" title={`Fiche de signalement ${e.ref}`} onClose={onClose} footer={<>
      <Button variant="secondary" loading={busy === 'png'} disabled={!q.data || !!busy} onClick={() => void exportAs('png')}><ImageDown /> Image PNG</Button>
      <Button loading={busy === 'pdf'} disabled={!q.data || !!busy} onClick={() => void exportAs('pdf')}><FileDown /> PDF</Button>
      <Button variant="ghost" onClick={onClose}>Fermer</Button></>}>
      {e.status === 'a_valider' && <Alert tone="warning">Signalement non validé : la fiche porte la mention « NON VALIDÉ » et ne doit pas être diffusée.</Alert>}
      {q.data ? <div className="overflow-hidden rounded-lg border border-border bg-white [&>svg]:h-auto [&>svg]:w-full" role="img"
        aria-label={`Fiche de signalement ${e.ref}`} dangerouslySetInnerHTML={{ __html: q.data }} />
        : <p className="py-10 text-center text-sm text-muted">{q.error ? errorMessage(q.error) : 'Préparation de la fiche…'}</p>}
    </Modal>
  );
}
