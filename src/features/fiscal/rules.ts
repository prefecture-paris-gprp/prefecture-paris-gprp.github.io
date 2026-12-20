/** Modèle et validation des règles fiscales (le serveur revalide tout). */
export interface Tranche { taux: number; jusqua: number | null; libelle: string; /** Paliers en montant fixe. */ montant?: number }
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
  /** Catégories d'impôts personnalisées, calculées à chaque déclaration. */
  autresImpots?: AutreImpot[];
  [k: string]: unknown;
}

export type Assiette = 'ca' | 'benefice' | 'charges' | 'masse' | 'salarie' | 'aucune';
export type Calcul = 'taux' | 'bareme' | 'paliers' | 'forfait';
export interface AutreImpot {
  id: string; nom: string; description?: string; actif: boolean;
  assiette: Assiette; calcul: Calcul;
  taux?: number | null; bareme?: Tranche[] | null; montant?: number | null;
  /** Mode « paliers » : la tranche atteinte donne un pourcentage (sur tout le montant) ou un montant fixe. */
  paliersType?: 'taux' | 'montant';
  /** Dû seulement si l'assiette atteint ce montant (par salaire pour « salarie »). */
  seuil?: number | null;
  /** L'exonération de démarrage (taux « impôt ») s'applique aussi. */
  exonerable?: boolean;
}

export const ASSIETTES: { value: Assiette; label: string; hint: string }[] = [
  { value: 'ca', label: 'Chiffre d’affaires', hint: 'Sur le CA déclaré de la semaine' },
  { value: 'benefice', label: 'Bénéfice', hint: 'Sur le résultat (CA − charges − salaires), s’il est positif' },
  { value: 'charges', label: 'Charges', hint: 'Sur les charges déclarées' },
  { value: 'masse', label: 'Masse salariale', hint: 'Sur le total des salaires de la semaine' },
  { value: 'salarie', label: 'Chaque salarié', hint: 'Calculé séparément sur chaque salaire versé' },
  { value: 'aucune', label: 'Montant fixe', hint: 'Forfait par semaine où l’entreprise a eu une activité' },
];
export const CALCULS: { value: Calcul; label: string }[] = [
  { value: 'taux', label: 'Pourcentage fixe' },
  { value: 'bareme', label: 'Tranches progressives' },
  { value: 'paliers', label: 'Tranches par paliers' },
  { value: 'forfait', label: 'Montant forfaitaire' },
];
export const CALCUL_HINT: Record<Calcul, string> = {
  taux: 'Un seul pourcentage sur tout le montant.',
  bareme: 'Comme l’impôt : chaque taux ne s’applique qu’à la part comprise dans sa tranche.',
  paliers: 'La tranche atteinte s’applique à tout le montant : un pourcentage ou un montant fixe par tranche.',
  forfait: 'Un montant fixe, quel que soit le montant.',
};
export const assietteLabel = (a: string) => ASSIETTES.find((x) => x.value === a)?.label ?? a;

/** Identifiant lisible et unique tiré du nom (« Taxe sur le CA » → « taxe-sur-le-ca »). */
export function slugify(nom: string, taken: string[] = []): string {
  const base = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'impot';
  let id = base; let n = 2;
  while (taken.includes(id)) id = `${base}-${n++}`;
  return id;
}

const fmt = (n: number) => n.toLocaleString('fr-FR');
/** Explication en une phrase de la façon dont la catégorie est calculée. */
export function describeAutre(a: AutreImpot): string {
  const seuil = a.seuil != null && a.seuil > 0 ? ` à partir de ${fmt(a.seuil)} €${a.assiette === 'salarie' ? ' de salaire' : ''}` : '';
  const sur = a.assiette === 'salarie' ? 'par salarié payé' : `du ${assietteLabel(a.assiette).toLowerCase()}`;
  let txt: string;
  if (a.calcul === 'forfait') {
    txt = a.assiette === 'aucune' ? `${fmt(a.montant ?? 0)} € par semaine d’activité`
      : a.assiette === 'salarie' ? `${fmt(a.montant ?? 0)} € par salarié payé` : `${fmt(a.montant ?? 0)} € par semaine${seuil ? '' : ' (si l’assiette est positive)'}`;
  } else if (a.calcul === 'taux') txt = `${a.taux ?? 0} % ${sur}`;
  else if (a.calcul === 'paliers') {
    const rows = a.bareme ?? []; let de = 0;
    const parts = rows.map((t) => {
      const v = a.paliersType === 'montant' ? `${fmt(t.montant ?? 0)} €` : `${t.taux} %`;
      const r = t.jusqua == null ? `au-delà de ${fmt(de)} € : ${v}` : `jusqu’à ${fmt(t.jusqua)} € : ${v}`; de = t.jusqua ?? de; return r;
    });
    txt = `par paliers ${sur} (${parts.join(' ; ')})`;
  } else txt = `tranches progressives ${sur}`;
  return txt + seuil + (a.exonerable ? ' · exonération de démarrage appliquée' : '');
}

export function validateAutres(list: AutreImpot[] | undefined): string[] {
  const e: string[] = []; const ids = new Set<string>();
  (list ?? []).forEach((a, i) => {
    const n = a.nom?.trim() || `Catégorie ${i + 1}`;
    if (!a.nom || a.nom.trim().length < 2 || a.nom.trim().length > 60) e.push(`${n} : nom de 2 à 60 caractères.`);
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(a.id)) e.push(`${n} : identifiant invalide.`);
    if (ids.has(a.id)) e.push(`${n} : identifiant en double.`); ids.add(a.id);
    if ((a.description ?? '').length > 300) e.push(`${n} : description de 300 caractères au plus.`);
    if (a.assiette === 'aucune' && a.calcul !== 'forfait') e.push(`${n} : sans assiette, seul un montant forfaitaire est possible.`);
    if (a.calcul === 'taux' && !pct(a.taux)) e.push(`${n} : taux entre 0 et 100.`);
    if (a.calcul === 'forfait' && !(Number.isInteger(a.montant) && (a.montant as number) >= 0)) e.push(`${n} : montant forfaitaire entier positif.`);
    if (a.calcul === 'bareme' || a.calcul === 'paliers') { const b = validateBareme(a.bareme ?? []); if (b) e.push(`${n} — ${b}`); }
    if (a.calcul === 'paliers' && a.paliersType !== 'taux' && a.paliersType !== 'montant') e.push(`${n} : choisissez des paliers en pourcentage ou en montant.`);
    if (a.calcul === 'paliers' && a.paliersType === 'montant' && (a.bareme ?? []).some((t) => !(Number.isInteger(t.montant) && (t.montant as number) >= 0)))
      e.push(`${n} : chaque palier doit avoir un montant entier positif.`);
    if (a.seuil != null && !(Number.isInteger(a.seuil) && a.seuil >= 0)) e.push(`${n} : seuil entier positif.`);
  });
  if ((list ?? []).length > 20) e.push('20 catégories d’impôts au plus.');
  return e;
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
  e.push(...validateAutres(p.autresImpots));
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
  autresImpots: 'Autres impôts et taxes',
};
export const paramLabel = (k: string) => LABELS[k] ?? k;

/** Liste des paramètres modifiés entre deux versions. */
export function diffParams(a: TaxParams, b: TaxParams): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}
