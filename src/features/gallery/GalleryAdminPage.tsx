import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Images, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { AUDIENCE_LABEL, loadGallery, refreshGallery, type Audience, type GalleryItem } from './api';

interface Targets { services: { id: string; name: string }[]; accounts: { id: string; name: string }[] }
interface Draft { caption: string; audience: Audience; service_ids: string[]; account_ids: string[]; active: boolean }
const MAX = 10 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

function AudienceFields({ v, set, targets }: { v: Draft; set: (d: Draft) => void; targets: Targets | null | undefined }) {
  const toggle = (key: 'service_ids' | 'account_ids', id: string) =>
    set({ ...v, [key]: v[key].includes(id) ? v[key].filter((x) => x !== id) : [...v[key], id] });
  return (<>
    <SelectField label="Qui voit cette image ?" value={v.audience} onChange={(e) => set({ ...v, audience: e.target.value as Audience })}>
      {(Object.keys(AUDIENCE_LABEL) as Audience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}
    </SelectField>
    {v.audience === 'services_prefecture' && (
      <fieldset className="space-y-1"><legend className="field-label">Services de la Préfecture</legend>
        <div className="flex flex-wrap gap-2">{(targets?.services ?? []).map((s) => (
          <label key={s.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${v.service_ids.includes(s.id) ? 'border-primary bg-primary-soft text-primary' : 'border-border'}`}>
            <input type="checkbox" className="sr-only" checked={v.service_ids.includes(s.id)} onChange={() => toggle('service_ids', s.id)} />{s.name}</label>))}</div>
      </fieldset>)}
    {v.audience === 'services_publics' && (
      <fieldset className="space-y-1"><legend className="field-label">Services publics</legend>
        <p className="text-xs text-muted">Aucun coché : tous les services publics.</p>
        <div className="flex flex-wrap gap-2">{(targets?.accounts ?? []).map((s) => (
          <label key={s.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${v.account_ids.includes(s.id) ? 'border-primary bg-primary-soft text-primary' : 'border-border'}`}>
            <input type="checkbox" className="sr-only" checked={v.account_ids.includes(s.id)} onChange={() => toggle('account_ids', s.id)} />{s.name}</label>))}</div>
      </fieldset>)}
  </>);
}

export function GalleryAdminPage() {
  const toast = useToast();
  const q = useQuery(() => loadGallery(true), []);
  const targets = useQuery(async () => unwrap(await supabase.rpc('gallery_targets')) as Targets, []);
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [draft, setDraft] = useState<Draft>({ caption: '', audience: 'tous', service_ids: [], account_ids: [], active: true });
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ g: GalleryItem; d: Draft } | null>(null);
  const [del, setDel] = useState<GalleryItem | null>(null);
  const reload = async () => { refreshGallery(); await q.reload(); };
  const name = (ids: string[], list: { id: string; name: string }[] | undefined) => ids.map((id) => list?.find((x) => x.id === id)?.name ?? '?').join(', ');
  const target = (g: GalleryItem) => g.audience === 'services_prefecture' ? name(g.service_ids, targets.data?.services)
    : g.audience === 'services_publics' ? (g.account_ids.length ? name(g.account_ids, targets.data?.accounts) : 'Tous les services publics') : AUDIENCE_LABEL[g.audience];

  async function upload() {
    setBusy(true);
    let ok = 0;
    for (const f of files) {
      try {
        const ext = EXT[f.type]; if (!ext) throw new Error(`${f.name} : format non pris en charge`);
        if (f.size > MAX) throw new Error(`${f.name} : 10 Mo maximum`);
        const path = `${crypto.randomUUID()}.${ext}`;
        const up = await supabase.storage.from('gallery').upload(path, f, { contentType: f.type, upsert: false });
        if (up.error) throw up.error;
        unwrap(await supabase.rpc('gallery_image_add', { p_path: path, p_caption: files.length === 1 ? draft.caption : (draft.caption || null),
          p_audience: draft.audience, p_service_ids: draft.service_ids, p_account_ids: draft.account_ids }));
        ok++;
      } catch (e) { toast('danger', errorMessage(e)); }
    }
    setBusy(false);
    if (ok) { toast('success', `${ok} image${ok > 1 ? 's' : ''} ajoutée${ok > 1 ? 's' : ''}`); setFiles([]); setDraft({ ...draft, caption: '' }); if (input.current) input.current.value = ''; await reload(); }
  }

  async function move(list: GalleryItem[], k: number, d: number) {
    const ids = list.map((g) => g.id); const j = k + d;
    if (j < 0 || j >= ids.length) return;
    [ids[k], ids[j]] = [ids[j]!, ids[k]!];
    try { unwrap(await supabase.rpc('gallery_reorder', { p_ids: ids })); await reload(); } catch (e) { toast('danger', errorMessage(e)); }
  }

  const needServices = (d: Draft) => d.audience === 'services_prefecture' && d.service_ids.length === 0;
  return (
    <>
      <PageHeader eyebrow="Administration" title="Galerie d’images"
        subtitle="Les images s’affichent dans un petit cadre animé du menu, en bandeau sur l’accueil et sur la page Galerie, uniquement pour le public choisi." />
      <Card title="Ajouter des images" icon={<ImagePlus />} className="mb-6">
        <div className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border p-6 text-sm text-muted hover:border-primary/60">
            <ImagePlus className="h-6 w-6" />
            {files.length ? <span className="font-medium text-ink">{files.length} image{files.length > 1 ? 's' : ''} sélectionnée{files.length > 1 ? 's' : ''}</span> : <span>Choisir des images (JPG, PNG, WebP, GIF — 10 Mo max.)</span>}
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </label>
          {files.length > 0 && <div className="flex gap-2 overflow-x-auto">{files.map((f) => <img key={f.name + f.size} src={URL.createObjectURL(f)} alt="" className="h-16 w-24 shrink-0 rounded-md object-cover" />)}</div>}
          <TextField label={files.length > 1 ? 'Légende (pour toutes)' : 'Légende'} value={draft.caption} maxLength={200} onChange={(e) => setDraft({ ...draft, caption: e.target.value })} placeholder="Facultatif" />
          <AudienceFields v={draft} set={setDraft} targets={targets.data} />
          <div className="flex justify-end"><Button loading={busy} disabled={files.length === 0 || needServices(draft)} onClick={() => void upload()}>Ajouter</Button></div>
        </div>
      </Card>
      <AsyncView state={q}>{(list) => list.length === 0 ? <EmptyState title="La galerie est vide" icon={<Images />} /> : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((g, k) => (
            <div key={g.id} className={`overflow-hidden rounded-xl border border-border bg-surface shadow-card ${g.active ? '' : 'opacity-60'}`}>
              <img src={g.url} alt={g.caption ?? ''} className="aspect-[16/10] w-full object-cover" loading="lazy" />
              <div className="space-y-1 p-3 text-sm">
                <p className="truncate font-medium">{g.caption ?? <span className="text-muted">Sans légende</span>}</p>
                <div className="flex flex-wrap gap-1"><Badge tone="info" wrap>{target(g)}</Badge>{!g.active && <Badge>Masquée</Badge>}</div>
                <div className="flex items-center gap-1 pt-1">
                  <Button size="sm" variant="ghost" aria-label="Monter" disabled={k === 0} onClick={() => void move(list, k, -1)}><ArrowUp /></Button>
                  <Button size="sm" variant="ghost" aria-label="Descendre" disabled={k === list.length - 1} onClick={() => void move(list, k, 1)}><ArrowDown /></Button>
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ g, d: { caption: g.caption ?? '', audience: g.audience, service_ids: g.service_ids, account_ids: g.account_ids, active: g.active } })}><Pencil /> Modifier</Button>
                  <Button size="sm" variant="ghost" aria-label="Retirer" onClick={() => setDel(g)}><Trash2 /></Button>
                </div>
              </div>
            </div>))}
        </div>)}</AsyncView>
      {edit && <Modal open title="Modifier l’image" onClose={() => setEdit(null)} footer={<>
        <Button variant="secondary" onClick={() => setEdit(null)}>Annuler</Button>
        <Button disabled={needServices(edit.d)} onClick={async () => {
          try {
            unwrap(await supabase.rpc('gallery_image_update', { p_id: edit.g.id, p_caption: edit.d.caption, p_audience: edit.d.audience,
              p_service_ids: edit.d.service_ids, p_account_ids: edit.d.account_ids, p_active: edit.d.active }));
            toast('success', 'Image modifiée'); setEdit(null); await reload();
          } catch (e) { toast('danger', errorMessage(e)); }
        }}>Enregistrer</Button></>}>
        <img src={edit.g.url} alt="" className="aspect-[16/9] w-full rounded-lg object-cover" />
        <TextField label="Légende" value={edit.d.caption} maxLength={200} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, caption: e.target.value } })} />
        <AudienceFields v={edit.d} set={(d) => setEdit({ ...edit, d })} targets={targets.data} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.d.active} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, active: e.target.checked } })} /> Affichée</label>
        {!edit.d.active && <Alert tone="info">Masquée : l’image reste ici mais n’est plus montrée.</Alert>}
      </Modal>}
      {del && <ConfirmDialog open title="Retirer l’image" tone="danger" confirmLabel="Retirer" message="L’image et son fichier seront supprimés de la galerie."
        onClose={() => setDel(null)} onConfirm={async () => {
          const path = unwrap(await supabase.rpc('gallery_image_delete', { p_id: del.id })) as string;
          await supabase.storage.from('gallery').remove([path]);
          toast('success', 'Image retirée'); await reload();
        }} />}
    </>
  );
}
