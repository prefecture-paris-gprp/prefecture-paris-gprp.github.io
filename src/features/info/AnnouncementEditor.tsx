import { useState } from 'react';
import { FileText, ImagePlus, Paperclip, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { Alert } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { AUDIENCE_LABEL, fileSize, RichText, type Announcement, type AnnouncementFile, type Audience } from './api';

interface Draft { path: string; name: string; mime: string; size: number; preview?: string }
const MAX = 15 * 1024 * 1024;
const safeName = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+/, '').slice(-120) || 'fichier';

export function AnnouncementEditor({ item, files, onClose, onSaved }: {
  item: Announcement | null; files: AnnouncementFile[]; onClose: () => void; onSaved: (id: string) => Promise<void> | void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const audiences = (['prefecture', 'entreprises', 'tous', 'services'] as Audience[]).filter((a) =>
    a === 'prefecture' ? can({ all: ['info.publish'] }) : a === 'entreprises' ? can({ all: ['info.companies'] })
      : a === 'services' ? can({ any: ['info.publish', 'budget.manage'] }) : can({ all: ['info.publish', 'info.companies'] }));
  const [kind, setKind] = useState<Announcement['kind']>(item?.kind ?? 'information');
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [audience, setAudience] = useState<Audience>(item?.audience ?? audiences[0] ?? 'prefecture');
  const [popup, setPopup] = useState(item?.popup ?? true);
  const [pinned, setPinned] = useState(item?.pinned ?? false);
  const [expires, setExpires] = useState(item?.expires_on ?? '');
  const [resetReads, setResetReads] = useState(false);
  const [attached, setAttached] = useState<Draft[]>(() => files.map((f) => ({ path: f.path, name: f.name, mime: f.mime, size: f.size })));
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);

  async function add(list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      if (file.size > MAX) { toast('danger', `${file.name} : 15 Mo au plus`); continue; }
      if (attached.length >= 20) { toast('danger', '20 fichiers au plus'); break; }
      setUploading((n) => n + 1);
      const path = `${crypto.randomUUID()}/${safeName(file.name)}`;
      const up = await supabase.storage.from('announcements').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      setUploading((n) => n - 1);
      if (up.error) { toast('danger', `${file.name} : ${errorMessage(up.error)}`); continue; }
      setAttached((cur) => [...cur, { path, name: file.name, mime: file.type || 'application/octet-stream', size: file.size,
        preview: /^image\//.test(file.type) ? URL.createObjectURL(file) : undefined }]);
    }
  }
  const move = (i: number, d: -1 | 1) => setAttached((cur) => { const n = [...cur]; const j = i + d; if (j < 0 || j >= n.length) return cur; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const invalid = !title.trim() || (!body.trim() && attached.length === 0) || uploading > 0 || !audiences.includes(audience);

  return (
    <Modal open size="lg" title={item ? 'Modifier l’information' : 'Nouvelle information'} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button variant="secondary" onClick={() => setPreview(!preview)}>{preview ? 'Modifier le texte' : 'Aperçu du texte'}</Button>
      <Button loading={busy} disabled={invalid} onClick={async () => {
        setBusy(true);
        try {
          const id = unwrap(await supabase.rpc('announcement_save', {
            p_id: item?.id ?? null, p_kind: kind, p_title: title.trim(), p_body: body, p_audience: audience, p_popup: popup, p_pinned: pinned,
            p_expires: expires || null, p_files: attached.map(({ path, name, mime, size }) => ({ path, name, mime, size })), p_reset_reads: resetReads,
          })) as string;
          toast('success', item ? 'Information mise à jour' : 'Information publiée');
          await onSaved(id);
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>{item ? 'Enregistrer' : 'Publier'}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Type" value={kind} onChange={(e) => setKind(e.target.value as Announcement['kind'])}>
            <option value="information">Information</option><option value="note_service">Note de service</option>
          </SelectField>
          <SelectField label="Destinataires" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}
            hint={audience === 'entreprises' ? 'Dirigeants et déclarants des entreprises' : audience === 'prefecture' ? 'Tous les comptes validés de la Préfecture' : audience === 'services' ? 'Membres des services publics (police, SAMU, pompiers…)' : undefined}>
            {audiences.map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}
          </SelectField>
        </div>
        <TextField label="Titre" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
        {preview
          ? <div className="min-h-[160px] rounded-lg border border-border p-3">{body.trim() ? <RichText text={body} /> : <p className="text-sm text-muted">Aucun texte.</p>}</div>
          : <TextArea label="Texte" rows={8} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)}
              hint={<>Mise en forme : <code>**gras**</code>, <code>*italique*</code>, <code># Titre</code>, <code>- élément de liste</code> ; les liens https sont cliquables. Vidéo, carte ou document : collez seul sur une ligne le code <code>&lt;iframe&gt;</code> du site (« Intégrer ») ou une adresse YouTube.</>} />}

        <div className="space-y-2">
          <p className="field-label">Images et fichiers</p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
              <ImagePlus className="h-4 w-4" /> Ajouter des images
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
              <Paperclip className="h-4 w-4" /> Joindre des fichiers
              <input type="file" multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            </label>
            {uploading > 0 && <span className="self-center text-xs text-muted">Envoi en cours…</span>}
          </div>
          {attached.length > 0 && <ul className="space-y-1">{attached.map((f, i) => (
            <li key={f.path} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-sm">
              {f.preview ? <img src={f.preview} alt="" className="h-10 w-10 rounded object-cover" /> : <FileText className="h-5 w-5 text-muted" />}
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted">{fileSize(f.size)}</span>
              <Button size="sm" variant="ghost" aria-label="Monter" disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
              <Button size="sm" variant="ghost" aria-label={`Retirer ${f.name}`} onClick={() => setAttached((cur) => cur.filter((x) => x.path !== f.path))}><Trash2 /></Button>
            </li>))}</ul>}
          <p className="text-xs text-muted">15 Mo par fichier, 20 fichiers au plus. Les images s’affichent dans l’information, les autres fichiers se téléchargent.</p>
        </div>

        <div className="space-y-2 rounded-lg bg-surface-2 p-3 text-sm">
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={popup} onChange={(e) => setPopup(e.target.checked)} />
            <span><strong>Afficher en fenêtre à la prochaine connexion</strong><br /><span className="text-xs text-muted">Chaque destinataire la voit jusqu’à ce qu’il clique sur « J’ai lu ».</span></span></label>
          {item?.popup && popup && <label className="flex items-center gap-2"><input type="checkbox" checked={resetReads} onChange={(e) => setResetReads(e.target.checked)} /> Afficher à nouveau la fenêtre à tous (modification importante)</label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Épingler en haut de la liste</label>
          <div className="max-w-xs"><TextField label="Visible jusqu’au (facultatif)" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
        </div>
        {audiences.length === 0 && <Alert tone="danger">Vous n’avez pas le droit de publier.</Alert>}
      </div>
    </Modal>
  );
}
