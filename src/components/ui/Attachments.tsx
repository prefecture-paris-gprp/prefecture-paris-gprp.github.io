import { Paperclip, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';

/** Pièce jointe d'un message (Contact, demandes budgétaires, crise, chat). */
export interface Attachment { path: string; name: string; size?: number | null; type?: string | null }

const BUCKET = 'pieces-jointes';
export const MAX_FILES = 10;
export const MAX_SIZE = 10 * 1024 * 1024;

export const safeName = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(-120) || 'fichier';

/** Dépose les fichiers dans le dossier du compte ; à appeler juste avant l'envoi du message. */
export async function uploadAttachments(files: File[]): Promise<Attachment[]> {
  if (files.length === 0) return [];
  const { data } = await supabase.auth.getUser();
  const uid = data.user?.id;
  if (!uid) throw new Error('Connexion requise pour joindre des fichiers');
  const out: Attachment[] = [];
  for (const f of files.slice(0, MAX_FILES)) {
    if (f.size > MAX_SIZE) throw new Error(`« ${f.name} » dépasse 10 Mo`);
    const path = `${uid}/${crypto.randomUUID()}/${safeName(f.name)}`;
    const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
    if (up.error) throw new Error(`Envoi de « ${f.name} » impossible : ${up.error.message}`);
    out.push({ path, name: f.name.slice(0, 160), size: f.size, type: f.type });
  }
  return out;
}

/** Bouton « trombone » et liste des fichiers choisis (avant envoi). */
export function AttachPicker({ files, onChange, disabled, compact }: { files: File[]; onChange: (f: File[]) => void; disabled?: boolean; compact?: boolean }) {
  const toast = useToast();
  return (
    <div className="min-w-0">
      <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border text-sm hover:bg-surface-2 ${compact ? 'p-2' : 'px-2.5 py-1.5'} ${disabled ? 'pointer-events-none opacity-50' : ''}`}
        title="Joindre des fichiers" aria-label="Joindre des fichiers">
        <Paperclip className="h-4 w-4" />{!compact && 'Joindre'}
        <input type="file" multiple className="sr-only" disabled={disabled} onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          const big = picked.filter((f) => f.size > MAX_SIZE);
          if (big.length) toast('danger', `Trop volumineux (10 Mo au plus) : ${big.map((f) => f.name).join(', ')}`);
          const next = [...files, ...picked.filter((f) => f.size <= MAX_SIZE)];
          if (next.length > MAX_FILES) toast('info', `${MAX_FILES} fichiers au plus`);
          onChange(next.slice(0, MAX_FILES));
        }} />
      </label>
    </div>
  );
}

export function PendingFiles({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">{files.map((f, i) => (
      <li key={i} className="flex max-w-full items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-2 pr-1 text-xs">
        <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{f.name}</span>
        <button type="button" className="rounded-full p-0.5 hover:bg-border" aria-label={`Retirer ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
      </li>))}</ul>
  );
}

const fmtSize = (n?: number | null) => (n == null ? '' : n < 1024 * 1024 ? ` · ${Math.max(1, Math.round(n / 1024))} Ko` : ` · ${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

/** Pièces jointes d'un message envoyé : ouverture par lien temporaire. */
export function AttachmentLinks({ items, className = '' }: { items?: Attachment[] | null; className?: string }) {
  const toast = useToast();
  if (!items || items.length === 0) return null;
  const open = async (a: Attachment) => {
    const w = window.open('', '_blank');
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 300);
    if (error || !data) { w?.close(); toast('danger', errorMessage(error ?? new Error('Fichier inaccessible'))); return; }
    if (w) w.location.href = data.signedUrl; else window.open(data.signedUrl, '_blank', 'noopener');
  };
  return (
    <ul className={`mt-1 space-y-0.5 ${className}`}>{items.map((a) => (
      <li key={a.path}><button type="button" onClick={() => void open(a)} className="inline-flex max-w-full items-center gap-1 text-left text-xs underline">
        <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{a.name}</span><span className="shrink-0 no-underline opacity-70">{fmtSize(a.size)}</span></button></li>))}</ul>
  );
}
