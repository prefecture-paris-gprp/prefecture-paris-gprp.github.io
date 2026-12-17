import type { Attachment } from '@/components/ui/Attachments';
type BadgeTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

export type DemarcheKind = 'entreprise' | 'evenement' | 'suggestion';
export type DemarcheStatus = 'deposee' | 'instruction' | 'complement' | 'acceptee' | 'refusee' | 'annulee';

export interface Demarche {
  id: string; ref: string; kind: DemarcheKind; requester_id: string; requester_label: string; title: string; data: Record<string, unknown>;
  status: DemarcheStatus; decision_note: string | null; decided_at: string | null; decided_by_name: string | null; company_id: string | null;
  assigned_name: string | null; created_at: string; updated_at: string; last_message_at: string; requester_read_at: string | null; staff_read_at: string | null;
}
export interface DemarcheMessage { id: string; demarche_id: string; from_staff: boolean; author_name: string | null; body: string; attachments: Attachment[]; created_at: string }
export interface InboxDemarche { id: string; ref: string; kind: DemarcheKind; title: string; status: DemarcheStatus; requester_label: string;
  discord_username: string | null; assigned_name: string | null; created_at: string; last_message_at: string; unread: boolean; company_id: string | null }

export const KINDS: Record<DemarcheKind, { label: string; short: string; text: string; identity: boolean }> = {
  entreprise: { label: 'Demande de création d’entreprise', short: 'Création d’entreprise',
    text: 'Présentez votre projet : la Préfecture l’instruit et peut créer l’entreprise, dont vous devenez le dirigeant.', identity: true },
  evenement: { label: 'Demande d’organisation d’événement', short: 'Organisation d’événement',
    text: 'Concert, course, rassemblement, festival… Déclarez votre événement et ses besoins (police, secours, voirie).', identity: true },
  suggestion: { label: 'Suggestion d’événement', short: 'Suggestion d’événement',
    text: 'Une idée d’événement pour la ville ? Proposez-la à la Préfecture.', identity: false },
};
export const KIND_LIST: DemarcheKind[] = ['entreprise', 'evenement', 'suggestion'];

export function statusLabel(kind: DemarcheKind, s: DemarcheStatus): { label: string; tone: BadgeTone } {
  switch (s) {
    case 'deposee': return { label: 'Déposée', tone: 'info' };
    case 'instruction': return { label: kind === 'suggestion' ? 'À l’étude' : 'En instruction', tone: 'info' };
    case 'complement': return { label: 'Complément demandé', tone: 'warning' };
    case 'acceptee': return { label: kind === 'suggestion' ? 'Retenue' : 'Acceptée', tone: 'success' };
    case 'refusee': return { label: kind === 'suggestion' ? 'Non retenue' : 'Refusée', tone: 'danger' };
    default: return { label: 'Annulée', tone: 'neutral' };
  }
}
export const isOpen = (s: DemarcheStatus) => s === 'deposee' || s === 'instruction' || s === 'complement';

export const SECTEURS: Record<string, string> = {
  commerce: 'Commerce', restauration: 'Restauration, bar', automobile: 'Automobile, garage', transport: 'Transport, livraison', agriculture: 'Agriculture, viticulture',
  industrie: 'Industrie, artisanat', services: 'Services', loisirs: 'Loisirs, culture, événementiel', immobilier: 'Immobilier, BTP', securite: 'Sécurité privée',
  sante: 'Santé, bien-être', autre: 'Autre',
};
export const FORMES: Record<string, string> = { EI: 'Entreprise individuelle', SARL: 'SARL', SAS: 'SAS', SA: 'SA', autre: 'Autre' };
export const EVENT_TYPES: Record<string, string> = {
  concert: 'Concert, soirée', sport: 'Compétition sportive', course: 'Course (véhicules, à pied…)', rassemblement: 'Rassemblement, manifestation',
  salon: 'Salon, foire, marché', festival: 'Festival, fête', ceremonie: 'Cérémonie, commémoration', autre: 'Autre',
};
export const ORGANISATEURS: Record<string, string> = { particulier: 'À titre personnel', entreprise: 'Une entreprise', association: 'Une association' };
export const BESOINS: Record<string, string> = {
  police: 'Présence des forces de l’ordre', secours: 'Dispositif de secours', fermeture_voies: 'Fermeture de voies', stationnement: 'Stationnement réservé',
  son: 'Diffusion sonore', buvette: 'Buvette, vente sur place',
};

const dt = (v: unknown) => (typeof v === 'string' ? new Date(v).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }) : '');
const euro = (v: unknown) => `${new Intl.NumberFormat('fr-FR').format(Number(v))} €`;

/** Lignes « libellé / valeur » du formulaire déposé, dans l'ordre du formulaire. */
export function summary(kind: DemarcheKind, d: Record<string, unknown>): [string, string][] {
  const s = (k: string) => (d[k] == null || d[k] === '' ? null : String(d[k]));
  const rows: [string, string | null][] = kind === 'entreprise' ? [
    ['Nom', s('nom')], ['Secteur', SECTEURS[s('secteur') ?? ''] ?? s('secteur')], ['Activité', s('activite')], ['Forme', FORMES[s('forme') ?? ''] ?? s('forme')],
    ['Adresse ou locaux', s('adresse')], ['Employés prévus', s('employes')], ['Apport de départ', d.apport != null ? euro(d.apport) : null],
    ['Associés', s('associes')], ['Projet', s('projet')], ['Contact en jeu', s('contact')],
  ] : kind === 'evenement' ? [
    ['Événement', s('titre')], ['Type', EVENT_TYPES[s('type') ?? ''] ?? s('type')], ['Début', dt(d.debut)], ['Fin', dt(d.fin)], ['Lieu', s('lieu')],
    ['Participants attendus', s('participants')],
    ['Organisateur', `${ORGANISATEURS[s('organisateur') ?? ''] ?? ''}${s('structure') ? ` : ${s('structure')}` : ''}`],
    ['Description', s('description')], ['Sécurité prévue', s('securite')],
    ['Besoins', Array.isArray(d.besoins) && d.besoins.length ? (d.besoins as string[]).map((b) => BESOINS[b] ?? b).join(', ') : null],
    ['Contact en jeu', s('contact')],
  ] : [
    ['Idée', s('titre')], ['Type', EVENT_TYPES[s('type') ?? ''] ?? s('type')], ['Description', s('description')], ['Période souhaitée', s('periode')],
    ['Lieu suggéré', s('lieu')], ['Public visé', s('public')],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

/** « 2026-12-20T18:00 » (saisie locale) → ISO, ou chaîne vide. */
export const localToIso = (v: string) => (v ? new Date(v).toISOString() : '');
