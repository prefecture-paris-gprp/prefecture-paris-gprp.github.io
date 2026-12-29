import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Ban, Eye, ExternalLink, FileText, ImagePlus, Megaphone, Paperclip, Pencil, Pin, Plus, ScrollText, Send, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { dayKey } from '@/features/calendar/dates';
import { fileSize, RichText } from '@/features/info/api';
import { ARRETE_STATE, arreteState, POST_STATUS, type ArreteState, type PostFile, type PostKind, type PublicPost, type StaffPost } from './api';
import { PostBody } from './CitizenPages';
import { ArretePdf } from './ArreteDocument';
import { DispositifEditor, VisasEditor } from './ArreteBlocks';
import { ArreteAiModal, type Draft } from './ArreteAi';
import { arreteDocOf, DEFAULT_SIGNATURE, sectionsText, visasText } from './arreteText';

type Action = 'publier' | 'depublier' | 'archiver' | 'abroger' | 'supprimer';
const ACTION: Record<Action, { title: string; label: string; tone: 'primary' | 'danger'; reason?: 'required' | 'optional'; text: string }> = {
  publier: { title: 'Publier', label: 'Publier', tone: 'primary', text: 'La publication sera visible de tous, sans connexion, dans l’espace citoyen.' },
  depublier: { title: 'Retirer la publication', label: 'Retirer', tone: 'danger', text: 'L’information repasse en brouillon et disparaît de l’espace citoyen.' },
  archiver: { title: 'Archiver', label: 'Archiver', tone: 'danger', reason: 'optional', text: 'L’information disparaît de l’espace citoyen ; elle reste consultable ici.' },
  abroger: { title: 'Abroger l’arrêté', label: 'Abroger', tone: 'danger', reason: 'required', text: 'Définitif : l’arrêté reste consultable par les citoyens avec la mention « Abrogé ».' },
  supprimer: { title: 'Supprimer le brouillon', label: 'Supprimer', tone: 'danger', text: 'Le brouillon sera supprimé définitivement.' },
};

