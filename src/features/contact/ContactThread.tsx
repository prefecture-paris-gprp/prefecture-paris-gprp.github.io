import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { AttachPicker, AttachmentLinks, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { loadContactMessages, STATUS, type ContactStatus } from './api';

/** Fil d'un échange : messages, réponse, clôture. `staff` : vu depuis la Préfecture. */
export function ContactThread({ id, title, subtitle, status, staff, onBack, onChanged }: {
  id: string; title: string; subtitle: string; status: ContactStatus; staff: boolean; onBack: () => void; onChanged: () => Promise<void> | void;
}) {
  const toast = useToast();
  const q = useQuery(() => loadContactMessages(id), [id]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { void supabase.rpc('contact_mark_read', { p_thread: id }).then(() => onChanged()); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [q.data]);
  const run = async (key: string, fn: () => PromiseLike<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast('success', ok); await q.reload(); await onChanged(); } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  const s = STATUS[status];
  return (
    <div className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-start gap-2 border-b border-border p-3 sm:p-4">
        <Button size="sm" variant="ghost" onClick={onBack} aria-label="Retour à la liste"><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          <p className="text-xs text-muted">{subtitle}</p>
        </div>
        <Badge tone={s.tone}>{staff ? s.staff : s.requester}</Badge>
      </div>
      <div className="max-h-[60vh] space-y-3 overflow-y-auto p-3 sm:p-4">
        <AsyncView state={q}>{(msgs) => (<>{msgs.map((m) => {
          const mine = m.from_staff === staff;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-primary text-primary-ink' : 'bg-surface-2'}`}>
                <p className={`mb-0.5 text-[11px] ${mine ? 'opacity-80' : 'text-muted'}`}>
                  {m.from_staff ? `Préfecture${m.author_name ? ` — ${m.author_name}` : ''}` : m.author_name ?? 'Demandeur'} · {formatDateTime(m.created_at)}</p>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <AttachmentLinks items={m.attachments} />
              </div>
            </div>);
        })}<div ref={end} /></>)}</AsyncView>
      </div>
      <form className="space-y-2 border-t border-border p-3 sm:p-4" onSubmit={(e) => {
        e.preventDefault();
        if (draft.trim() || files.length) void run('send', async () => {
          const att = await uploadAttachments(files);
          unwrap(await supabase.rpc('contact_reply', { p_thread: id, p_body: draft.trim() || '(pièce jointe)', p_attachments: att.length ? att : null }));
          setDraft(''); setFiles([]);
        }, 'Message envoyé');
      }}>
        {status === 'clos' && <p className="text-xs text-muted">Échange clos : répondre le rouvre.</p>}
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={4000} aria-label="Votre réponse"
          placeholder={staff ? 'Réponse au demandeur…' : 'Votre message…'} className="field-input min-h-20 w-full resize-y py-2" />
        <PendingFiles files={files} onChange={setFiles} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="mr-auto"><AttachPicker files={files} onChange={setFiles} disabled={!!busy} /></div>
          {status !== 'clos' && <Button type="button" size="sm" variant="ghost" loading={busy === 'close'} disabled={!!busy}
            onClick={() => void run('close', () => supabase.rpc('contact_close', { p_thread: id }).then(unwrap), 'Échange clos')}><CheckCircle2 /> Clore l’échange</Button>}
          <Button type="submit" size="sm" loading={busy === 'send'} disabled={(!draft.trim() && !files.length) || !!busy}><Send /> Envoyer</Button>
        </div>
      </form>
    </div>
  );
}
