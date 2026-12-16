import type { Attachment } from '@/components/ui/Attachments';
import { supabase } from '@/lib/supabase';

export type Urgency = 'normale' | 'prioritaire' | 'urgente';
export type RequestStatus = 'recue' | 'precisions' | 'a_valider' | 'accordee' | 'partielle' | 'refusee' | 'annulee';
export interface Envelope { id: string; name: string; kind: 'salaires' | 'moyens' | 'autre' | 'economies'; active?: boolean; balance: number;
  allocated?: number; consumed?: number; pending?: number; monthlyCap?: number | null; savedThisMonth?: number | null }
export interface EnvelopeMovement { id: string; envelope_id: string; account_id: string; amount: number; kind: string; label: string;
  request_id: string | null; created_by_name: string | null; created_at: string }
export interface EnvelopesAccount { id: string; name: string; kind: 'prefecture' | 'service'; active: boolean; total: number; envelopes: Envelope[] }
export interface AccountSummary {
  id: string; code: string; name: string; kind: 'prefecture' | 'service'; active: boolean; discordRoleId: string | null; hasWebhook: boolean; webhookExclusive?: boolean;
  total: number; unallocated: number; envelopes: Envelope[]; pendingRequests: number;
  members: { id: string; name: string; discordId: string; role: 'responsable' | 'membre'; since: string }[] | null;
}
export interface OverviewAccount { id: string; code: string; name: string; kind: 'prefecture' | 'service'; active: boolean; total: number; unallocated: number;
  envelopes: Envelope[]; pendingRequests: number; urgentRequests: number }
export interface Line { designation: string; quantite: number; prixUnitaire: number }
export interface DecisionLine extends Line { quantiteDemandee: number; prixDemande: number; motif: string | null }
export interface BudgetRequest {
  id: string; ref: string; account_id: string; requester_name: string; object: string; nature: string; urgency: Urgency; justification: string | null;
  lines: Line[]; amount: number; period: string; status: RequestStatus; decision_lines: DecisionLine[] | null; amount_granted: number | null;
  decision_comment: string | null; envelope_id: string | null; paid_from_prefecture: boolean | null;
  pending_status: 'accordee' | 'partielle' | 'refusee' | null; decision_pay: boolean | null; first_decision_by: string | null; first_decision_by_name: string | null; first_decision_at: string | null; decided_by_name: string | null; decided_at: string | null; created_at: string; updated_at: string;
}
export interface RequestMessage { id: string; request_id: string; author_name: string; from_finance: boolean; body: string; created_at: string; attachments?: Attachment[] }
export interface Movement { id: string; account_id: string; envelope_id: string | null; amount: number; kind: string; label: string; ref: string | null;
  effective_on: string; created_by_name: string | null; created_at: string; request_id: string | null }
export interface Forecast { id: string; account_id: string; envelope_id: string | null; kind: 'impots' | 'contrat' | 'manuel'; label: string; amount: number; due_on: string;
  status: 'prevue' | 'validee' | 'ignoree' | 'caduque'; decided_by_name: string | null; decided_at: string | null; note: string | null; assessment_id: string | null }
export interface BudgetContract { id: string; ref: string; account_id: string; envelope_id: string | null; counterparty: string; label: string; amount: number;
  frequency: 'hebdomadaire' | 'mensuel'; starts_on: string; ends_on: string | null; status: 'actif' | 'termine'; ended_reason: string | null; created_at: string }
export interface BudgetDocument { id: string; ref: string; kind: 'demande' | 'decision' | 'etat_paye'; account_id: string | null; request_id: string | null; period: string | null;
  status: 'pending' | 'generated' | 'failed'; path: string | null; error: string | null; created_at: string }

/** Priorité : couleurs bien distinctes dans les listes des finances. */
export const URGENCY: Record<Urgency, { label: string; dot: string; badge: string; row: string }> = {
  normale: { label: 'Normale', dot: 'bg-slate-400', badge: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600', row: '' },
  prioritaire: { label: 'Prioritaire', dot: 'bg-orange-500', badge: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950 dark:text-orange-200 dark:border-orange-800', row: 'border-l-4 border-l-orange-500' },
  urgente: { label: 'Urgente', dot: 'bg-red-600', badge: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-200 dark:border-red-800', row: 'border-l-4 border-l-red-600' },
};
export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: 'info' | 'warning' | 'success' | 'danger' | 'neutral' }> = {
  recue: { label: 'À traiter', tone: 'info' }, precisions: { label: 'Précisions demandées', tone: 'warning' }, a_valider: { label: 'Seconde validation', tone: 'warning' }, accordee: { label: 'Accordée', tone: 'success' },
  partielle: { label: 'Accordée en partie', tone: 'warning' }, refusee: { label: 'Refusée', tone: 'danger' }, annulee: { label: 'Annulée', tone: 'neutral' },
};
export const NATURE: Record<string, string> = { equipement: 'Équipement & moyens', vehicule: 'Véhicules', salaires: 'Salaires', autre: 'Autre' };
export const MOVEMENT_KIND: Record<string, string> = {
  depot: 'Ajout de fonds', retrait: 'Retrait', transfert: 'Transfert', repartition: 'Répartition', demande: 'Demande accordée', contrat: 'Contrat',
  impots: 'Impôts encaissés', salaires: 'Salaires versés', prevision: 'Prévision validée', import: 'Reprise', correction: 'Correction', cloture: 'Clôture du compte',
};
export const ENVELOPE_MOVEMENT_KIND: Record<string, string> = {
  allocation: 'Allocation', reduction: 'Réduction', demande: 'Demande accordée', salaires: 'Salaires versés', correction: 'Correction', reprise: 'Reprise',
  epargne: 'Mise de côté', utilisation: 'Économies utilisées',
};
export interface BudgetSettings { doubleValidation: { actif: boolean; seuil: number }; financeRole?: string | null }
export const OPEN_STATUSES: RequestStatus[] = ['recue', 'precisions', 'a_valider'];
export const lineTotal = (lines: Line[]) => lines.reduce((s, l) => s + l.quantite * l.prixUnitaire, 0);

/** Lance tout de suite la production des bulletins (sinon : tâche planifiée chaque minute). */
export async function kickDocuments() {
  await supabase.functions.invoke('budget-docs', { body: {} }).catch(() => undefined);
}

export async function documentUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('budget-docs').createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
