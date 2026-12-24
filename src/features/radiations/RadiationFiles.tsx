import { FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery } from '@/lib/useQuery';
import { BUCKET, type RadFile } from './model';

function FileItem({ f }: { f: RadFile }) {
  const q = useQuery(async () => (await supabase.storage.from(BUCKET).createSignedUrl(f.path, 3600)).data?.signedUrl ?? null, [f.path]);
  const url = q.data;
  if (!url) return <div className="h-24 w-32 animate-pulse rounded-lg bg-surface-2" />;
  if (f.mime.startsWith('image/')) {
    return <a href={url} target="_blank" rel="noreferrer" title={f.name}><img src={url} alt={f.name} className="h-28 max-w-[220px] rounded-lg border border-border object-cover" /></a>;
  }
  if (f.mime.startsWith('video/')) return <video src={url} controls preload="metadata" className="max-h-64 w-full max-w-md rounded-lg border border-border bg-black" />;
  if (f.mime.startsWith('audio/')) return <audio src={url} controls className="w-full max-w-md" />;
  return <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2"><FileText className="h-4 w-4" />{f.name}</a>;
}

export function RadiationFiles({ files }: { files: RadFile[] }) {
  if (files.length === 0) return null;
  return <div className="flex flex-wrap items-start gap-2">{files.map((f) => <FileItem key={f.id} f={f} />)}</div>;
}

export function FilePicker({ files, onChange, disabled }: { files: File[]; onChange: (f: File[]) => void; disabled?: boolean }) {
  return (
    <div>
      <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm font-medium hover:bg-surface-2 ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
        + Captures, enregistrements, PDF
        <input type="file" multiple accept="image/*,video/*,audio/*,application/pdf" className="sr-only" aria-label="Pièces jointes"
          onChange={(e) => { onChange([...files, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
      </label>
      {files.length > 0 && <ul className="mt-2 space-y-1 text-xs">{files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex items-center gap-2"><span className="truncate">{f.name}</span><span className="text-muted">{(f.size / 1024 / 1024).toFixed(1)} Mo</span>
          <button type="button" className="text-danger underline" onClick={() => onChange(files.filter((_, j) => j !== i))}>retirer</button></li>))}</ul>}
      <p className="mt-1 text-xs text-muted">50 Mo maximum par fichier. Pour une vidéo plus lourde, mettez plutôt un lien (Medal, YouTube…).</p>
    </div>
  );
}
