// Permis de conduire : rétentions et suspensions (libellés et état affiché).

export type Infraction = 'alcool' | 'stupefiants' | 'exces_vitesse' | 'refus_obtemperer' | 'delit_fuite' | 'conduite_dangereuse' | 'telephone' | 'autre';
export type DureeUnite = 'heures' | 'jours' | 'semaines' | 'mois';
export type DepotMotif = 'trouve' | 'retention';
/** annulee : rétention annulée (permis restitué) ; annulation : permis annulé avec interdiction de conduire. */
export type Decision = 'annulee' | 'suspension' | 'annulation';
/** Décision assortie d'une durée (suspension ou interdiction de conduire). */
export const avecDuree = (d: Decision | null | undefined) => d === 'suspension' || d === 'annulation';

export const DEPOT_MOTIFS: Record<DepotMotif, string> = { trouve: 'Permis trouvé', retention: 'Rétention' };

/** Dépôt dans la boîte aux lettres pas encore récupéré par la Préfecture. */
export const dansLaBoite = (r: Pick<Retention, 'origin' | 'received_at'>) => r.origin === 'boite' && !r.received_at;

export interface Retention {
  id: string; ref: string; holder_name: string; holder_birth: string | null; holder_phone: string | null; permit_number: string | null;
  vehicle: string | null; locker: string | null; photo_path: string | null; retained_at: string; place: string | null; service: string | null; officer: string | null;
  infraction: Infraction; facts: string; status: 'en_attente' | 'traitee'; decision: Decision | null;
  suspension_amount: number | null; suspension_unit: DureeUnite | null; suspension_start: string | null; suspension_end: string | null;
  decision_reasons: string | null; decided_at: string | null; decided_by_name: string | null;
  lifted_at: string | null; lifted_by_name: string | null; lift_reason: string | null;
  modified_at?: string | null; modified_by_name?: string | null; modify_reason?: string | null;
  created_at: string; created_by_name: string | null;
  origin: 'prefecture' | 'boite'; depot_motif: DepotMotif | null; received_at: string | null; received_by_name: string | null;
}

/** Numéro de permis comparable (sans espaces ni tirets, en majuscules). */
export const permisNorm = (s: string | null | undefined) => (s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || null;

export const INFRACTIONS: Record<Infraction, string> = {
  alcool: 'Conduite sous l’emprise de l’alcool', stupefiants: 'Conduite après usage de stupéfiants', exces_vitesse: 'Grand excès de vitesse',
  refus_obtemperer: 'Refus d’obtempérer', delit_fuite: 'Délit de fuite', conduite_dangereuse: 'Conduite dangereuse',
  telephone: 'Téléphone au volant (avec autre infraction)', autre: 'Autre infraction',
};

export const UNITES: Record<DureeUnite, [string, string]> = {
  heures: ['heure', 'heures'], jours: ['jour', 'jours'], semaines: ['semaine', 'semaines'], mois: ['mois', 'mois'],
};

export const dureeText = (n: number, u: DureeUnite) => `${n} ${UNITES[u][n > 1 ? 1 : 0]}`;

/** Fin de suspension, calculée comme côté serveur (mois calendaires). */
export function suspensionEnd(start: Date, n: number, u: DureeUnite): Date {
  const d = new Date(start.getTime());
  if (u === 'heures') d.setTime(d.getTime() + n * 3600_000);
  else if (u === 'jours') d.setDate(d.getDate() + n);
  else if (u === 'semaines') d.setDate(d.getDate() + 7 * n);
  else d.setMonth(d.getMonth() + n);
  return d;
}

export type Etat = 'en_attente' | 'annulee' | 'suspendu' | 'levee' | 'terminee' | 'interdit' | 'annule';

export function etat(r: Pick<Retention, 'status' | 'decision' | 'suspension_end' | 'lifted_at'>, now = new Date()): Etat {
  if (r.status === 'en_attente') return 'en_attente';
  if (r.decision === 'annulee') return 'annulee';
  const enCours = !r.lifted_at && !!r.suspension_end && new Date(r.suspension_end) > now;
  if (r.decision === 'annulation') return enCours ? 'interdit' : 'annule';
  if (r.lifted_at) return 'levee';
  return enCours ? 'suspendu' : 'terminee';
}

export const ETATS: Record<Etat, { label: string; tone: 'warning' | 'neutral' | 'danger' | 'success' | 'info' }> = {
  en_attente: { label: 'En attente', tone: 'warning' },
  annulee: { label: 'Traitée — rétention annulée', tone: 'success' },
  suspendu: { label: 'Traitée — permis suspendu', tone: 'danger' },
  levee: { label: 'Traitée — suspension levée', tone: 'info' },
  terminee: { label: 'Traitée — suspension terminée', tone: 'neutral' },
  interdit: { label: 'Permis annulé — interdiction de conduire', tone: 'danger' },
  annule: { label: 'Permis annulé — interdiction terminée', tone: 'neutral' },
};
