import type { Attachment } from '@/components/ui/Attachments';
import { supabase } from '@/lib/supabase';

export type CrisisType = 'ORSEC' | 'NOVI' | 'OPERATION';
/** Libellé affiché du type (OPERATION → OPÉRATION). */
export const typeLabel = (t: string) => (t === 'OPERATION' ? 'OPÉRATION' : t);
export type CrisisStatus = 'preparation' | 'actif' | 'cloture';
export type CrisisLevel = 'veille' | 'pre_alerte' | 'activation' | 'renforcee' | 'levee';
export type MissionStatus = 'non_prise' | 'prise' | 'en_cours' | 'terminee' | 'bloquee' | 'intervention';
export type MobStatus = 'non_declare' | 'en_cours' | 'mobilise' | 'partiel' | 'indisponible';
export type Situation = 'maitrisee' | 'evolution' | 'degradee' | 'critique';
export type Category = 'securite_publique' | 'secours' | 'administratif' | 'menaces' | 'naturels' | 'technologiques' | 'industriels' | 'accidents';
export type Famille = 'generique' | 'ordre_public' | 'secours' | 'naturel' | 'incendie' | 'accident' | 'chimbio' | 'seveso' | 'menace' | 'techno' | 'pollution' | 'administratif';
export type Gravity = 'mineure' | 'moderee' | 'grave' | 'majeure';
export type Priority = 'basse' | 'normale' | 'haute' | 'critique';
export interface Zone { lieu?: string; adresse?: string; secteur?: string; infrastructures?: string; population?: string }
export interface Alerte { origine?: string; signale_at?: string; service?: string; auteur?: string; infos?: string; confirmation?: 'confirmee' | 'suspectee' | 'evaluation' }
export interface ModeleService { key: string; label: string; match: string[]; required: boolean; instructions: string | null }
export interface ModeleMission { title: string; description: string | null; service: string; priority: Priority; responsible: string | null; due_minutes: number | null }
export interface Modele {
  id: string; code: string; name: string; category: Category; subcategory: string | null; famille: Famille; type: CrisisType; description: string | null;
  objective: string | null; nature: string | null; gravity: Gravity; priority: Priority; trigger_conditions: string | null; closure_conditions: string | null;
  consignes: string | null; services: ModeleService[]; missions: ModeleMission[]; specific: Record<string, string>; active: boolean; builtin: boolean;
  version: number; updated_at: string; updated_by_name: string | null;
}
export type MaterielCat = 'vehicule' | 'equipement' | 'specialise' | 'communication' | 'autre';

export interface Materiel { categorie: MaterielCat; designation: string; quantite: number }
export interface Fiche {
  rep_grade: string | null; rep_last_name: string | null; rep_first_name: string | null; rep_phone: string | null; rep_function: string | null;
  rep_service: string | null; rep_email: string | null; rep_discord: string | null; rep_notes: string | null;
  sup_grade: string | null; sup_last_name: string | null; sup_first_name: string | null; sup_phone: string | null; sup_function: string | null; sup_discord: string | null;
  consignes: string | null; staff_total: number | null; staff_lead: number | null; skills: string | null; availability: string | null;
  materiel: Materiel[]; observations: string | null; updated_at: string; updated_by_name: string | null;
}
export interface FicheOverview { account_id: string; name: string; kind: 'prefecture' | 'service'; fiche: Fiche | null }
export interface FicheDetail { account_id: string; name: string; kind: string; fiche: Fiche | null; canEdit: boolean;
  members: { discord_id: string; name: string; role: 'responsable' | 'membre' }[] }

