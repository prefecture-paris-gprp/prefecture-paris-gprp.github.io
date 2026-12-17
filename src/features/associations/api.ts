export type AssocRole = 'president' | 'tresorier' | 'secretaire' | 'membre';
export type AssocStatus = 'active' | 'suspendue' | 'dissoute';
export type EntryKind = 'cotisation' | 'don' | 'subvention' | 'recette' | 'depense';

export interface Association { id: string; code: string; name: string; objet: string | null; siege: string | null; status: AssocStatus;
  status_reason: string | null; created_at: string; created_by_name: string | null; updated_at: string;
  rna?: string | null; siren?: string | null; siret?: string | null }
export interface AssocAccess { id: string; association_id: string; discord_id: string; rp_name: string; role: AssocRole; granted_at: string;
  granted_by_name: string | null; revoked_at: string | null; revoked_by_name: string | null; revoke_reason: string | null }
export interface AssocMember { id: string; association_id: string; numero: number; nom: string; discord_id: string | null; qualite: string; phone?: string | null;
  joined_at: string; left_at: string | null; left_reason: string | null; note: string | null; created_at: string; created_by_name: string | null;
  updated_at: string; updated_by_name: string | null }
export interface AssocEntry { id: string; association_id: string; ref: string; kind: EntryKind; amount: number; occurred_at: string; label: string;
  counterparty: string | null; counterparty_phone?: string | null; member_id: string | null; note: string | null; created_at: string; created_by_name: string | null;
  cancelled_at: string | null; cancelled_by_name: string | null; cancel_reason: string | null }

export const ROLES: Record<AssocRole, string> = { president: 'Président(e)', tresorier: 'Trésorier(ère)', secretaire: 'Secrétaire', membre: 'Membre du bureau (lecture)' };
export const STATUS: Record<AssocStatus, { l: string; t: 'success' | 'warning' | 'neutral' }> = {
  active: { l: 'Active', t: 'success' }, suspendue: { l: 'Suspendue', t: 'warning' }, dissoute: { l: 'Dissoute', t: 'neutral' },
};
export const KINDS: Record<EntryKind, { l: string; entree: boolean; t: 'success' | 'info' | 'danger' }> = {
  cotisation: { l: 'Cotisation', entree: true, t: 'success' },
  don: { l: 'Don', entree: true, t: 'success' },
  subvention: { l: 'Subvention', entree: true, t: 'info' },
  recette: { l: 'Recette', entree: true, t: 'info' },
  depense: { l: 'Dépense', entree: false, t: 'danger' },
};
export const KIND_LIST = Object.keys(KINDS) as EntryKind[];

/** Droits d'écriture du bureau (miroir de private.association_require). */
export function roleCan(role: AssocRole | null | undefined, what: 'compta' | 'registre' | 'bureau'): boolean {
  if (!role) return false;
  return role === 'president' || (what === 'compta' && role === 'tresorier') || (what === 'registre' && role === 'secretaire');
}

/** Montant signé : entrées positives, dépenses négatives. */
export const signed = (e: Pick<AssocEntry, 'kind' | 'amount'>) => (KINDS[e.kind].entree ? e.amount : -e.amount);

export interface Totaux { entrees: number; depenses: number; solde: number; parType: Record<EntryKind, number>; nombre: number; annulees: number }
/** Totaux des opérations non annulées (les annulées sont comptées à part). */
export function totals(entries: AssocEntry[]): Totaux {
  const parType = Object.fromEntries(KIND_LIST.map((k) => [k, 0])) as Record<EntryKind, number>;
  let entrees = 0; let depenses = 0; let nombre = 0; let annulees = 0;
  for (const e of entries) {
    if (e.cancelled_at) { annulees += 1; continue; }
    nombre += 1; parType[e.kind] += e.amount;
    if (KINDS[e.kind].entree) entrees += e.amount; else depenses += e.amount;
  }
  return { entrees, depenses, solde: entrees - depenses, parType, nombre, annulees };
}

/** Valeur d'un champ datetime-local (heure locale du navigateur). */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const frParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium' });
const csvCell = (v: string | number | null | undefined) => {
  const s = v == null ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Journal au format CSV (séparateur « ; », lisible par Excel). */
export function entriesCsv(entries: AssocEntry[]): string {
  const head = ['Référence', 'Date et heure de l’opération', 'Type', 'Libellé', 'Tiers', 'Téléphone', 'Entrée', 'Dépense', 'Enregistrée le', 'Par', 'Annulée le', 'Motif d’annulation', 'Note'];
  const rows = entries.map((e) => [e.ref, frParis.format(new Date(e.occurred_at)), KINDS[e.kind].l, e.label, e.counterparty, e.counterparty_phone,
    KINDS[e.kind].entree ? e.amount : '', KINDS[e.kind].entree ? '' : e.amount, frParis.format(new Date(e.created_at)), e.created_by_name,
    e.cancelled_at ? frParis.format(new Date(e.cancelled_at)) : '', e.cancel_reason, e.note]);
  return [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

export function membersCsv(members: AssocMember[]): string {
  const head = ['N°', 'Nom', 'Téléphone', 'Qualité', 'Adhésion', 'Sortie', 'Motif de sortie', 'Discord', 'Note', 'Inscrit le', 'Par'];
  const rows = members.map((m) => [m.numero, m.nom, m.phone, m.qualite, frParis.format(new Date(m.joined_at)), m.left_at ? frParis.format(new Date(m.left_at)) : '',
    m.left_reason, m.discord_id, m.note, frParis.format(new Date(m.created_at)), m.created_by_name]);
  return [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

export function downloadCsv(name: string, csv: string) {
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Lundi 00:00 (heure locale) de la semaine de `d` : les associations fonctionnent à la semaine. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export interface WeekOp { ref: string; kind: EntryKind; amount: number; occurred_at: string; label: string; counterparty?: string | null;
  created_by_name?: string | null; cancelled?: boolean; cancel_reason?: string | null; cancelled_at?: string | null; cancelled_by_name?: string | null }
export interface WeekData {
  operations: WeekOp[]; regularisations_detail: WeekOp[]; par_type: Partial<Record<EntryKind, { n: number; total: number }>>;
  membres: { actifs: number; adhesions: number; sorties: number };
}
/** Bulletin financier hebdomadaire (figé) ou aperçu de la semaine en cours. */
export interface Bulletin {
  id?: string; ref?: string; period: string; period_start: string; period_end: string;
  solde_debut: number; entrees: number; depenses: number; regularisations: number; solde_fin: number;
  generated_at?: string; data: WeekData;
}
export function currentToBulletin(c: WeekData & Omit<Bulletin, 'data'>): Bulletin {
  const { operations, regularisations_detail, par_type, membres, ...rest } = c;
  return { ...rest, data: { operations, regularisations_detail, par_type, membres } };
}
