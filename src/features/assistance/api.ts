import type { Attachment } from '@/components/ui/Attachments';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import type { ChatAction } from './actions';

export type ChatStatus = 'bot' | 'attente' | 'conseiller' | 'clos';
export interface ChatConfig { enabled: boolean; ai_enabled: boolean; online: boolean }
export interface Conversation {
  id: string; user_id: string; user_name: string; status: ChatStatus; assigned_name: string | null; created_at: string;
  last_message_at: string; closed_at: string | null; closed_by_name: string | null; user_read_at: string | null; staff_read_at: string | null;
}
export interface ChatMessage {
  id: string; conversation_id: string; sender: 'user' | 'bot' | 'conseiller' | 'systeme'; author_name: string | null; body: string; attachments?: Attachment[];
  ask_feedback: boolean; feedback: 'oui' | 'non' | null; created_at: string;
  action?: ChatAction | null; action_status?: 'propose' | 'fait' | 'annule' | 'echec' | null;
}

export const CONV_COLUMNS = 'id, user_id, user_name, status, assigned_name, created_at, last_message_at, closed_at, closed_by_name, user_read_at, staff_read_at';

// Réglages de l'assistance : gardés 5 minutes (relus par chaque page et par la bulle).
let configCache: { at: number; value: Promise<ChatConfig> } | null = null;
export async function chatConfig(): Promise<ChatConfig> {
  if (configCache && Date.now() - configCache.at < 300_000) return configCache.value;
  const value = (async () => unwrap(await supabase.rpc('chat_public_config')) as ChatConfig)();
  configCache = { at: Date.now(), value };
  value.catch(() => { configCache = null; });
  return value;
}

export async function loadMessages(conversation: string): Promise<ChatMessage[]> {
  return unwrap(await supabase.from('chat_messages').select('id, conversation_id, sender, author_name, body, ask_feedback, feedback, created_at, action, action_status, attachments')
    .eq('conversation_id', conversation).order('created_at')) as ChatMessage[];
}

export const STATUS_LABEL: Record<ChatStatus, string> = {
  bot: 'Assistant automatique', attente: 'En attente d’un conseiller', conseiller: 'Avec un conseiller', clos: 'Terminée',
};

export function transcript(c: Pick<Conversation, 'user_name' | 'created_at'>, messages: ChatMessage[]): string {
  const who = (m: ChatMessage) => m.sender === 'user' ? c.user_name : m.sender === 'bot' ? 'Assistant' : m.sender === 'systeme' ? '—' : `Conseiller ${m.author_name ?? ''}`.trim();
  const time = (s: string) => new Date(s).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
  return [`Transcription — conversation de ${c.user_name} (${time(c.created_at)})`, '',
    ...messages.map((m) => `[${time(m.created_at)}] ${who(m)} : ${m.body}`)].join('\n');
}