export interface Dispositif {
  id: string; ref: string; name: string; type: CrisisType; status: CrisisStatus; level: CrisisLevel; authority: string | null; reason: string | null;
  situation: string | null; zone: string | null; observations: string | null; consignes: string | null; planned_at: string | null; activated_at: string | null;
  created_at: string; created_by_name: string | null; updated_at: string; closed_at: string | null; close_reason: string | null; close_authority: string | null;
  close_observations: string | null; closed_by_name: string | null; bilan: string | null;
  modele_id: string | null; modele_version: number | null; modele_snapshot: Modele | null; category: Category | null; subcategory: string | null; famille: Famille;
  description: string | null; objective: string | null; nature: string | null; gravity: Gravity | null; priority: Priority | null;
  trigger_conditions: string | null; closure_conditions: string | null; zones: Zone[]; alert: Alerte; specific: Record<string, string>; carte_id: string | null;
}
export interface CrisisService {
  id: string; dispositif_id: string; account_id: string; account_name: string; instructions: string | null; added_at: string; removed_at: string | null;
  ack_at: string | null; ack_by_name: string | null; mob_status: MobStatus; staff_theoretical: number | null; staff_mobilized: number | null; vehicles: number | null;
  means_available: string | null; means_unavailable: string | null; delay: string | null; difficulties: string | null; mob_notes: string | null;
  declared_at: string | null; declared_by_name: string | null; fiche_snapshot: Fiche | null; required: boolean; modele_key: string | null;
}
export interface Mission {
  id: string; dispositif_id: string; account_id: string; title: string; description: string | null; objective: string | null; instructions: string | null;
  responsible: string | null; info: string | null; due_at: string | null; status: MissionStatus; status_note: string | null; status_at: string | null;
  status_by_name: string | null; created_at: string; created_by_name: string | null; removed_at: string | null; priority: Priority; due_minutes: number | null;
}
export interface Rapport {
  id: string; dispositif_id: string; account_id: string; account_name: string; author_name: string; author_function: string; subject: string; description: string;
  difficulties: string | null; needs: string | null; situation: Situation; created_at: string; mission_id: string | null;
}
export interface CrisisMessage {
  id: string; dispositif_id: string; kind: 'annonce' | 'message' | 'demande' | 'reponse'; account_id: string | null; parent_id: string | null;
  category: string | null; subject: string | null; body: string; important: boolean; status: 'attente' | 'repondue' | 'close' | null; from_prefecture: boolean;
  author_name: string; author_service: string; created_at: string; attachments?: Attachment[];
}
export interface CrisisDoc { id: string; dispositif_id: string; mission_id: string | null; name: string; category: string; path: string; size: number | null;
  mime: string | null; accounts: string[] | null; created_at: string; created_by_name: string | null; removed_at: string | null }
export interface JournalEntry { id: number; dispositif_id: string | null; account_id: string | null; action: string; label: string; details: unknown;
  actor_name: string | null; created_at: string }
export interface MyDispositif { dispositif_id: string; account_id: string; account_name: string; ref: string; name: string; type: CrisisType; status: CrisisStatus;
  level: CrisisLevel; activated_at: string | null; closed_at: string | null }

