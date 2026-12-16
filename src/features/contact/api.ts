import type { Attachment } from '@/components/ui/Attachments';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';

export type ContactKind = 'citoyen' | 'entreprise' | 'service';
export type ContactStatus = 'attente' | 'repondu' | 'clos';
export interface ContactIdentity { kind: ContactKind; id: string | null; label: string }
export interface MyThread {
  id: string; ref: string; as_kind: ContactKind; requester_label: string; requester_name: string; service: string | null; subject: string;
  status: ContactStatus; created_at: string; last_message_at: string; unread: boolean; mine: boolean;
}
export interface InboxThread {
  id: string; ref: string; as_kind: ContactKind; requester_label: string; requester_name: string; discord_username: string | null;
  service_id: string | null; service: string | null; subject: string; status: ContactStatus; assigned_name: string | null;
  created_at: string; last_message_at: string; unread: boolean; messages: number;
}
export interface ContactMessage { id: string; thread_id: string; from_staff: boolean; author_name: string | null; body: string; created_at: string; attachments: Attachment[] }

export const KIND_LABEL: Record<ContactKind, string> = { citoyen: 'Citoyen', entreprise: 'Entreprise', service: 'Service public' };
export const STATUS: Record<ContactStatus, { requester: string; staff: string; tone: 'warning' | 'success' | 'neutral' | 'info' }> = {
  attente: { requester: 'En attente de réponse', staff: 'À traiter', tone: 'warning' },
  repondu: { requester: 'Réponse reçue', staff: 'Répondu', tone: 'success' },
  clos: { requester: 'Clos', staff: 'Clos', tone: 'neutral' },
};

export async function loadContactMessages(thread: string): Promise<ContactMessage[]> {
  return unwrap(await supabase.from('contact_messages').select('id, thread_id, from_staff, author_name, body, created_at, attachments')
    .eq('thread_id', thread).order('created_at')) as ContactMessage[];
}
