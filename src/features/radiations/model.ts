// Radiations : types, libellés et accès.
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';

export type RadType = 'totale' | 'fpe' | 'secours' | 'force_ordre';
export type RadStatus = 'en_attente' | 'complement' | 'validee' | 'refusee' | 'annulee';

export interface Radiation {
  id: string; ref: string; account_id: string; target_name: string; target_discord_id: string;
  requested_type: RadType; type: RadType; all_characters: boolean; reasons: string; links: string[];
  status: RadStatus; decision_note: string | null; decided_at: string | null; decided_by_name: string | null;
  created_at: string; created_by_name: string | null; updated_at: string;
}
export interface RadMessage {
  id: string; request_id: string; kind: 'message' | 'systeme'; author_name: string | null; author_account_id: string | null;
  author_prefecture: boolean; body: string; created_at: string;
}
export interface RadFile { id: string; request_id: string; message_id: string | null; path: string; name: string; mime: string; size: number; uploaded_by_name: string | null; created_at: string }
export interface RadAccount { account_id: string; name: string; level: 'voir' | 'demander'; responsable: boolean }
export interface RadMe { prefecture: 'manage' | 'read' | null; accounts: RadAccount[] }

export const TYPES: Record<RadType, string> = { totale: 'Radiation totale', fpe: 'FPE', secours: 'Secours', force_ordre: 'Forces de l’ordre' };
export const TYPE_HELP: Record<RadType, string> = {
  totale: 'Tous les métiers publics et l’ensemble des services', fpe: 'Fonction publique', secours: 'Services de secours', force_ordre: 'Forces de l’ordre',
};
export const STATUS: Record<RadStatus, { label: string; tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral' }> = {
  en_attente: { label: 'En attente', tone: 'warning' }, complement: { label: 'Complément demandé', tone: 'info' },
  validee: { label: 'Validée', tone: 'success' }, refusee: { label: 'Refusée', tone: 'danger' }, annulee: { label: 'Annulée', tone: 'neutral' },
};

export const radiationMe = async () => unwrap(await supabase.rpc('radiation_me')) as RadMe;
export const canRequest = (me: RadMe) => me.prefecture === 'manage' || me.accounts.some((a) => a.level === 'demander');
export const canTalk = (me: RadMe) => me.prefecture === 'manage' || canRequest(me);

export const BUCKET = 'radiations';
export const ACCEPT = 'image/*,video/*,audio/*,application/pdf';
export const MAX_SIZE = 50 * 1024 * 1024;

/** Envoie les fichiers dans le stockage puis les rattache à la demande (et au message). */
export async function uploadFiles(requestId: string, files: File[], messageId: string | null = null): Promise<number> {
  let n = 0;
  for (const f of files) {
    if (f.size > MAX_SIZE) throw new Error(`« ${f.name} » dépasse 50 Mo.`);
    const ext = (f.name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
    const path = `${requestId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream' });
    if (error) throw error;
    unwrap(await supabase.rpc('radiation_file_add', { p_request: requestId, p_message: messageId, p_path: path, p_name: f.name, p_mime: f.type || 'application/octet-stream', p_size: f.size }));
    n += 1;
  }
  return n;
}

/** Liens saisis un par ligne (http/https uniquement). */
export function parseLinks(text: string): string[] {
  return text.split(/\s+/).map((s) => s.trim()).filter((s) => /^https?:\/\/\S+$/i.test(s));
}

export function matches(r: Radiation, q: string, serviceName: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [r.ref, r.target_name, r.target_discord_id, serviceName, TYPES[r.type]].some((v) => v.toLowerCase().includes(s));
}