export const STATUS: Record<CrisisStatus, { label: string; tone: 'info' | 'danger' | 'neutral' }> = {
  preparation: { label: 'En préparation', tone: 'info' }, actif: { label: 'ACTIF', tone: 'danger' }, cloture: { label: 'Clôturé', tone: 'neutral' },
};
/** Niveaux internes au site (pas une classification réglementaire). */
export const LEVELS: Record<CrisisLevel, { label: string; cls: string }> = {
  veille: { label: 'Veille', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600' },
  pre_alerte: { label: 'Pré-alerte', cls: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800' },
  activation: { label: 'Activation', cls: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950 dark:text-orange-200 dark:border-orange-800' },
  renforcee: { label: 'Mobilisation renforcée', cls: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-200 dark:border-red-800' },
  levee: { label: 'Levée du dispositif', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800' },
};
export const MISSION: Record<MissionStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }> = {
  non_prise: { label: 'Non prise en compte', tone: 'neutral' }, prise: { label: 'Prise en compte', tone: 'info' }, en_cours: { label: 'En cours', tone: 'info' },
  terminee: { label: 'Terminée', tone: 'success' }, bloquee: { label: 'Bloquée', tone: 'danger' }, intervention: { label: 'Intervention préfectorale requise', tone: 'warning' },
};
export const MOB: Record<MobStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }> = {
  non_declare: { label: 'Non déclarée', tone: 'neutral' }, en_cours: { label: 'Mobilisation en cours', tone: 'info' }, mobilise: { label: 'Mobilisé', tone: 'success' },
  partiel: { label: 'Partiellement mobilisé', tone: 'warning' }, indisponible: { label: 'Indisponible', tone: 'danger' },
};
export const SITUATION: Record<Situation, { label: string; tone: 'success' | 'info' | 'warning' | 'danger' }> = {
  maitrisee: { label: 'Maîtrisée', tone: 'success' }, evolution: { label: 'En évolution', tone: 'info' }, degradee: { label: 'Dégradée', tone: 'warning' }, critique: { label: 'Critique', tone: 'danger' },
};
export const DEMANDE_CAT: Record<string, string> = {
  moyens: 'Manque de moyens', operationnelle: 'Difficulté opérationnelle', renfort: 'Besoin de renfort', clarification: 'Demande de clarification',
  coordination: 'Difficulté de coordination', autre: 'Autre situation',
};
export const MATERIEL_CAT: Record<MaterielCat, string> = {
  vehicule: 'Véhicules', equipement: 'Équipements', specialise: 'Matériels spécialisés', communication: 'Moyens de communication', autre: 'Autres ressources',
};
export const DOC_CAT: Record<string, string> = {
  arrete: 'Arrêté préfectoral', note: 'Note de service', instruction: 'Instruction', carte: 'Cartographie', administratif: 'Document administratif',
  consignes: 'Fiche de consignes', annexe: 'Annexe', autre: 'Autre',
};

export const CATEGORIES: Record<Category, string> = {
  securite_publique: 'Sécurité publique', secours: 'Secours et gestion de crise', administratif: 'Procédures administratives', menaces: 'Risques majeurs et menaces',
  naturels: 'Risques naturels', technologiques: 'Risques technologiques', industriels: 'Risques industriels', accidents: 'Accidents collectifs',
};
export const GRAVITY: Record<Gravity, { label: string; tone: 'neutral' | 'info' | 'warning' | 'danger' }> = {
  mineure: { label: 'Gravité mineure', tone: 'neutral' }, moderee: { label: 'Gravité modérée', tone: 'info' }, grave: { label: 'Gravité élevée', tone: 'warning' },
  majeure: { label: 'Gravité majeure', tone: 'danger' },
};
export const PRIORITY: Record<Priority, { label: string; tone: 'neutral' | 'info' | 'warning' | 'danger' }> = {
  basse: { label: 'Priorité basse', tone: 'neutral' }, normale: { label: 'Priorité normale', tone: 'info' }, haute: { label: 'Priorité haute', tone: 'warning' },
  critique: { label: 'Priorité critique', tone: 'danger' },
};
export const CONFIRMATION: Record<NonNullable<Alerte['confirmation']>, string> = {
  confirmee: 'Situation confirmée', suspectee: 'Situation suspectée', evaluation: 'En cours d’évaluation',
};
export const PRIORITY_ORDER: Record<Priority, number> = { critique: 0, haute: 1, normale: 2, basse: 3 };
/** Comptes de service correspondant à un service suggéré par un modèle. */
export const matchAccounts = <T extends { name: string }>(svc: ModeleService, accounts: T[]) =>
  accounts.filter((a) => svc.match.some((m) => a.name.toLowerCase().includes(m.toLowerCase())));
/** Catégories de services (ordre d'affichage) ; reconnaissance par le nom du compte. */
const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const SERVICE_GROUPS: { label: string; items: { label: string; test: (n: string) => boolean }[] }[] = [
  { label: 'Gestionnaire des routes', items: [{ label: 'DIRIF', test: (n) => n.includes('dirif') }] },
  { label: 'Forces de sécurité intérieure', items: [
    { label: 'Police Nationale', test: (n) => n.includes('police') && !n.includes('prefecture') },
    { label: 'Gendarmerie Nationale', test: (n) => n.includes('gendarmerie') },
    { label: 'GIGN', test: (n) => n.includes('gign') },
    { label: 'FIPN / RAID', test: (n) => n.includes('fipn') || n.includes('raid') },
  ] },
  { label: 'Secours', items: [
    { label: 'BSPP', test: (n) => n.includes('bspp') || n.includes('pompier') },
    { label: 'SAMU', test: (n) => n.includes('samu') },
  ] },
  { label: 'Autorité publique', items: [
    { label: 'Préfecture de police', test: (n) => n.includes('prefecture') },
    { label: 'Tribunal', test: (n) => n.includes('tribunal') || n.includes('justice') },
  ] },
];
/** Range les comptes de service par catégorie ; les autres vont dans « Autres services ». */
export function groupAccounts<T extends { name: string }>(accounts: T[]) {
  const used = new Set<T>();
  const groups = SERVICE_GROUPS.map((g) => ({
    label: g.label,
    items: g.items.flatMap((it) => accounts.filter((a) => !used.has(a) && it.test(fold(a.name))).map((a) => { used.add(a); return a; })),
  }));
  groups.push({ label: 'Autres services', items: accounts.filter((a) => !used.has(a)) });
  return groups.filter((g) => g.items.length > 0);
}
export const delayLabel = (min: number | null | undefined) =>
  !min ? null : min < 60 ? `H+${min} min` : min % 60 === 0 ? `H+${min / 60}` : `H+${Math.floor(min / 60)} h ${min % 60}`;

export const repName = (f: Pick<Fiche, 'rep_grade' | 'rep_first_name' | 'rep_last_name'> | null | undefined) =>
  f?.rep_last_name ? [f.rep_grade, f.rep_first_name, f.rep_last_name.toUpperCase()].filter(Boolean).join(' ') : null;
export const supName = (f: Fiche | null | undefined) =>
  f?.sup_last_name ? [f.sup_grade, f.sup_first_name, f.sup_last_name.toUpperCase()].filter(Boolean).join(' ') : null;
export const vehiclesOf = (f: Fiche | null | undefined) => (f?.materiel ?? []).filter((m) => m.categorie === 'vehicule').reduce((s, m) => s + m.quantite, 0);
export const isLate = (m: Mission) => !!m.due_at && m.status !== 'terminee' && new Date(m.due_at).getTime() < Date.now();

/** Chargement complet d'un dispositif (Préfecture, ou service : la base filtre ce qui le concerne). */
export async function loadDispositif(id: string) {
  const [d, s, m, r, msg, docs, j] = await Promise.all([
    supabase.from('crise_dispositifs').select('*').eq('id', id).maybeSingle(),
    supabase.from('crise_services').select('*').eq('dispositif_id', id).is('removed_at', null).order('account_name'),
    supabase.from('crise_missions').select('*').eq('dispositif_id', id).is('removed_at', null).order('created_at'),
    supabase.from('crise_rapports').select('*').eq('dispositif_id', id).order('created_at', { ascending: false }),
    supabase.from('crise_messages').select('*').eq('dispositif_id', id).order('created_at'),
    supabase.from('crise_documents').select('*').eq('dispositif_id', id).is('removed_at', null).order('created_at', { ascending: false }),
    supabase.from('crise_journal').select('*').eq('dispositif_id', id).order('created_at', { ascending: false }).limit(500),
  ]);
  for (const x of [d, s, m, r, msg, docs, j]) if (x.error) throw x.error;
  return {
    d: d.data as Dispositif | null, services: (s.data ?? []) as CrisisService[], missions: (m.data ?? []) as Mission[], rapports: (r.data ?? []) as Rapport[],
    messages: (msg.data ?? []) as CrisisMessage[], docs: (docs.data ?? []) as CrisisDoc[], journal: (j.data ?? []) as JournalEntry[],
  };
}
export type DispositifData = Awaited<ReturnType<typeof loadDispositif>>;

/** Actualisation en direct d'un dispositif. */
export function subscribeDispositif(id: string, reload: () => void) {
  const ch = supabase.channel(`crise-${id}-${crypto.randomUUID()}`);
  for (const table of ['crise_dispositifs', 'crise_services', 'crise_missions', 'crise_rapports', 'crise_messages', 'crise_documents']) {
    ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: table === 'crise_dispositifs' ? `id=eq.${id}` : `dispositif_id=eq.${id}` }, reload);
  }
  ch.subscribe();
  return () => { void supabase.removeChannel(ch); };
}

export async function openDoc(path: string) {
  const { data, error } = await supabase.storage.from('crise').createSignedUrl(path, 300);
  if (error || !data) throw error ?? new Error('Lien indisponible');
  window.open(data.signedUrl, '_blank', 'noopener');
}
