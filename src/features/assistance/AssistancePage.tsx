import { useCallback, useEffect, useState } from 'react';
import { AttachPicker, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, Headset, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { unwrap, useQuery } from '@/lib/useQuery';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { Card, PageHeader } from '@/components/ui/Card';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { TextArea, TextField } from '@/components/ui/Field';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { downloadBytes } from '@/components/ui/OfficeViewer';
import { chatConfig, CONV_COLUMNS, loadMessages, STATUS_LABEL, transcript, type ChatMessage, type ChatStatus, type Conversation } from './api';
import { MessageList } from './MessageList';
import { ActionCard } from './ActionCard';

interface InboxRow { id: string; user_name: string; status: ChatStatus; assigned_name: string | null; created_at: string; last_message_at: string;
  closed_at: string | null; closed_by_name: string | null; unread: boolean; last_body: string | null; messages: number }
interface Advisor { name: string; available: boolean; online: boolean; last_seen_at: string | null }
interface Faq { id: string; question: string; keywords: string; answer: string; link: string | null; active: boolean }

type Tab = 'encours' | 'historique' | 'faq' | 'reglages';
const STATUS_TONE: Record<ChatStatus, 'warning' | 'info' | 'neutral' | 'success'> = { attente: 'warning', conseiller: 'info', bot: 'neutral', clos: 'success' };

export function AssistancePage() {
  const { can } = useAuth();
  const isAdvisor = can({ any: ['chat.conseiller'] });
  const isAdmin = can({ any: ['chat.admin', 'admin.settings'] });
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('encours');
  const selected = params.get('c');
  const select = (id: string | null) => setParams(id ? { c: id } : {}, { replace: true });
  const tabs: [Tab, string, string][] = [['encours', 'En cours', 'En cours'], ['historique', 'Historique', 'Historique'],
    ...(isAdmin ? [['faq', 'Réponses automatiques', 'Réponses'], ['reglages', 'Réglages', 'Réglages']] as [Tab, string, string][] : [])];
  // Sur téléphone, une conversation ouverte occupe tout l'écran (en-tête, présence et onglets masqués).
  const chatOpen = !!selected && (tab === 'encours' || tab === 'historique');
  const desktopOnly = chatOpen ? 'hidden lg:block' : '';

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className={desktopOnly}><PageHeader eyebrow="Assistance" title="Espace chatbot" subtitle="Conversations des conseillers, transcriptions et réglages de la bulle d’assistance." /></div>
      {isAdvisor && <div className={desktopOnly}><Availability /></div>}
      <div role="tablist" aria-label="Rubriques" className={`-mx-4 flex overflow-x-auto border-b border-border px-4 sm:mx-0 sm:px-0 ${desktopOnly}`}>
        {tabs.map(([t, label, short]) => (
          <button key={t} role="tab" aria-selected={tab === t} aria-label={label} onClick={() => { setTab(t); select(null); }}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
            <span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span>
          </button>
        ))}
      </div>
      {(tab === 'encours' || tab === 'historique') && <Inbox closed={tab === 'historique'} selected={selected} onSelect={select} canReply={isAdvisor} />}
      {tab === 'faq' && isAdmin && <FaqTab />}
      {tab === 'reglages' && isAdmin && <SettingsTab />}
    </div>
  );
}

