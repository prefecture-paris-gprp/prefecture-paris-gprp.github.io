import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessageSquarePlus, Paperclip, Search, Send, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader } from '@/components/ui/Card';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { Avatar } from '@/components/ui/Avatar';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { Profile, Service } from '@/types/db';

interface Conv { id: string; kind: string; title: string | null; last_message_at: string | null; unread: number; other_name: string | null; other_id: string | null; other_photo: string | null; other_avatar: string | null }
interface Msg { id: string; conversation_id: string; author_id: string | null; author_name: string; body: string; attachments: { path: string; name: string; size: number; type: string }[]; created_at: string }
const KIND: Record<string, string> = { service: 'Service', inter_services: 'Inter-services', groupe: 'Groupe' };

export function MessagingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [newDirect, setNewDirect] = useState(false);
  const [newGroup, setNewGroup] = useState(false);
  const [search, setSearch] = useState('');
  const convs = useQuery(async () => unwrap(await supabase.rpc('my_conversations')) as Conv[], []);
  useEffect(() => {
    const ch = supabase.channel(`inbox-${crypto.randomUUID()}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => void convs.reload()).subscribe();
    const t = window.setInterval(() => { if (!document.hidden) void convs.reload(); }, 30_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(t); };
  }, [convs.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const results = useQuery(async () => search.trim().length < 3 ? null
    : unwrap(await supabase.from('messages').select('*').ilike('body', `%${search.trim()}%`).order('created_at', { ascending: false }).limit(30)) as Msg[], [search]);
  const name = (c: Conv) => (c.kind === 'direct' ? c.other_name ?? 'Conversation' : c.title ?? '');

  return (
    <>
      <PageHeader eyebrow="Communication" title="Messagerie" actions={<>
        <Button variant="secondary" onClick={() => setNewDirect(true)}><MessageSquarePlus /> Nouveau message</Button>
        {can({ all: ['messages.services'] }) && <Button variant="secondary" onClick={() => setNewGroup(true)}><Users /> Conversation de service</Button>}</>} />
      <div className="grid h-[calc(100vh-14rem)] min-h-[480px] overflow-hidden rounded-xl border border-border bg-surface shadow-card md:grid-cols-[320px_1fr]">
        <aside className={`${id ? 'hidden md:flex' : 'flex'} min-h-0 flex-col border-r border-border`}>
          <div className="border-b border-border p-3"><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input type="search" aria-label="Rechercher dans les messages" className="field-input pl-9" placeholder="Rechercher (3 caractères min.)" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {results.data ? (results.data.length === 0 ? <p className="p-4 text-sm text-muted">Aucun résultat.</p> : results.data.map((m) => (
              <Link key={m.id} to={`/messagerie/${m.conversation_id}`} onClick={() => setSearch('')} className="block border-b border-border px-4 py-3 hover:bg-surface-2">
                <p className="text-xs text-muted">{m.author_name} · {formatDateTime(m.created_at)}</p><p className="line-clamp-2 text-sm">{m.body}</p></Link>)))
            : (convs.data ?? []).length === 0 ? <div className="p-4"><EmptyState title="Aucune conversation" /></div>
            : (convs.data ?? []).map((c) => (
              <Link key={c.id} to={`/messagerie/${c.id}`} className={`flex items-center gap-3 border-b border-border px-4 py-3 ${c.id === id ? 'bg-primary-soft/60' : 'hover:bg-surface-2'}`}>
                {c.kind === 'direct' ? <Avatar name={c.other_name} photoPath={c.other_photo} fallbackUrl={c.other_avatar} size="md" />
                  : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary"><Users className="h-5 w-5" /></span>}
                <div className="min-w-0 flex-1"><p className={`truncate text-sm ${c.unread > 0 ? 'font-semibold' : ''}`}>{name(c)}</p>
                  <p className="truncate text-xs text-muted">{c.kind !== 'direct' && `${KIND[c.kind]} · `}{c.last_message_at ? formatDateTime(c.last_message_at) : 'Aucun message'}</p></div>
                {c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-ink">{c.unread}</span>}
              </Link>))}
          </div>
        </aside>
        <section className={`${id ? 'flex' : 'hidden md:flex'} min-h-0 flex-col`}>
          {id ? <Thread key={id} convId={id} conv={(convs.data ?? []).find((c) => c.id === id)} onRead={convs.reload} onBack={() => navigate('/messagerie')} />
            : <div className="m-auto p-6"><EmptyState title="Sélectionnez une conversation" /></div>}
        </section>
      </div>
      {newDirect && <NewDirect onClose={() => setNewDirect(false)} onOpen={(cid) => { setNewDirect(false); void convs.reload(); navigate(`/messagerie/${cid}`); }} />}
      {newGroup && <NewGroup onClose={() => setNewGroup(false)} onOpen={(cid) => { setNewGroup(false); void convs.reload(); navigate(`/messagerie/${cid}`); }} />}
    </>
  );
}

function Thread({ convId, conv, onRead, onBack }: { convId: string; conv?: Conv; onRead: () => Promise<void>; onBack: () => void }) {
  const { userId } = useAuth();
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const r = await supabase.from('messages').select('*').eq('conversation_id', convId).order('created_at').limit(500);
    if (r.error) { setError(errorMessage(r.error)); return; }
    setMsgs(r.data as Msg[]); setError(null);
    await supabase.rpc('conversation_mark_read', { p_conv: convId }); void onRead();
  }, [convId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
    const ch = supabase.channel(`conv-${convId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, () => void load()).subscribe();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 20_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(t); };
  }, [convId, load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs?.length]);

  const send = async () => {
    setBusy(true);
    try {
      const attachments = [];
      for (const f of files) {
        if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} dépasse 10 Mo`);
        const path = `${convId}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
        const up = await supabase.storage.from('message-files').upload(path, f, { contentType: f.type || 'application/octet-stream' });
        if (up.error) throw up.error;
        attachments.push({ path, name: f.name, size: f.size, type: f.type });
      }
      unwrap(await supabase.rpc('message_send', { p_conv: convId, p_body: text, p_attachments: attachments }));
      setText(''); setFiles([]); await load();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  const open = async (a: Msg['attachments'][number]) => {
    const { data, error: e } = await supabase.storage.from('message-files').createSignedUrl(a.path, 120);
    if (e || !data) toast('danger', errorMessage(e)); else window.open(data.signedUrl, '_blank', 'noopener');
  };
  const title = conv ? (conv.kind === 'direct' ? conv.other_name : conv.title) : 'Conversation';
  return (<>
    <header className="flex items-center gap-3 border-b border-border px-4 py-3">
      <button type="button" className="text-sm text-primary md:hidden" onClick={onBack}>← Retour</button>
      <p className="font-semibold">{title}</p>{conv && conv.kind !== 'direct' && <Badge>{KIND[conv.kind]}</Badge>}
    </header>
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-surface-2/50 p-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {!msgs ? <Spinner /> : msgs.length === 0 ? <p className="text-center text-sm text-muted">Aucun message. Écrivez le premier.</p> : msgs.map((m) => {
        const mine = m.author_id === userId;
        return (
          <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${mine ? 'rounded-br-sm bg-primary text-primary-ink' : 'rounded-bl-sm bg-surface'}`}>
              {!mine && <p className="mb-0.5 text-xs font-semibold text-primary">{m.author_name}</p>}
              {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
              {m.attachments.map((a) => <button key={a.path} type="button" onClick={() => void open(a)} className="mt-1 flex items-center gap-1 text-xs underline"><Paperclip className="h-3 w-3" />{a.name}</button>)}
              <p className={`mt-1 text-[10px] ${mine ? 'text-primary-ink/70' : 'text-muted'}`}>{formatDateTime(m.created_at)}</p>
            </div>
          </div>);
      })}
      <div ref={end} />
    </div>
    <footer className="border-t border-border p-3">
      {files.length > 0 && <p className="mb-2 flex flex-wrap gap-1">{files.map((f) => <Badge key={f.name}>{f.name}</Badge>)}<button type="button" className="text-xs text-danger" onClick={() => setFiles([])}>retirer</button></p>}
      <div className="flex items-end gap-2">
        <label className="cursor-pointer rounded-lg p-2 text-muted hover:bg-surface-2" aria-label="Joindre un fichier">
          <Paperclip className="h-5 w-5" /><input type="file" multiple className="sr-only" onChange={(e) => setFiles([...(e.target.files ?? [])])} /></label>
        <textarea aria-label="Message" className="field-input min-h-[44px] flex-1 resize-none" rows={1} placeholder="Écrire un message…" value={text} maxLength={4000}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim() || files.length) void send(); } }} />
        <Button loading={busy} disabled={!text.trim() && files.length === 0} onClick={() => void send()} aria-label="Envoyer"><Send /></Button>
      </div>
    </footer>
  </>);
}

function NewDirect({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const { userId } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const people = useQuery(async () => unwrap(await supabase.from('profiles').select('id, rp_name, discord_username, photo_path, avatar_url').eq('status', 'approved').order('rp_name')) as Pick<Profile, 'id' | 'rp_name' | 'discord_username' | 'photo_path' | 'avatar_url'>[], []);
  const list = useMemo(() => (people.data ?? []).filter((p) => p.id !== userId && `${p.rp_name ?? ''} ${p.discord_username ?? ''}`.toLowerCase().includes(q.toLowerCase())), [people.data, q, userId]);
  return (
    <Modal open title="Nouveau message" onClose={onClose}>
      <TextField label="Destinataire" placeholder="Nom…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">{list.map((p) => (
        <li key={p.id}><button type="button" className="flex w-full items-center gap-3 py-2 text-left hover:bg-surface-2" onClick={async () => {
          try { onOpen(unwrap(await supabase.rpc('conversation_open_direct', { p_other: p.id })) as string); } catch (e) { toast('danger', errorMessage(e)); }
        }}><Avatar name={p.rp_name ?? p.discord_username} photoPath={p.photo_path} fallbackUrl={p.avatar_url} size="sm" /><span className="text-sm">{p.rp_name ?? p.discord_username}</span></button></li>))}</ul>
    </Modal>
  );
}

function NewGroup({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const toast = useToast();
  const [kind, setKind] = useState('service');
  const [title, setTitle] = useState('');
  const [svc, setSvc] = useState<string[]>([]);
  const services = useQuery(async () => unwrap(await supabase.from('services').select('*').eq('active', true).order('sort_order')) as Service[], []);
  const ok = title.trim() && (kind === 'service' ? svc.length === 1 : svc.length >= 2);
  return (
    <Modal open title="Conversation de service" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!ok} onClick={async () => {
        try { onOpen(unwrap(await supabase.rpc('conversation_create', { p_kind: kind, p_title: title, p_services: svc, p_members: [] })) as string); } catch (e) { toast('danger', errorMessage(e)); }
      }}>Créer</Button></>}>
      <SelectField label="Type" value={kind} onChange={(e) => { setKind(e.target.value); setSvc([]); }}>
        <option value="service">Conversation d’un service</option><option value="inter_services">Conversation entre services</option></SelectField>
      <TextField label="Titre" required value={title} onChange={(e) => setTitle(e.target.value)} />
      <fieldset><legend className="field-label">{kind === 'service' ? 'Service' : 'Services (au moins deux)'}</legend>
        <div className="grid gap-1 sm:grid-cols-2">{(services.data ?? []).map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-sm"><input type={kind === 'service' ? 'radio' : 'checkbox'} name="svc" checked={svc.includes(s.id)}
            onChange={(e) => setSvc(kind === 'service' ? [s.id] : e.target.checked ? [...svc, s.id] : svc.filter((x) => x !== s.id))} />{s.name}</label>))}</div>
      </fieldset>
      <p className="text-xs text-muted">Tous les agents des services choisis participent automatiquement à la conversation.</p>
    </Modal>
  );
}
