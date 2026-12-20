import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import type { Assessment, Company, CompanyAccess, CompanyEmployee, CompanyLeader, Declaration } from '@/types/db';

export interface Penalty { id: string; kind: string; label: string | null; amount: number; reason: string; status: 'due' | 'payee' | 'annulee'; created_at: string; due_at: string | null; declaration_id: string | null }
export interface Payment { id: string; amount: number; paid_at: string; method: string | null; note: string | null; assessment_id: string | null; penalty_id: string | null; recorded_by_name: string | null }
export interface Sanction { id: string; ref: string; kind: string; reason: string; decided_on: string; authority: string | null; amount: number | null; status: string; created_at: string }
export interface SanctionEvent { id: number; sanction_id: string; action: string; from_status: string | null; to_status: string | null; note: string | null; at: string }

export const CHARGE_CATEGORIES: Record<string, string> = {
  achats: 'Achats / marchandises', loyer: 'Loyer', carburant: 'Carburant', entretien: 'Entretien et réparations', fournitures: 'Fournitures',
  publicite: 'Publicité', assurances: 'Assurances', vehicules: 'Véhicules', autres: 'Autres',
};
export interface Charge { id: string; company_id: string; period: string; spent_on: string; category: string; label: string; amount: number;
  created_by_name: string | null; created_at: string; cancelled_at: string | null; cancel_reason: string | null }
export interface Waiver { id: string; company_id: string; period: string; reason: string; created_by_name: string | null; created_at: string; revoked_at: string | null; revoked_by_name: string | null; revoke_reason: string | null }
export interface Balance { id: string; balance: number; note: string | null; created_at: string; declaration_id: string | null }

export async function loadCompany(id: string) {
  const [c, leaders, access, employees, decls, assessments, penalties, payments, sanctions, charges, balances, waivers] = await Promise.all([
    supabase.from('companies').select('*').eq('id', id).maybeSingle(),
    supabase.from('company_leaders').select('*').eq('company_id', id).order('started_at', { ascending: false }),
    supabase.from('company_access').select('*').eq('company_id', id).order('granted_at', { ascending: false }),
    supabase.from('company_employees').select('*').eq('company_id', id).order('full_name'),
    supabase.from('tax_declarations').select('*').eq('company_id', id).order('period', { ascending: false }).order('version', { ascending: false }),
    supabase.from('tax_assessments').select('*').eq('company_id', id).order('issued_at', { ascending: false }),
    supabase.from('company_penalties').select('*').eq('company_id', id).order('created_at', { ascending: false }),
    supabase.from('company_payments').select('*').eq('company_id', id).order('paid_at', { ascending: false }),
    supabase.from('company_sanctions').select('*').eq('company_id', id).order('created_at', { ascending: false }),
    supabase.from('company_charges').select('*').eq('company_id', id).order('spent_on', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('company_balances').select('*').eq('company_id', id).order('created_at', { ascending: false }).limit(50),
    supabase.from('company_period_waivers').select('*').eq('company_id', id).order('period', { ascending: false }),
  ]);
  const sanctionIds = ((unwrap(sanctions) as Sanction[] | null) ?? []).map((s) => s.id);
  const events = sanctionIds.length === 0 ? { data: [], error: null }
    : await supabase.from('company_sanction_events').select('*').in('sanction_id', sanctionIds).order('at', { ascending: false });
  return {
    company: unwrap(c) as Company | null,
    leaders: unwrap(leaders) as CompanyLeader[],
    access: unwrap(access) as CompanyAccess[],
    employees: unwrap(employees) as CompanyEmployee[],
    declarations: unwrap(decls) as Declaration[],
    assessments: unwrap(assessments) as Assessment[],
    penalties: unwrap(penalties) as Penalty[],
    payments: unwrap(payments) as Payment[],
    sanctions: unwrap(sanctions) as Sanction[],
    sanctionEvents: unwrap(events) as SanctionEvent[],
    charges: unwrap(charges) as Charge[],
    balances: unwrap(balances) as Balance[],
    // Migration des dispenses absente : liste vide plutôt qu'une page en erreur.
    waivers: (waivers.error ? [] : waivers.data) as Waiver[],
  };
}
export type CompanyData = Awaited<ReturnType<typeof loadCompany>>;

export const DECL_STATUS: Record<Declaration['status'], { label: string; tone: 'info' | 'success' | 'danger' | 'neutral' }> = {
  submitted: { label: 'Déposée', tone: 'info' }, validated: { label: 'Validée', tone: 'success' },
  rejected: { label: 'Rejetée', tone: 'danger' }, superseded: { label: 'Remplacée', tone: 'neutral' },
};
export const ASSESS_STATUS: Record<Assessment['status'], { label: string; tone: 'warning' | 'success' | 'neutral' }> = {
  a_payer: { label: 'À payer', tone: 'warning' }, payee: { label: 'Payé', tone: 'success' },
  annulee: { label: 'Annulé', tone: 'neutral' }, remplacee: { label: 'Remplacé', tone: 'neutral' },
};