function Availability() {
  const toast = useToast();
  const [state, setState] = useState<{ available: boolean; online: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const advisors = useQuery(async () => unwrap(await supabase.rpc('chat_advisors')) as Advisor[], []);
  const { reload } = advisors;
  // Présence : battement toutes les minutes tant que la page est ouverte.
  useEffect(() => {
    let alive = true;
    const beat = () => supabase.rpc('chat_heartbeat').then(({ data }) => { if (alive && data) setState(data as typeof state); });
    void beat();
    const t = window.setInterval(() => { if (!document.hidden) { void beat(); void reload(); } }, 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, [reload]);
  const toggle = async () => {
    setBusy(true);
    try { setState(unwrap(await supabase.rpc('chat_set_available', { p_on: !state?.available })) as typeof state); await reload(); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  const online = (advisors.data ?? []).filter((a) => a.online);
  return (
    <Card padded>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-medium">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state?.available ? 'bg-success' : 'bg-muted'}`} aria-hidden />
            {state?.available ? 'Vous êtes en ligne' : 'Vous êtes hors ligne'}
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {online.length ? `Conseillers en ligne : ${online.map((a) => a.name).join(', ')}.` : 'Aucun conseiller en ligne.'}
            <span className="hidden sm:inline"> Votre présence reste active tant que cette page est ouverte.</span>
          </p>
        </div>
        <Button className="w-full sm:w-auto" variant={state?.available ? 'secondary' : 'primary'} loading={busy} onClick={() => void toggle()}>
          <Headset /> {state?.available ? 'Passer hors ligne' : 'Me mettre en ligne'}
        </Button>
      </div>
    </Card>
  );
}

function Inbox({ closed, selected, onSelect, canReply }: { closed: boolean; selected: string | null; onSelect: (id: string | null) => void; canReply: boolean }) {
  const list = useQuery(async () => unwrap(await supabase.rpc('chat_inbox', { p_closed: closed, p_limit: 200 })) as InboxRow[], [closed]);
  const { reload } = list;
  useEffect(() => { const t = window.setInterval(() => { if (!document.hidden) void reload(); }, closed ? 60000 : 8000); return () => window.clearInterval(t); }, [reload, closed]);
  const rows = list.data ?? [];
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <Card padded={false} className={selected ? 'hidden lg:block' : ''}>
        {list.loading && !list.data ? <Spinner /> : rows.length === 0
          ? <div className="p-4"><EmptyState title={closed ? 'Aucune transcription' : 'Aucune conversation en cours'} /></div>
          : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onSelect(r.id)}
                    className={`w-full px-4 py-3 text-left hover:bg-surface-2 ${selected === r.id ? 'bg-surface-2' : ''}`}>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium">{r.user_name}</span>
                      {r.unread && <span className="h-2 w-2 rounded-full bg-danger" aria-label="Non lu" />}
                      <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted">{r.last_body ?? '—'}</span>
                    <span className="block text-[11px] text-muted">{formatDateTime(closed ? r.closed_at : r.last_message_at)}{r.assigned_name ? ` · ${r.assigned_name}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        {list.error && <div className="p-4"><Alert tone="danger">{list.error}</Alert></div>}
      </Card>
      {selected ? <ConversationPane id={selected} onBack={() => onSelect(null)} canReply={canReply} onChange={() => void reload()} />
        : <div className="hidden lg:block"><EmptyState title="Choisissez une conversation" /></div>}
    </div>
  );
}

function ConversationPane({ id, onBack, canReply, onChange }: { id: string; onBack: () => void; canReply: boolean; onChange: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const q = useQuery(async () => {
    const c = unwrap(await supabase.from('chat_conversations').select(CONV_COLUMNS).eq('id', id).maybeSingle()) as Conversation | null;
    return { c, messages: c ? await loadMessages(id) : [] as ChatMessage[] };
  }, [id]);
  const { reload } = q;
  const c = q.data?.c;
  useEffect(() => {
    if (c?.status === 'clos') return;
    const t = window.setInterval(() => { if (!document.hidden) void reload(); }, 4000);
    return () => window.clearInterval(t);
  }, [reload, c?.status]);
  const lastUser = q.data?.messages.filter((m) => m.sender === 'user').at(-1)?.created_at ?? '';
  useEffect(() => {
    if (c && c.status !== 'clos' && lastUser > (c.staff_read_at ?? '')) void supabase.rpc('chat_mark_read', { p_conv: c.id }).then(() => onChange());
  }, [c, lastUser, onChange]);

  const act = useCallback(async (key: string, fn: () => PromiseLike<unknown>) => {
    setBusy(key);
    try { await fn(); await reload(); onChange(); } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  }, [reload, onChange, toast]);

  if (q.loading && !q.data) return <Card><Spinner /></Card>;
  if (!c) return <Card><EmptyState title="Conversation introuvable" /></Card>;
  const msgs = q.data?.messages ?? [];
  const open = c.status !== 'clos';
  const download = () => downloadBytes(new TextEncoder().encode(transcript(c, msgs)), 'text/plain;charset=utf-8',
    `transcription-${c.user_name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${c.created_at.slice(0, 10)}.txt`);

  return (
    <Card padded={false} className="flex h-[calc(100dvh-7.5rem)] flex-col lg:h-auto lg:min-h-[28rem]">
      <div className="space-y-2 border-b border-border px-4 py-3">
        <div className="flex items-start gap-2">
          <button type="button" onClick={onBack} className="rounded-md p-1 hover:bg-surface-2 lg:hidden" aria-label="Retour à la liste"><ArrowLeft className="h-4 w-4" /></button>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{c.user_name}</p>
            <p className="text-xs text-muted">Ouverte le {formatDateTime(c.created_at)}{c.closed_at ? ` · terminée le ${formatDateTime(c.closed_at)}${c.closed_by_name ? ` par ${c.closed_by_name}` : ''}` : ''}</p>
          </div>
          <Badge tone={STATUS_TONE[c.status]}>{c.status === 'conseiller' && c.assigned_name ? `Avec ${c.assigned_name}` : STATUS_LABEL[c.status]}</Badge>
        </div>
        <div className="flex gap-2">
          {open && canReply && c.status !== 'conseiller' && <Button size="sm" className="flex-1 sm:flex-none" loading={busy === 'take'} onClick={() => void act('take', () => supabase.rpc('chat_take', { p_conv: c.id }).then(unwrap))}>Prendre en charge</Button>}
          <Button size="sm" variant="secondary" onClick={download} aria-label="Télécharger la transcription"><Download /> <span className="hidden sm:inline">Transcription</span></Button>
          {open && <Button size="sm" variant="danger" onClick={() => setConfirmClose(true)}>Terminer</Button>}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4 lg:max-h-[60vh]">
        <MessageList renderAction={(m) => <ActionCard m={m} />} messages={msgs} mine="staff" userName={c.user_name} />
      </div>
      {open && canReply && (
        <div className="border-t border-border">
        {files.length > 0 && <div className="px-3 pt-2"><PendingFiles files={files} onChange={setFiles} /></div>}
        <form className="flex items-end gap-2 p-3" onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (body || files.length) void act('reply', async () => {
            const att = await uploadAttachments(files);
            unwrap(await supabase.rpc('chat_reply', { p_conv: c.id, p_body: body || '(pièce jointe)', p_attachments: att.length ? att : null }));
            setDraft(''); setFiles([]);
          });
        }}>
          <AttachPicker files={files} onChange={setFiles} disabled={!!busy} compact />
          <textarea aria-label="Réponse" rows={2} value={draft} maxLength={4000} onChange={(e) => setDraft(e.target.value)} placeholder="Votre réponse…"
            className="field-input max-h-32 min-h-10 min-w-0 flex-1 resize-none py-2"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <Button type="submit" aria-label="Envoyer" loading={busy === 'reply'} disabled={!draft.trim() && !files.length}><Send /></Button>
        </form>
        </div>
      )}
      <ConfirmDialog open={confirmClose} title="Terminer la conversation" confirmLabel="Terminer" tone="danger"
        message="La personne en est informée. La transcription reste dans l’historique."
        onClose={() => setConfirmClose(false)} onConfirm={() => act('close', () => supabase.rpc('chat_close', { p_conv: c.id }).then(unwrap)).then(() => setConfirmClose(false))} />
    </Card>
  );
}

function FaqTab() {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.from('chat_faq').select('id, question, keywords, answer, link, active').order('question')) as Faq[], []);
  const [edit, setEdit] = useState<Partial<Faq> | null>(null);
  const [del, setDel] = useState<Faq | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      unwrap(await supabase.rpc('chat_faq_save', { p_id: edit.id ?? null, p_question: edit.question ?? '', p_keywords: edit.keywords ?? '',
        p_answer: edit.answer ?? '', p_link: edit.link ?? '', p_active: edit.active ?? true }));
      setEdit(null); await q.reload(); toast('success', 'Réponse enregistrée');
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Réponses automatiques" description="L’assistant s’en sert en priorité (et seules elles sont utilisées si l’assistant IA est désactivé ou sans clé)."
      actions={<Button size="sm" onClick={() => setEdit({ active: true })}><Plus /> Ajouter</Button>}>
      {q.error && <Alert tone="danger">{q.error}</Alert>}
      {(q.data ?? []).length === 0 && !q.loading && <EmptyState title="Aucune réponse automatique" />}
      <ul className="divide-y divide-border">
        {(q.data ?? []).map((f) => (
          <li key={f.id} className="flex items-start gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{f.question} {!f.active && <Badge>Désactivée</Badge>}</p>
              <p className="whitespace-pre-wrap text-sm text-muted">{f.answer}</p>
              {(f.link || f.keywords) && <p className="mt-1 text-xs text-muted">{f.link && <>Page : {f.link}</>}{f.link && f.keywords && ' · '}{f.keywords && <>Mots-clés : {f.keywords}</>}</p>}
            </div>
            <Button size="sm" variant="ghost" aria-label="Modifier" onClick={() => setEdit(f)}><Pencil /></Button>
            <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => setDel(f)}><Trash2 /></Button>
          </li>
        ))}
      </ul>
      <Modal open={!!edit} title={edit?.id ? 'Modifier la réponse' : 'Nouvelle réponse automatique'} onClose={() => setEdit(null)}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Annuler</Button><Button loading={busy} onClick={() => void save()}>Enregistrer</Button></>}>
        {edit && (
          <div className="space-y-3">
            <TextField label="Question" value={edit.question ?? ''} maxLength={300} onChange={(e) => setEdit({ ...edit, question: e.target.value })} />
            <TextField label="Mots-clés" hint="Séparés par des espaces : aident à retrouver la réponse." value={edit.keywords ?? ''} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
            <TextArea label="Réponse" rows={4} value={edit.answer ?? ''} maxLength={3000} onChange={(e) => setEdit({ ...edit, answer: e.target.value })} />
            <TextField label="Page du site (facultatif)" placeholder="/mes-contrats" value={edit.link ?? ''} onChange={(e) => setEdit({ ...edit, link: e.target.value })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
          </div>
        )}
      </Modal>
      <ConfirmDialog open={!!del} title="Supprimer la réponse" confirmLabel="Supprimer" tone="danger" message={del?.question ?? ''}
        onClose={() => setDel(null)} onConfirm={async () => {
          try { unwrap(await supabase.rpc('chat_faq_delete', { p_id: del!.id })); setDel(null); await q.reload(); }
          catch (e) { toast('danger', errorMessage(e)); }
        }} />
    </Card>
  );
}

function SettingsTab() {
  const toast = useToast();
  const q = useQuery(chatConfig, []);
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (key: 'enabled' | 'ai_enabled', value: boolean) => {
    setBusy(key);
    try {
      unwrap(await supabase.rpc('chat_admin_set', { p_enabled: key === 'enabled' ? value : null, p_ai_enabled: key === 'ai_enabled' ? value : null }));
      await q.reload();
      toast('success', key === 'enabled' ? (value ? 'Bulle d’assistance affichée' : 'Bulle d’assistance retirée du site') : (value ? 'Assistant IA activé' : 'Assistant IA désactivé'));
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  const log = useQuery(async () => unwrap(await supabase.rpc('chat_bot_status')) as { created_at: string; source: 'ia' | 'faq'; error: string | null }[], []);
  const c = q.data;
  if (!c) return q.error ? <Alert tone="danger">{q.error}</Alert> : <Spinner />;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Chatbot" description="La bulle en bas à droite de toutes les pages.">
        <p className="mb-3 text-sm">{c.enabled ? 'Le chatbot est activé : la bulle est visible sur toutes les pages.' : 'Le chatbot est désactivé : la bulle est retirée du site.'}</p>
        <Button variant={c.enabled ? 'danger' : 'primary'} loading={busy === 'enabled'} onClick={() => void set('enabled', !c.enabled)}>
          {c.enabled ? 'Désactiver le chatbot' : 'Activer le chatbot'}
        </Button>
      </Card>
      <Card title="Assistant IA (Gemini)" description="Répond aux questions sur le site et ses informations.">
        <p className="mb-3 text-sm">{c.ai_enabled ? 'Activé. Sans clé Gemini configurée, seules les réponses automatiques sont utilisées.' : 'Désactivé : seules les réponses automatiques sont utilisées.'}</p>
        <Button variant="secondary" loading={busy === 'ai_enabled'} onClick={() => void set('ai_enabled', !c.ai_enabled)}>
          {c.ai_enabled ? 'Désactiver l’IA' : 'Activer l’IA'}
        </Button>
        <p className="mt-3 text-xs text-muted">L’assistant consulte les données du site avec les droits de la personne qui lui écrit (ce qu’elle voit déjà sur le site), en lecture seule. Les identifiants Discord, e-mails et fichiers ne sont jamais transmis, ni les messageries privées.
          La clé se règle dans Supabase (Edge Functions → Secrets, nom GEMINI_API_KEY), jamais dans le site.</p>
      </Card>
      <Card title="Dernières réponses de l’assistant" description="Pour vérifier que l’IA répond bien (sinon, la raison s’affiche)." className="lg:col-span-2">
        {(log.data ?? []).length === 0 ? <p className="text-sm text-muted">Aucune réponse pour le moment.</p> : (
          <ul className="divide-y divide-border text-sm">
            {(log.data ?? []).map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                <span className="text-xs text-muted">{formatDateTime(l.created_at)}</span>
                <Badge tone={l.source === 'ia' ? 'success' : 'neutral'}>{l.source === 'ia' ? 'IA' : 'Réponses automatiques'}</Badge>
                {l.error && <span className="min-w-0 break-words text-xs text-danger">IA indisponible : {l.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
