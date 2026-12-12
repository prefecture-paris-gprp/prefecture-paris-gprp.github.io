import { supabase } from '@/lib/supabase';

export type PostKind = 'information' | 'arrete';
export type PostStatus = 'brouillon' | 'publie' | 'archive' | 'abroge';
export type ArreteState = 'en_vigueur' | 'a_venir' | 'expire' | 'abroge';
export interface PostFile { path: string; name: string; mime: string; size: number }
/** Arrêté au modèle officiel : visas, bloc de signature, date de signature, numéro souhaité (brouillon). */
export interface ArreteModel { visas?: string; qualite?: string; faitLe?: string; numero?: string }

export interface CitizenPost {
  id: string; kind: PostKind; ref: string | null; title: string; summary: string | null; body: string; category: string | null;
  files: PostFile[]; pinned: boolean; effective_from: string | null; effective_until: string | null; signed_by: string | null;
  published_at: string | null; ended_at: string | null; end_reason: string | null; model: ArreteModel | null;
}
export interface PublicPost extends CitizenPost { state: ArreteState | PostStatus }
export interface StaffPost extends CitizenPost { status: PostStatus; created_at: string; updated_at: string }

export const ARRETE_STATE: Record<ArreteState, { label: string; tone: 'success' | 'info' | 'neutral' | 'danger' }> = {
  en_vigueur: { label: 'En vigueur', tone: 'success' },
  a_venir: { label: 'À venir', tone: 'info' },
  expire: { label: 'Expiré', tone: 'neutral' },
  abroge: { label: 'Abrogé', tone: 'danger' },
};
export const POST_STATUS: Record<PostStatus, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  brouillon: { label: 'Brouillon', tone: 'warning' },
  publie: { label: 'Publié', tone: 'success' },
  archive: { label: 'Archivé', tone: 'neutral' },
  abroge: { label: 'Abrogé', tone: 'danger' },
};

/** État d'un arrêté publié à une date donnée (même règle que la base). */
export function arreteState(p: Pick<CitizenPost, 'effective_from' | 'effective_until'> & { status: PostStatus }, today: string): ArreteState | PostStatus {
  if (p.status === 'abroge') return 'abroge';
  if (p.status !== 'publie') return p.status;
  if (p.effective_from && p.effective_from > today) return 'a_venir';
  if (p.effective_until && p.effective_until < today) return 'expire';
  return 'en_vigueur';
}

export const publicUrl = (path: string) => supabase.storage.from('citizen').getPublicUrl(path).data.publicUrl;

// -----------------------------------------------------------------------------
// Rendez-vous
// -----------------------------------------------------------------------------
export type RequestStatus = 'en_attente' | 'contre_proposition' | 'accepte' | 'refuse' | 'annule';
export interface HistoryEntry { at: string; action: string; note: string | null; by: string | null }
export interface BookingAgent { id: string; name: string; grade: string | null; service: string | null; position: string | null; slot_minutes: number; note: string | null }
export interface MyRequest {
  id: string; ref: string; agent_name: string; service: string | null; reason: string; requested_start: string; duration_minutes: number;
  proposed_start: string | null; scheduled_start: string | null; status: RequestStatus; agent_note: string | null; history: HistoryEntry[]; created_at: string;
  on_behalf?: string | null;
}
export interface InboxRequest {
  id: string; ref: string; citizen_name: string; discord_username: string | null; agent_id: string; agent_name: string; reason: string;
  requested_start: string; duration_minutes: number; proposed_start: string | null; scheduled_start: string | null; status: RequestStatus;
  agent_note: string | null; appointment_id: string | null; history: HistoryEntry[]; created_at: string; mine: boolean;
  birth_date: string | null; id_number: string | null; identity_verified: boolean;
  as_kind?: 'citoyen' | 'entreprise' | 'service'; on_behalf?: string | null;
}

export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral' }> = {
  en_attente: { label: 'En attente de réponse', tone: 'warning' },
  contre_proposition: { label: 'Autre créneau proposé', tone: 'info' },
  accepte: { label: 'Rendez-vous confirmé', tone: 'success' },
  refuse: { label: 'Refusée', tone: 'danger' },
  annule: { label: 'Annulée', tone: 'neutral' },
};

export const HISTORY_LABEL: Record<string, string> = {
  demande: 'Demande envoyée',
  accepter: 'Demande acceptée',
  refuser: 'Demande refusée',
  proposer: 'Autre créneau proposé',
  contre_proposition_acceptee: 'Créneau proposé accepté',
  contre_proposition_declinee: 'Créneau proposé décliné',
  annulation: 'Annulée par le demandeur',
  annulation_prefecture: 'Annulée par la Préfecture',
  deplacement: 'Rendez-vous déplacé',
};

/** Horaire à retenir pour une demande : confirmé, sinon proposé, sinon demandé. */
export const requestWhen = (r: Pick<MyRequest, 'scheduled_start' | 'proposed_start' | 'requested_start' | 'status'>) =>
  r.status === 'accepte' && r.scheduled_start ? r.scheduled_start : r.status === 'contre_proposition' && r.proposed_start ? r.proposed_start : r.requested_start;

// -----------------------------------------------------------------------------
// Identité (finalisation du compte citoyen)
// -----------------------------------------------------------------------------
export type IdentityStatus = 'a_verifier' | 'verifie' | 'refuse';
export interface CitizenIdentity {
  profile_id: string; last_name: string; first_name: string; birth_date: string; sex: string | null; nationality: string | null; height_cm: number | null;
  id_number: string; image_path: string; review_reasons: string[]; status: IdentityStatus; auto_verified: boolean; submitted_at: string;
  decided_at: string | null; decision_note: string | null;
}
export const IDENTITY_STATUS: Record<IdentityStatus, { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  a_verifier: { label: 'En cours de vérification', tone: 'warning' },
  verifie: { label: 'Identité vérifiée', tone: 'success' },
  refuse: { label: 'Non validée', tone: 'danger' },
};
export const FIELD_LABEL: Record<string, string> = {
  last_name: 'nom', first_name: 'prénoms', birth_date: 'date de naissance', id_number: 'n° du document',
};
/** « Corrigé à la main : last_name » → « Corrigé à la main : nom ». */
export const reasonLabel = (r: string) => r.replace(/: (\w+)$/, (_m, f: string) => `: ${FIELD_LABEL[f] ?? f}`);
/** Prénom d'usage : le premier des prénoms de la carte. */
export const firstGiven = (s: string) => s.split(',')[0]!.trim();

/** Capture ré-encodée en JPEG (1 600 px au plus) avant envoi. */
export async function toJpeg(file: Blob, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / bmp.width);
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Image illisible'))), 'image/jpeg', 0.9));
}
