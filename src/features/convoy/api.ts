import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { parisInstant } from '@/features/calendar/dates';

export type OrderStatus = 'a_planifier' | 'planifie' | 'effectue' | 'annule';
export type Direction = 'recuperer' | 'remettre';

export interface ConvoyOrder {
  id: string; ref: string; convoy_id: string; company_id: string; assessment_id: string | null; direction: Direction; amount: number; label: string;
  status: OrderStatus; availability_id: string | null; has_availability: boolean; appointment_at: string | null; place: string | null; appointment_note: string | null; booked_by_name: string | null;
  passage_at: string | null; passage_amount: number | null; observations: string | null; passage_by_name: string | null;
  deposit_id: string | null; cancel_reason: string | null; created_at: string;
  /** Répartition de la collecte : impôt de la semaine, versements d'échéancier, sommes dues, bulletins impayés. */
  allocations?: { type: 'impot' | 'echeance' | 'somme' | 'bulletin'; label: string; amount: number }[];
  company_name: string; company_code: string; convoy_name: string; deposit_ref: string | null; deposit_status: DepositStatus | null; deposit_at: string | null;
  events: { action: string; note: string | null; by: string | null; at: string }[];
}

export type DepositStatus = 'prevu' | 'recu' | 'ecart';
export interface ConvoyDeposit {
  id: string; ref: string; convoy_id: string; convoy_name: string; scheduled_at: string; collected: number; given: number; net: number; orders_count: number;
  status: DepositStatus; note: string | null; declared_by_name: string | null; created_at: string;
  received_at: string | null; received_amount: number | null; received_note: string | null; received_by_name: string | null;
  orders: { ref: string; company_name: string; direction: Direction; amount: number; passage_amount: number | null; passage_at: string | null; observations: string | null }[];
}

/** Disponibilité publiée par une entreprise : le convoyeur y fixe l'heure du passage. */
export interface ConvoyAvailability {
  id: string; company_id: string; starts_at: string; ends_at: string; place: string; note: string | null; cancelled_at: string | null; cancel_reason: string | null;
  created_by_name: string | null; booked: { order: string; ref: string; at: string; convoy_name: string }[];
}

export interface ScheduleOptions {
  windows: { id: string; starts_at: string; ends_at: string; place: string; note: string | null }[];
  busy: { at: string; company_name: string }[];
}

export const ORDER_STATUS: Record<OrderStatus, { l: string; t: 'warning' | 'info' | 'success' | 'neutral' }> = {
  a_planifier: { l: 'Rendez-vous à fixer', t: 'warning' }, planifie: { l: 'Rendez-vous fixé', t: 'info' },
  effectue: { l: 'Passage validé', t: 'success' }, annule: { l: 'Annulé', t: 'neutral' },
};
export const DEPOSIT_STATUS: Record<DepositStatus, { l: string; t: 'warning' | 'success' | 'danger' }> = {
  prevu: { l: 'Dépôt prévu', t: 'warning' }, recu: { l: 'Réceptionné', t: 'success' }, ecart: { l: 'Réceptionné avec écart', t: 'danger' },
};
export const DIRECTION: Record<Direction, string> = { recuperer: 'À récupérer', remettre: 'À remettre' };

export const listOrders = async (convoy?: string | null, company?: string | null) =>
  unwrap(await supabase.rpc('convoy_orders_list', { p_convoy: convoy ?? null, p_company: company ?? null })) as ConvoyOrder[];
export const listDeposits = async (convoy?: string | null) =>
  unwrap(await supabase.rpc('convoy_deposits_list', { p_convoy: convoy ?? null })) as ConvoyDeposit[];
export const listAvailability = async (company: string) =>
  unwrap(await supabase.rpc('convoy_availability_list', { p_company: company })) as ConvoyAvailability[];

/** Saisie « jour + heure » (heure de Paris) → instant ISO. */
export const parisIso = (day: string, time: string) => parisInstant(day, time).toISOString();

/** Totaux d'un ensemble d'ordres (montants attendus). */
export function totals(rows: ConvoyOrder[]) {
  const col = rows.filter((o) => o.direction === 'recuperer').reduce((s, o) => s + (o.passage_amount ?? o.amount), 0);
  const giv = rows.filter((o) => o.direction === 'remettre').reduce((s, o) => s + (o.passage_amount ?? o.amount), 0);
  return { collect: col, give: giv, net: col - giv };
}
