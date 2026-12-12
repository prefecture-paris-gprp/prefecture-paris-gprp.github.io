/** Modèle et validation des règles fiscales (le serveur revalide tout). */
export interface Tranche { taux: number; jusqua: number | null; libelle: string }
export interface TaxParams {
  baremeIS: Tranche[]; baremeCot: Tranche[]; baremeCotBase: 'individuel' | 'masse';
  majoration: number; majorationOffice?: number; majorationImpaye?: number;
  delaiJours: number; delaiPaiementJours?: number;
  exoActive: boolean; exoIS: number; exoCot: number; exoPeriodes: number; exoDegressif: boolean;
  debutSuivi?: string; rappelEcheance?: { actif: boolean; heuresAvant?: number; heure?: number };
  relanceRetard?: { actif: boolean; joursApres?: number }; miseEnDemeure?: { actif: boolean }; delaiMiseEnDemeureJours?: number;
  /** Charges déductibles plafonnées à ce % du CA, sauf justificatifs (null = pas de plafond). */
  chargesPlafondPct?: number | null;
  /** Au-delà de ce montant de charges, un justificatif est attendu (null = jamais). */
  justifSeuil?: number | null;
  [k: string]: unknown;
}
export interface RuleVersion { id: string; version: number; params: TaxParams; reason: string; source: string; created_at: string; created_by: string | null }

export function validateBareme(rows: Tranche[]): string | null {
  if (rows.length === 0) return 'Le barème doit contenir au moins une tranche.';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (!Number.isFinite(r.taux) || r.taux < 0 || r.taux > 100) return `Tranche ${i + 1} : taux entre 0 et 100.`;
    if (i < rows.length - 1 && r.jusqua == null) return `Tranche ${i + 1} : seule la dernière tranche peut être illimitée.`;
    if (r.jusqua != null && (!Number.isFinite(r.jusqua) || r.jusqua <= 0)) return `Tranche ${i + 1} : seuil positif requis.`;
    if (i > 0 && r.jusqua != null && rows[i - 1]!.jusqua != null && r.jusqua <= rows[i - 1]!.jusqua!) return `Tranche ${i + 1} : seuils croissants requis.`;
  }
  if (rows[rows.length - 1]!.jusqua != null) return 'La dernière tranche doit être illimitée.';
  return null;
}

const pct = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
const days = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 60;

export function validateParams(p: TaxParams): string[] {
  const e: string[] = [];
  const is = validateBareme(p.baremeIS); if (is) e.push(`Impôt — ${is}`);
  const cot = validateBareme(p.baremeCot); if (cot) e.push(`Cotisations — ${cot}`);
  if (!pct(p.majoration)) e.push('Majoration de retard : pourcentage entre 0 et 100.');
  if (p.majorationOffice != null && !pct(p.majorationOffice)) e.push('Majoration de taxation d’office : pourcentage entre 0 et 100.');
  if (p.majorationImpaye != null && !pct(p.majorationImpaye)) e.push('Majoration de paiement tardif : pourcentage entre 0 et 100.');
  if (!days(p.delaiJours)) e.push('Délai de dépôt : nombre entier de jours (0 à 60).');
  if (p.delaiPaiementJours != null && !days(p.delaiPaiementJours)) e.push('Délai de paiement : nombre entier de jours (0 à 60).');
  if (!pct(p.exoIS) || !pct(p.exoCot)) e.push('Taux d’exonération : pourcentages entre 0 et 100.');
  if (!days(p.exoPeriodes) || p.exoPeriodes < 1) e.push('Durée d’exonération : au moins 1 semaine.');
  if (p.debutSuivi && !/^\d{4}-S\d{2}$/.test(p.debutSuivi)) e.push('Début du suivi : format AAAA-Snn.');
  const avant = p.rappelEcheance?.heuresAvant ?? 2;
  if (p.rappelEcheance && (!Number.isInteger(avant) || avant < 1 || avant > 48)) e.push('Rappel : entre 1 et 48 heures avant l’échéance.');
  const apres = p.relanceRetard?.joursApres ?? 4;
  if (p.relanceRetard && (!Number.isInteger(apres) || apres < 1 || apres > 6)) e.push('Relance : entre 1 et 6 jours après la date limite.');
  const md = p.delaiMiseEnDemeureJours ?? 3;
  if (!Number.isInteger(md) || md < 1 || md > 30) e.push('Mise en demeure : délai de régularisation entre 1 et 30 jours.');
  const plaf = p.chargesPlafondPct;
  if (plaf != null && !(Number.isFinite(plaf) && plaf > 0 && plaf <= 1000)) e.push('Plafond des charges : pourcentage du CA entre 1 et 1000.');
  const seuil = p.justifSeuil;
  if (seuil != null && !(Number.isInteger(seuil) && seuil >= 0)) e.push('Seuil des justificatifs : montant entier positif.');
  return e;
}

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** « délai de 2 jours » → « mardi 23 h 59 » (la période se termine le dimanche). */
export function deadlineLabel(delaiJours: number): string {
  if (!Number.isInteger(delaiJours) || delaiJours < 0) return '—';
  if (delaiJours === 0) return 'dimanche 23 h 59 (fin de la semaine déclarée)';
  if (delaiJours <= 7) return `${JOURS[delaiJours % 7]} 23 h 59 de la semaine suivante`;
  return `${delaiJours} jours après la fin de la semaine déclarée, à 23 h 59`;
}

/** Taux d'exonération appliqué à chaque rang (même formule que le serveur). */
export function exemptionSchedule(p: Pick<TaxParams, 'exoIS' | 'exoCot' | 'exoPeriodes' | 'exoDegressif'>) {
  return Array.from({ length: Math.max(0, Math.min(p.exoPeriodes || 0, 52)) }, (_, i) => {
    const f = p.exoDegressif ? (p.exoPeriodes - i) / p.exoPeriodes : 1;
    return { rang: i + 1, is: Math.round(p.exoIS * f * 10) / 10, cot: Math.round(p.exoCot * f * 10) / 10 };
  });
}

const LABELS: Record<string, string> = {
  baremeIS: 'Barème de l’impôt', baremeCot: 'Barème des cotisations', baremeCotBase: 'Base des cotisations',
  majoration: 'Majoration de retard', majorationOffice: 'Majoration de taxation d’office', majorationImpaye: 'Majoration de paiement tardif',
  delaiJours: 'Délai de dépôt', delaiPaiementJours: 'Délai de paiement', exoActive: 'Exonération active', exoIS: 'Exonération impôt',
  exoCot: 'Exonération cotisations', exoPeriodes: 'Durée de l’exonération', exoDegressif: 'Exonération dégressive',
  debutSuivi: 'Début du suivi', rappelEcheance: 'Rappel d’échéance',
  chargesPlafondPct: 'Plafond des charges déductibles', justifSeuil: 'Seuil des justificatifs de charges',
};
export const paramLabel = (k: string) => LABELS[k] ?? k;

/** Liste des paramètres modifiés entre deux versions. */
export function diffParams(a: TaxParams, b: TaxParams): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}