/** Gestion des publications de l'espace citoyen (permission citizens.publish). */
export function CitizenAdminPage() {
  const toast = useToast();
  const [kind, setKind] = useState<PostKind>('information');
  const [edit, setEdit] = useState<StaffPost | 'new' | null>(null);
  const [view, setView] = useState<StaffPost | null>(null);
  const [act, setAct] = useState<{ post: StaffPost; action: Action } | null>(null);
  const q = useQuery(async () => unwrap(await supabase.from('citizen_posts').select('*').order('updated_at', { ascending: false }).limit(500)) as StaffPost[], []);
  const today = dayKey(new Date());
  const toPublic = (p: StaffPost): PublicPost => ({ ...p, state: arreteState(p, today) });

  return (
    <>
      <PageHeader eyebrow="Espace citoyen" title="Publications citoyennes" subtitle="Informations et arrêtés visibles de tous, sans connexion."
        actions={<>
          <Link to="/citoyens" target="_blank" className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm shadow-sm hover:bg-surface-2"><ExternalLink className="h-4 w-4" /> Voir l’espace citoyen</Link>
          <Button onClick={() => setEdit('new')}><Plus /> {kind === 'arrete' ? 'Nouvel arrêté' : 'Nouvelle information'}</Button>
        </>} />
      <div className="mb-4 flex gap-2">
        {([['information', 'Informations citoyens', Megaphone], ['arrete', 'Arrêtés', ScrollText]] as const).map(([k, l, I]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${kind === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}><I className="h-4 w-4" />{l}</button>))}
      </div>
      <AsyncView state={q}>{(all) => {
        const items = all.filter((p) => p.kind === kind)
          .sort((a, b) => Number(a.status !== 'brouillon') - Number(b.status !== 'brouillon') || Number(b.pinned) - Number(a.pinned) || (b.published_at ?? b.updated_at).localeCompare(a.published_at ?? a.updated_at));
        if (!items.length) return <EmptyState title={kind === 'arrete' ? 'Aucun arrêté' : 'Aucune information'}>Créez une publication : elle reste en brouillon tant que vous ne la publiez pas.</EmptyState>;
        return (
          <ul className="space-y-3">{items.map((p) => {
            const st = POST_STATUS[p.status];
            const state = p.kind === 'arrete' && p.status === 'publie' ? ARRETE_STATE[arreteState(p, today) as ArreteState] : null;
            return (
              <li key={p.id} className="rounded-xl border border-border bg-surface p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {p.ref && <span className="font-mono font-semibold text-primary">{p.ref}</span>}
                  <Badge tone={st.tone}>{st.label}</Badge>
                  {state && <Badge tone={state.tone}>{state.label}</Badge>}
                  {p.category && <Badge>{p.category}</Badge>}
                  {p.pinned && <span className="inline-flex items-center gap-1 text-primary"><Pin className="h-3.5 w-3.5" /> À la une</span>}
                  {p.files.length > 0 && <span className="inline-flex items-center gap-1 text-muted"><Paperclip className="h-3.5 w-3.5" />{p.files.length}</span>}
                  <span className="ml-auto text-muted">{p.published_at ? `Publié le ${formatDate(p.published_at)}` : `Modifié le ${formatDate(p.updated_at)}`}</span>
                </div>
                <p className="mt-2 font-semibold">{p.title}</p>
                {p.kind === 'arrete' && (p.effective_from || p.effective_until) && <p className="text-xs text-muted">Applicable {p.effective_from ? `du ${formatDate(p.effective_from)}` : ''} {p.effective_until ? `au ${formatDate(p.effective_until)}` : ''}</p>}
                {p.end_reason && <p className="text-xs text-muted">Motif : {p.end_reason}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => setView(p)}><Eye /> Aperçu</Button>
                  {p.status !== 'abroge' && <Button size="sm" variant="secondary" onClick={() => setEdit(p)}><Pencil /> Modifier</Button>}
                  {(p.status === 'brouillon' || p.status === 'archive') && <Button size="sm" onClick={() => setAct({ post: p, action: 'publier' })}><Send /> Publier</Button>}
                  {p.status === 'publie' && p.kind === 'information' && <>
                    <Button size="sm" variant="ghost" onClick={() => setAct({ post: p, action: 'depublier' })}><Undo2 /> Retirer</Button>
                    <Button size="sm" variant="ghost" onClick={() => setAct({ post: p, action: 'archiver' })}><Archive /> Archiver</Button></>}
                  {p.status === 'publie' && p.kind === 'arrete' && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAct({ post: p, action: 'abroger' })}><Ban /> Abroger</Button>}
                  {p.status === 'brouillon' && !p.ref && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAct({ post: p, action: 'supprimer' })}><Trash2 /> Supprimer</Button>}
                </div>
              </li>);
          })}</ul>);
      }}</AsyncView>

      {edit && <PostEditor item={edit === 'new' ? null : edit} kind={edit === 'new' ? kind : edit.kind} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await q.reload(); }} />}
      {view && <Modal open size="lg" title="Aperçu (tel que vu par les citoyens)" onClose={() => setView(null)}><PostBody post={toPublic(view)} /></Modal>}
      <ConfirmDialog open={!!act} title={act ? ACTION[act.action].title : ''} tone={act ? ACTION[act.action].tone : 'primary'} confirmLabel={act ? ACTION[act.action].label : ''}
        reason={act ? ACTION[act.action].reason : undefined}
        message={act && <><p className="font-medium">{act.post.ref ? `${act.post.ref} — ` : ''}{act.post.title}</p><p className="mt-1">{ACTION[act.action].text}</p>
          {act.action === 'publier' && act.post.kind === 'arrete' && !act.post.ref && <p className="mt-1">Un numéro d’arrêté (année-n°, ex. 2026-00007) sera attribué{act.post.model?.numero ? ` : ${act.post.model.numero}` : ''}.</p>}</>}
        onClose={() => setAct(null)}
        onConfirm={async (reason) => {
          unwrap(await supabase.rpc('citizen_post_action', { p_id: act!.post.id, p_action: act!.action, p_reason: reason || null }));
          toast('success', 'C’est fait'); await q.reload();
        }} />
    </>
  );
}

