import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Download, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { parseEmbed } from '@/lib/embed';
import { EmbedFrame } from '@/components/ui/EmbedFrame';

export type Audience = 'prefecture' | 'entreprises' | 'tous' | 'services';
export interface Announcement {
  id: string; kind: 'information' | 'note_service'; title: string; body: string; audience: Audience; popup: boolean; pinned: boolean;
  expires_on: string | null; created_by: string | null; author_name: string | null; published_at: string; updated_at: string; archived_at: string | null;
}
export interface AnnouncementFile { id: string; announcement_id: string; path: string; name: string; mime: string; size: number; is_image: boolean; sort_order: number }

export const KIND_LABEL = { information: 'Information', note_service: 'Note de service' } as const;
export const AUDIENCE_LABEL: Record<Audience, string> = { prefecture: 'Préfecture', entreprises: 'Entreprises', tous: 'Préfecture et entreprises', services: 'Services publics' };

export const fileSize = (n: number) => (n < 1024 ? `${n} o` : n < 1048576 ? `${Math.round(n / 1024)} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);

/** Liens signés (1 h) pour les fichiers joints. */
export function useSignedUrls(files: AnnouncementFile[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = files.map((f) => f.path).join('|');
  useEffect(() => {
    if (!files.length) { setUrls({}); return; }
    let off = false;
    supabase.storage.from('announcements').createSignedUrls(files.map((f) => f.path), 3600).then(({ data }) => {
      if (off) return;
      setUrls(Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl])));
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

// -----------------------------------------------------------------------------
// Mise en forme simple et sûre (aucun HTML) : paragraphes, **gras**, *italique*,
// listes « - », titres « # », liens https.
// -----------------------------------------------------------------------------
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
  let last = 0; let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={i++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('*')) out.push(<em key={i++}>{t.slice(1, -1)}</em>);
    else out.push(<a key={i++} href={t} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">{t}</a>);
    last = m.index! + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = []; let list: string[] = [];
  const flush = () => {
    if (para.length) { blocks.push(<p key={blocks.length}>{para.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>); para = []; }
    if (list.length) { blocks.push(<ul key={blocks.length} className="list-disc space-y-1 pl-5">{list.map((l, j) => <li key={j}>{inline(l)}</li>)}</ul>); list = []; }
  };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (!l.trim()) { flush(); continue; }
    const embed = parseEmbed(l);
    if (embed) { flush(); blocks.push(<EmbedFrame key={blocks.length} embed={embed} />); continue; }
    const h = /^#{1,3}\s+(.*)$/.exec(l);
    if (h) { flush(); blocks.push(<h3 key={blocks.length} className="text-base font-semibold">{inline(h[1]!)}</h3>); continue; }
    const li = /^\s*[-•*]\s+(.*)$/.exec(l);
    if (li) { if (para.length) { const p = para; para = []; blocks.push(<p key={blocks.length}>{p.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{inline(x)}</Fragment>)}</p>); } list.push(li[1]!); continue; }
    if (list.length) flush();
    para.push(l);
  }
  flush();
  return <div className="space-y-3 text-[15px] leading-relaxed">{blocks}</div>;
}

/** Images (galerie) puis fichiers (téléchargement). */
export function Attachments({ files }: { files: AnnouncementFile[] }) {
  const urls = useSignedUrls(files);
  const images = files.filter((f) => f.is_image);
  const docs = files.filter((f) => !f.is_image);
  return (
    <div className="space-y-3">
      {images.length > 0 && <div className={`grid gap-2 ${images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {images.map((f) => urls[f.path]
          ? <a key={f.id} href={urls[f.path]} target="_blank" rel="noopener noreferrer"><img src={urls[f.path]} alt={f.name} className="max-h-[480px] w-full rounded-lg border border-border bg-surface-2 object-contain" /></a>
          : <div key={f.id} className="h-40 animate-pulse rounded-lg bg-surface-2" />)}
      </div>}
      {docs.length > 0 && <ul className="space-y-1">{docs.map((f) => (
        <li key={f.id}><a href={urls[f.path]} target="_blank" rel="noopener noreferrer" download={f.name}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
          <FileText className="h-4 w-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-xs text-muted">{fileSize(f.size)}</span><Download className="h-4 w-4 text-muted" />
        </a></li>))}</ul>}
    </div>
  );
}
