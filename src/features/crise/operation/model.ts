// Opérations (dispositifs de type « OPERATION ») : cibles, résultats et bilan.
export type OpKind = 'interpellation' | 'garde_a_vue' | 'controle_identite' | 'controle_vehicule' | 'controle_commerce' | 'perquisition'
  | 'saisie_stupefiants' | 'saisie_armes' | 'saisie_numeraire' | 'saisie_vehicule' | 'saisie_autre' | 'verbalisation' | 'fermeture_administrative'
  | 'controle_fiscal' | 'redressement' | 'autre'
  | 'personne_controlee' | 'personne_recherchee' | 'depistage' | 'depistage_positif' | 'retention_permis' | 'immobilisation_vehicule'
  | 'mise_fourriere' | 'refus_obtemperer' | 'delit_routier' | 'marchandise_saisie';
export type CibleKind = 'personne' | 'commerce' | 'lieu';
export type CibleStatus = 'a_traiter' | 'en_cours' | 'traitee' | 'interpellee' | 'fermee' | 'rien' | 'absente';

export interface OpCible { id: string; dispositif_id: string; kind: CibleKind; label: string; watch_id: string | null; company_id: string | null; address: string | null;
  notes: string | null; account_id: string | null; status: CibleStatus; result: string | null; created_at: string; updated_at: string; updated_by_name: string | null; removed_at: string | null }
export interface OpFait { id: string; dispositif_id: string; account_id: string | null; cible_id: string | null; kind: OpKind; quantity: number; location: string | null;
  note: string | null; at: string; created_by_name: string | null; cancelled_at: string | null; cancelled_by_name: string | null; cancel_reason: string | null }
export interface OpBilan { totaux: Partial<Record<OpKind, number>>; resultats: number; services: { account_id: string | null; name: string; totaux: Partial<Record<OpKind, number>> }[];
  cibles: Partial<Record<CibleStatus, number>>; cibles_total: number; services_engages: number }

export const OP_KINDS: { kind: OpKind; label: string; unit: string; group: 'Personnes' | 'Contrôles' | 'Saisies' | 'Mesures' }[] = [
  { kind: 'interpellation', label: 'Interpellations', unit: 'personne(s)', group: 'Personnes' },
  { kind: 'garde_a_vue', label: 'Gardes à vue', unit: 'personne(s)', group: 'Personnes' },
  { kind: 'personne_recherchee', label: 'Personnes recherchées découvertes', unit: 'personne(s)', group: 'Personnes' },
  { kind: 'refus_obtemperer', label: 'Refus d’obtempérer', unit: 'fait(s)', group: 'Personnes' },
  { kind: 'personne_controlee', label: 'Personnes contrôlées', unit: 'personne(s)', group: 'Contrôles' },
  { kind: 'controle_identite', label: 'Contrôles d’identité', unit: 'contrôle(s)', group: 'Contrôles' },
  { kind: 'controle_vehicule', label: 'Véhicules contrôlés', unit: 'véhicule(s)', group: 'Contrôles' },
  { kind: 'depistage', label: 'Dépistages (alcool / stupéfiants)', unit: 'dépistage(s)', group: 'Contrôles' },
  { kind: 'depistage_positif', label: 'Dépistages positifs', unit: 'conducteur(s)', group: 'Contrôles' },
  { kind: 'controle_commerce', label: 'Contrôles de commerces', unit: 'commerce(s)', group: 'Contrôles' },
  { kind: 'perquisition', label: 'Perquisitions', unit: 'perquisition(s)', group: 'Contrôles' },
  { kind: 'controle_fiscal', label: 'Contrôles fiscaux', unit: 'contrôle(s)', group: 'Contrôles' },
  { kind: 'saisie_stupefiants', label: 'Stupéfiants saisis', unit: 'g', group: 'Saisies' },
  { kind: 'saisie_armes', label: 'Armes saisies', unit: 'arme(s)', group: 'Saisies' },
  { kind: 'saisie_numeraire', label: 'Numéraire saisi', unit: '€', group: 'Saisies' },
  { kind: 'saisie_vehicule', label: 'Véhicules saisis', unit: 'véhicule(s)', group: 'Saisies' },
  { kind: 'marchandise_saisie', label: 'Marchandises saisies', unit: 'objet(s)', group: 'Saisies' },
  { kind: 'saisie_autre', label: 'Autres saisies', unit: 'objet(s)', group: 'Saisies' },
  { kind: 'redressement', label: 'Redressements / avoirs saisis', unit: '€', group: 'Saisies' },
  { kind: 'verbalisation', label: 'Verbalisations', unit: 'PV', group: 'Mesures' },
  { kind: 'delit_routier', label: 'Délits routiers', unit: 'délit(s)', group: 'Mesures' },
  { kind: 'retention_permis', label: 'Permis retenus', unit: 'permis', group: 'Mesures' },
  { kind: 'immobilisation_vehicule', label: 'Véhicules immobilisés', unit: 'véhicule(s)', group: 'Mesures' },
  { kind: 'mise_fourriere', label: 'Mises en fourrière', unit: 'véhicule(s)', group: 'Mesures' },
  { kind: 'fermeture_administrative', label: 'Fermetures administratives', unit: 'commerce(s)', group: 'Mesures' },
  { kind: 'autre', label: 'Autres résultats', unit: '', group: 'Mesures' },
];
const OTHER = { kind: 'autre' as OpKind, label: 'Autres résultats', unit: '', group: 'Mesures' as const };
export const kindInfo = (k: OpKind) => OP_KINDS.find((x) => x.kind === k) ?? OTHER;

export const CIBLE_KINDS: Record<CibleKind, string> = { personne: 'Personne', commerce: 'Commerce / entreprise', lieu: 'Lieu / point de deal' };
export const CIBLE_STATUS: Record<CibleStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning' }> = {
  a_traiter: { label: 'À traiter', tone: 'neutral' }, en_cours: { label: 'En cours', tone: 'info' }, traitee: { label: 'Traitée', tone: 'success' },
  interpellee: { label: 'Interpellée', tone: 'danger' }, fermee: { label: 'Fermée', tone: 'danger' }, rien: { label: 'Rien à signaler', tone: 'neutral' },
  absente: { label: 'Absente / introuvable', tone: 'warning' },
};

/** Quantité lisible avec son unité (€ et grammes en format français). */
export function formatQty(k: OpKind, q: number): string {
  const unit = kindInfo(k).unit;
  if (k === 'saisie_stupefiants' && q >= 1000) return `${(q / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`;
  const n = q.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return unit === '€' ? `${n} €` : unit ? `${n} ${unit}` : n;
}

/** Texte de bilan proposé à la clôture. */
export function bilanText(b: OpBilan): string {
  const lines = OP_KINDS.filter((k) => (b.totaux[k.kind] ?? 0) > 0).map((k) => `- ${k.label} : ${formatQty(k.kind, Number(b.totaux[k.kind]))}`);
  const traitees = b.cibles_total - (b.cibles.a_traiter ?? 0) - (b.cibles.en_cours ?? 0);
  return [`Bilan de l’opération (${b.services_engages} service(s) engagé(s), ${b.resultats} résultat(s) saisi(s)) :`, ...(lines.length ? lines : ['- Aucun résultat saisi']),
    `- Cibles traitées : ${traitees} sur ${b.cibles_total}`].join('\n');
}