const MAX = 15 * 1024 * 1024;
const safeName = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+/, '').slice(-120) || 'fichier';

export function PostEditor({ item, kind, onClose, onSaved }: { item: StaffPost | null; kind: PostKind; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const arrete = kind === 'arrete';
  const [title, setTitle] = useState(item?.title ?? '');
  const [summary, setSummary] = useState(item?.summary ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [files, setFiles] = useState<PostFile[]>(item?.files ?? []);
  const [pinned, setPinned] = useState(item?.pinned ?? false);
  const [from, setFrom] = useState(item?.effective_from ?? '');
  const [until, setUntil] = useState(item?.effective_until ?? '');
  const [signed, setSigned] = useState(item?.signed_by ?? '');
  const [visas, setVisas] = useState(item?.model?.visas ?? '');
  const [qualite, setQualite] = useState(item?.model?.qualite ?? DEFAULT_SIGNATURE);
  const [faitLe, setFaitLe] = useState(item?.model?.faitLe ?? '');
  const [numero, setNumero] = useState(item?.model?.numero ?? '');
  const [tab, setTab] = useState<'form' | 'apercu'>('form');
  const [ai, setAi] = useState(false);
  const [blocks, setBlocks] = useState(0);   // remonte les éditeurs par blocs après une rédaction IA
  const [undo, setUndo] = useState<{ title: string; visas: string; body: string; summary: string; category: string; from: string; until: string } | null>(null);
  const applyDraft = (d: Draft) => {
    setUndo({ title, visas, body, summary, category, from, until });
    if (d.portant) setTitle(d.portant);
    setVisas(visasText(d.visas));
    setBody(sectionsText(d.sections));
    if (d.resume && !summary.trim()) setSummary(d.resume);
    if (d.categorie && !category.trim()) setCategory(d.categorie);
    if (d.effectiveFrom) setFrom(d.effectiveFrom);
    if (d.effectiveUntil) setUntil(d.effectiveUntil);
    setBlocks((n) => n + 1); setAi(false);
  };
  const undoDraft = () => {
    if (!undo) return;
    setTitle(undo.title); setVisas(undo.visas); setBody(undo.body); setSummary(undo.summary); setCategory(undo.category); setFrom(undo.from); setUntil(undo.until);
    setUndo(null); setBlocks((n) => n + 1);
  };
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);

  async function add(list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      if (file.size > MAX) { toast('danger', `${file.name} : 15 Mo au plus`); continue; }
      setUploading((n) => n + 1);
      const path = `${crypto.randomUUID()}/${safeName(file.name)}`;
      const up = await supabase.storage.from('citizen').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      setUploading((n) => n - 1);
      if (up.error) { toast('danger', `${file.name} : ${errorMessage(up.error)}`); continue; }
      setFiles((cur) => [...cur, { path, name: file.name, mime: file.type || 'application/octet-stream', size: file.size }]);
    }
  }
  const badNumero = arrete && !item?.ref && !!numero.trim() && !/^\d{4}-\d{5}$/.test(numero.trim());
  const invalid = title.trim().length < 2 || uploading > 0 || (arrete && !body.trim() && files.length === 0) || (!!from && !!until && until < from) || badNumero;
  const model = arrete ? { visas, qualite, faitLe: faitLe || null, numero: item?.ref ? null : numero.trim() || null } : null;
  const liveDoc = useMemo(() => (arrete ? arreteDocOf({ id: item?.id ?? null, ref: item?.ref ?? null, title: title.trim() || 'Portant …', body, signed_by: signed || null,
    published_at: item?.published_at ?? null, ended_at: null,
    model: { visas, qualite: qualite.trim() ? qualite : undefined, faitLe: faitLe || undefined, numero: numero.trim() || undefined } }, dayKey(new Date())) : null),
  [arrete, item?.id, item?.ref, item?.published_at, title, body, signed, visas, qualite, faitLe, numero]);
  // Aperçu recomposé une demi-seconde après la dernière frappe
  const [shown, setShown] = useState(liveDoc);
  useEffect(() => { const t = window.setTimeout(() => setShown(liveDoc), 500); return () => window.clearTimeout(t); }, [liveDoc]);
  const save = async (publish: boolean) => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc('citizen_post_save', { p_id: item?.id ?? null, p_publish: publish, p_data: {
        kind, title, summary, category, body, files, pinned, effective_from: from || null, effective_until: until || null, signed_by: signed, model } }));
      toast('success', publish ? 'Publié dans l’espace citoyen' : 'Enregistré');
      await onSaved();
    } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
  };
  const published = item?.status === 'publie';

  return (
    <Modal open size={arrete ? 'xl' : 'lg'} title={item ? (arrete ? 'Modifier l’arrêté' : 'Modifier l’information') : (arrete ? 'Nouvel arrêté' : 'Nouvelle information citoyenne')} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      {!arrete && <Button variant="secondary" onClick={() => setPreview(!preview)}>{preview ? 'Modifier le texte' : 'Aperçu du texte'}</Button>}
      {published
        ? <Button loading={busy} disabled={invalid} onClick={() => void save(false)}>Enregistrer</Button>
        : <><Button variant="secondary" loading={busy} disabled={invalid} onClick={() => void save(false)}>Enregistrer le brouillon</Button>
          <Button loading={busy} disabled={invalid} onClick={() => void save(true)}><Send /> Publier</Button></>}
    </>}>
      {arrete && <div className="flex gap-2 lg:hidden" role="tablist">
        {([['form', 'Rédaction', Pencil], ['apercu', 'Aperçu', Eye]] as const).map(([k, l, I]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${tab === k ? 'border-primary bg-primary text-primary-ink' : 'border-border'}`}><I className="h-4 w-4" />{l}</button>))}
      </div>}
      <div className={arrete ? 'lg:grid lg:grid-cols-2 lg:gap-6' : ''}>
      <div className={`space-y-4 ${arrete && tab === 'apercu' ? 'hidden lg:block' : ''}`}>
        {arrete && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft/40 p-3">
          <Sparkles className="h-4 w-4 text-primary" />
          <p className="min-w-0 flex-1 text-sm">Décrivez le thème et les mesures : Gemini rédige l’arrêté dans l’éditeur.</p>
          {undo && <Button size="sm" variant="ghost" onClick={undoDraft}><Undo2 /> Annuler la rédaction IA</Button>}
          <Button size="sm" onClick={() => setAi(true)}><Sparkles /> Rédiger avec l’IA</Button>
        </div>}
        <TextField label={arrete ? 'Objet de l’arrêté (« portant… »)' : 'Titre'} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder={arrete ? 'Portant renforcement des mesures de sécurité sur le territoire de Paris' : undefined}
          hint={arrete ? 'Écrit en capitales sous le numéro, comme sur le modèle.' : undefined} />
        <div className="grid gap-3 sm:grid-cols-2">
          {arrete && (item?.ref
            ? <TextField label="Numéro de l’arrêté" value={item.ref} disabled hint="Attribué à la publication, définitif." />
            : <TextField label="Numéro (facultatif)" maxLength={10} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Automatique"
                error={badNumero ? 'Format AAAA-NNNNN, ex. 2026-00007' : undefined} hint="Vide : numéro suivant de l’année, attribué à la publication." />)}
          <TextField label="Catégorie (facultatif)" maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} placeholder={arrete ? 'Circulation, sécurité…' : 'Démarches, fermeture…'} />
        </div>
        <TextArea label="Résumé (facultatif)" rows={2} maxLength={500} value={summary} onChange={(e) => setSummary(e.target.value)} />
        {arrete && <VisasEditor key={`v${blocks}`} value={visas} onChange={setVisas} />}
        {arrete
          ? <DispositifEditor key={`d${blocks}`} value={body} onChange={setBody} />
          : preview
            ? <div className="min-h-[160px] rounded-lg border border-border p-3">{body.trim() ? <RichText text={body} /> : <p className="text-sm text-muted">Aucun texte.</p>}</div>
            : <TextArea label="Texte" rows={10} maxLength={40000} value={body} onChange={(e) => setBody(e.target.value)}
                hint={<>Mise en forme : <code>**gras**</code>, <code>*italique*</code>, <code># Titre</code>, <code>- élément de liste</code> ; les liens https sont cliquables. Vidéo, carte ou document : collez seul sur une ligne le code <code>&lt;iframe&gt;</code> du site (« Intégrer ») ou une adresse YouTube.</>} />}
        {arrete && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Signataire" maxLength={160} value={signed} onChange={(e) => setSigned(e.target.value)} placeholder="Prénom NOM" hint="En gras sous le bloc de signature." />
            <TextField label="Fait à Paris, le (facultatif)" type="date" value={faitLe} onChange={(e) => setFaitLe(e.target.value)} hint="Vide : date de publication" />
          </div>
          <TextArea label="Bloc de signature" rows={4} maxLength={600} value={qualite} onChange={(e) => setQualite(e.target.value)}
            hint={<>Une ligne par ligne, alignées à droite ; <code>**SIGNÉ**</code> en gras. Vide : bloc par défaut.</>} />
        </>}
        {arrete && <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="En vigueur à partir du (facultatif)" type="date" value={from} onChange={(e) => setFrom(e.target.value)} hint="Vide : dès la publication" />
          <TextField label="Jusqu’au (facultatif)" type="date" value={until} onChange={(e) => setUntil(e.target.value)} hint="Vide : sans limite" />
        </div>}
        <div className="space-y-2">
          <p className="field-label">Images et fichiers</p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
              <ImagePlus className="h-4 w-4" /> Images
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
              <Paperclip className="h-4 w-4" /> Fichiers (PDF…)
              <input type="file" multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            </label>
            {uploading > 0 && <span className="self-center text-xs text-muted">Envoi en cours…</span>}
          </div>
          {files.length > 0 && <ul className="space-y-1">{files.map((f) => (
            <li key={f.path} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted">{fileSize(f.size)}</span>
              <Button size="sm" variant="ghost" aria-label={`Retirer ${f.name}`} onClick={() => setFiles((cur) => cur.filter((x) => x.path !== f.path))}><Trash2 /></Button>
            </li>))}</ul>}
          <p className="text-xs text-muted">Fichiers publics : toute personne qui a le lien peut les ouvrir. 15 Mo par fichier, 20 au plus.</p>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Mettre à la une (en haut de la liste)</label>
      </div>
      {arrete && shown && <div className={tab === 'form' ? 'hidden lg:block' : 'mt-4 lg:mt-0'}>
        <div className="lg:sticky lg:top-0">
          <p className="field-label mb-2">Aperçu en direct</p>
          <div className="lg:max-h-[calc(90vh-12rem)] lg:overflow-y-auto"><ArretePdf key={tab} doc={shown} /></div>
        </div>
      </div>}
      </div>
      {ai && <ArreteAiModal current={{ portant: title, visas, dispositif: body }} onApply={applyDraft} onClose={() => setAi(false)} />}
    </Modal>
  );
}
