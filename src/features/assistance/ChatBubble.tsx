import { useCallback, useEffect, useRef, useState } from 'react';
import { AttachPicker, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Headset, MessageCircle, Send, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/Button';
import { chatConfig, CONV_COLUMNS, loadMessages, type ChatConfig, type ChatMessage, type Conversation } from './api';
import { MessageList } from './MessageList';
import { ActionCard } from './ActionCard';
import { runChatAction } from './actions';

const WELCOME: ChatMessage = {
  id: 'bienvenue', conversation_id: '', sender: 'bot', author_name: null, ask_feedback: false, feedback: null, created_at: new Date().toISOString(),
  body: 'Bonjour ! Je suis l’assistant de la Préfecture. Posez votre question sur le site ou ses informations (entreprises, crises, vos contrats…), ou demandez-moi de faire quelque chose : je vous propose l’action et je ne fais rien sans votre confirmation. Si ma réponse ne vous aide pas, un conseiller peut prendre le relais.',
};

/** Bulle d'assistance en bas à droite de toutes les pages (retirée si l'administrateur désactive le chatbot). */
export function ChatBubble() {
  const { session, userId, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const viewport = useVisualViewport(open);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Clavier ouvert ou fermé : on garde le dernier message visible.
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [viewport?.height]);

  // Configuration (bulle affichée, conseiller en ligne) : au chargement puis chaque minute.
  useEffect(() => {
    let alive = true;
    const load = () => chatConfig().then((c) => { if (alive) setConfig(c); }).catch(() => undefined);
    void load();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, open ? 20000 : 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, [open, session]);

  // Ouverture depuis une notification (?chat=1).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('chat') === '1') {
      setOpen(true);
      params.delete('chat');
      navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, { replace: true });
    }
  }, [location.search, location.pathname, navigate]);

  // Dernière conversation de la personne (elle survit à la déconnexion).
  const refresh = useCallback(async () => {
    if (!userId) { setConv(null); setMessages([]); return; }
    const rows = unwrap(await supabase.from('chat_conversations').select(CONV_COLUMNS).eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(1)) as Conversation[];
    const c = rows[0] ?? null;
    setConv(c);
    if (c && open) setMessages(await loadMessages(c.id));
  }, [userId, open]);

  useEffect(() => {
    if (!config?.enabled || !userId) return;
    void refresh().catch(() => undefined);
    const t = window.setInterval(() => { if (!document.hidden) void refresh().catch(() => undefined); }, open ? 4000 : 30000);
    return () => window.clearInterval(t);
  }, [config?.enabled, userId, open, refresh]);

  const unread = !!conv && conv.status !== 'clos' && conv.last_message_at > (conv.user_read_at ?? '');
  useEffect(() => {
    if (open && conv && unread) void supabase.rpc('chat_mark_read', { p_conv: conv.id }).then(() => undefined);
  }, [open, conv, unread]);

  // Masquée dans l'Espace chatbot : les conseillers y répondent déjà (et elle couvrirait la zone de réponse).
  if (!config?.enabled || location.pathname.startsWith('/assistance')) return null;

  const active = conv && conv.status !== 'clos' ? conv : null;
  const shown = conv ? messages : [];
  const lastBot = [...shown].reverse().find((m) => m.sender === 'bot' || m.sender === 'conseiller');

  const run = async (key: string, fn: () => PromiseLike<unknown>) => {
    setBusy(key); setError(null);
    try { await fn(); await refresh(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };

  const send = () => run('send', async () => {
    const body = draft.trim();
    if (!body && !files.length) return;
    const att = await uploadAttachments(files);
    const res = unwrap(await supabase.rpc('chat_send', { p_body: body || '(pièce jointe)', p_attachments: att.length ? att : null })) as { conversation: string; status: string };
    setDraft(''); setFiles([]);
    const c = { ...(active ?? { status: 'bot' }), id: res.conversation } as Conversation;
    setConv(c);
    setMessages(await loadMessages(res.conversation));
    if (res.status === 'bot') {
      setBusy('bot');
      const { error: err } = await supabase.functions.invoke('chatbot', { body: { conversation: res.conversation } });
      if (err) throw new Error('L’assistant ne répond pas pour le moment. Vous pouvez parler à un conseiller.');
    }
  });

  // Action proposée par l'assistant : exécutée avec les droits de la personne après confirmation.
  const confirmAction = (m: ChatMessage) => run(`act-${m.id}`, async () => {
    let res: { note: string; goto?: string };
    try { res = await runChatAction(m.action!, profile?.access_kind === 'citoyen' && profile.status !== 'approved'); }
    catch (e) {
      const msg = errorMessage(e);
      await supabase.rpc('chat_action_set', { p_message: m.id, p_status: 'echec', p_note: msg });
      throw new Error(`Action non effectuée : ${msg}`);
    }
    unwrap(await supabase.rpc('chat_action_set', { p_message: m.id, p_status: 'fait', p_note: res.note }));
    if (active) setMessages(await loadMessages(active.id));
    if (res.goto) { navigate(res.goto); if (isPhone()) setOpen(false); }
  });
  const cancelAction = (m: ChatMessage) => run(`act-${m.id}`, async () => {
    unwrap(await supabase.rpc('chat_action_set', { p_message: m.id, p_status: 'annule' }));
    if (active) setMessages(await loadMessages(active.id));
  });
  const feedback = (m: ChatMessage, ok: boolean) => run(`fb-${m.id}`, () => supabase.rpc('chat_feedback', { p_message: m.id, p_ok: ok }).then(unwrap));
  const escalate = () => active && run('esc', () => supabase.rpc('chat_escalate', { p_conv: active.id }).then(unwrap));
  const close = () => active && run('close', () => supabase.rpc('chat_close', { p_conv: active.id }).then(unwrap));

  const statusLine = active?.status === 'conseiller' ? `Vous discutez avec ${active.assigned_name ?? 'un conseiller'}`
    : active?.status === 'attente' ? (config.online ? 'Un conseiller est en ligne : il va vous répondre.' : 'Tous nos conseillers sont hors ligne, ils vous répondront plus tard.')
    : config.online ? 'Un conseiller est en ligne' : 'Tous nos conseillers sont hors ligne, ils répondront plus tard';

  const askFeedback = lastBot && lastBot.sender === 'bot' && lastBot.ask_feedback && !lastBot.feedback && active?.status === 'bot' && busy !== 'bot';

  return (
    <>
      {open && (
        <section role="dialog" aria-label="Assistance" style={viewport ? { top: viewport.top, height: viewport.height } : undefined}
          className="fixed inset-x-0 top-0 z-50 flex h-dvh flex-col overflow-hidden border-border bg-surface shadow-2xl sm:inset-x-auto sm:top-auto sm:bottom-20 sm:right-4 sm:z-40 sm:h-[min(34rem,calc(100dvh-7rem))] sm:w-[min(24rem,calc(100vw-2rem))] sm:rounded-2xl sm:border">
          <header className="flex items-start gap-3 border-b border-border bg-primary px-4 py-3 text-primary-ink">
            <Headset className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Assistance</p>
              <p className="flex items-start gap-1.5 text-xs opacity-90">
                <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${config.online ? 'bg-emerald-400' : 'bg-slate-300'}`} aria-hidden />
                <span>{statusLine}</span>
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fermer la fenêtre" className="rounded-md p-1 hover:bg-white/15"><X className="h-4 w-4" /></button>
          </header>

          {!session ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
              <p>Connectez-vous pour discuter avec l’assistance de la Préfecture.</p>
              <Link to="/connexion" onClick={() => setOpen(false)} className="font-medium text-primary underline">Se connecter</Link>
            </div>
          ) : (
            <>
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
                <MessageList messages={shown} mine="user" onNavigate={() => setOpen(false)}
                  renderAction={(m) => <ActionCard m={m} busy={busy === `act-${m.id}`}
                    onConfirm={active ? () => void confirmAction(m) : undefined} onCancel={() => void cancelAction(m)} />}
                  empty={<>
                    <MessageList messages={[WELCOME]} mine="user" />
                    <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-[11px] text-muted">
                      L’assistant consulte uniquement ce que votre compte peut voir sur le site ; il peut vous proposer une action, effectuée seulement si vous la confirmez, avec les droits de votre compte. Ne lui donnez jamais de mot de passe ni d’information personnelle réelle.
                    </p>
                  </>}
                  after={<>
                    {busy === 'bot' && <p className="px-1 text-xs italic text-muted">L’assistant écrit…</p>}
                    {askFeedback && (
                      <div className="rounded-xl border border-border p-2.5 text-sm">
                        <p className="mb-2 font-medium">Cette réponse vous convient-elle ?</p>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="secondary" loading={busy === `fb-${lastBot.id}`} onClick={() => void feedback(lastBot, true)}>Oui, merci</Button>
                          <Button size="sm" onClick={() => void feedback(lastBot, false)} disabled={!!busy}><Headset /> Parler à un conseiller</Button>
                        </div>
                      </div>
                    )}
                    {conv?.status === 'clos' && shown.length > 0 && (
                      <p className="rounded-lg bg-surface-2 px-3 py-2 text-center text-xs text-muted">
                        Conversation terminée. La transcription est enregistrée. Écrivez un message pour en commencer une nouvelle.
                      </p>
                    )}
                  </>} />
              </div>
              {error && <p role="alert" className="border-t border-border bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
              {active && (
                <div className="flex flex-wrap gap-2 border-t border-border px-3 pt-2">
                  {active.status === 'bot' && !askFeedback && <Button size="sm" variant="secondary" loading={busy === 'esc'} disabled={!!busy && busy !== 'esc'} onClick={() => void escalate()}><Headset /> Parler à un conseiller</Button>}
                  <Button size="sm" variant="ghost" loading={busy === 'close'} disabled={!!busy && busy !== 'close'} onClick={() => void close()}>Terminer la conversation</Button>
                </div>
              )}
              {files.length > 0 && <div className="px-3 pt-2"><PendingFiles files={files} onChange={setFiles} /></div>}
              <form className="flex items-end gap-2 p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                <AttachPicker files={files} onChange={setFiles} disabled={!!busy} compact />
                <textarea ref={inputRef} rows={1} value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} aria-label="Votre message"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                  placeholder={active?.status === 'bot' || !active ? 'Posez votre question…' : 'Votre message au conseiller…'}
                  className="field-input max-h-28 min-h-10 flex-1 resize-none py-2" />
                <Button type="submit" aria-label="Envoyer" loading={busy === 'send' || busy === 'bot'} disabled={(!draft.trim() && !files.length) || !!busy}><Send /></Button>
              </form>
            </>
          )}
        </section>
      )}
      <button type="button" onClick={() => { setOpen((o) => !o); if (!isPhone()) setTimeout(() => inputRef.current?.focus(), 50); }}
        aria-label={open ? 'Fermer l’assistance' : 'Ouvrir l’assistance'} aria-expanded={open}
        className={`fixed bottom-4 right-4 z-40 h-14 w-14 ${open ? 'hidden sm:flex' : 'flex'} items-center justify-center rounded-full bg-primary text-primary-ink shadow-lg fx-press hover:bg-primary/90 print:hidden`}>
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        {!open && unread && <span className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-danger" aria-label="Nouveau message" />}
      </button>
    </>
  );
}

const isPhone = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)').matches;

/** Sur téléphone, la fenêtre suit la partie visible de l'écran : elle remonte au-dessus du clavier. */
function useVisualViewport(active: boolean): { top: number; height: number } | null {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) { setBox(null); return; }
    const update = () => setBox(isPhone() ? { top: vv.offsetTop, height: vv.height } : null);
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, [active]);
  return box;
}
