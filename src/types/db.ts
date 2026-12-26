import type { ContractTemplate, MappingEntry } from '@shared/contract.ts';
/** Types alignés sur le schéma SQL (supabase/migrations). */
export type AccountStatus = 'pending' | 'approved' | 'suspended' | 'refused' | 'revoked';

export interface Profile {
  id: string;
  discord_id: string | null;
  discord_username: string | null;
  avatar_url: string | null;
  photo_path: string | null;
  rp_name: string | null;
  status: AccountStatus;
  grade_id: string | null;
  service_id: string | null;
  approved_at: string | null;
  created_at: string;
  first_name?: string | null; last_name?: string | null; access_kind?: 'prefecture' | 'entreprise' | 'service' | 'citoyen' | null;
  company_name?: string | null; request_note?: string | null; requested_at?: string | null;
  beta_tester_at?: string | null; beta_tester_by_name?: string | null;
  approved_by_role?: boolean; extra_kind?: 'prefecture' | 'entreprise' | 'service' | null; extra_company?: string | null; extra_note?: string | null; extra_requested_at?: string | null;
  external_grade?: string | null;
}

export interface Service { id: string; code: string; name: string; description: string | null; active: boolean; sort_order: number; removed_at?: string | null }
export interface Grade { id: string; name: string; service_id: string | null; rank: number; active: boolean; removed_at?: string | null }
export interface PermissionRow { code: string; category: string; label: string; description: string | null; sensitive: boolean }

export interface AccessEvent {
  id: number; user_id: string; action: string; from_status: AccountStatus | null; to_status: AccountStatus | null;
  details: Record<string, unknown>; reason: string | null; actor_id: string | null; created_at: string;
}

export interface AuditEntry {
  id: number; at: string; actor_id: string | null; actor_discord_id: string | null; action: string; entity: string;
  entity_id: string | null; before: unknown; after: unknown; module: string | null; reason: string | null; result: string;
}

export interface Notification {
  id: string; user_id: string; category: string; priority: 'low' | 'normal' | 'high' | 'urgent'; title: string;
  body: string | null; link: string | null; read_at: string | null; created_at: string;
}

export interface MyAssociation { association_id: string; code: string; name: string; role: 'president' | 'tresorier' | 'secretaire' | 'membre'; status: 'active' | 'suspendue' }
export interface MyCompany { company_id: string; code: string; name: string; role: 'dirigeant' | 'acces_exceptionnel'; valid_until: string | null;
  /** Entreprise désignée convoyeur de fonds (chargé côté client). */
  convoyeur?: boolean }

export interface Company {
  id: string; code: string; legacy_id: string | null; name: string; activity: string | null; aliases: string[];
  exemption_mode: 'auto' | 'accordee' | 'aucune'; activity_start_period: string | null; active: boolean; created_at: string;
  siren?: string | null; siret?: string | null;
  convoyeur?: boolean; convoyeur_id?: string | null;
  /** Jour de début de la semaine déclarée (1 = lundi … 7 = dimanche). */
  week_start?: number;
}

export interface CompanyLeader {
  id: string; company_id: string; discord_id: string; rp_name: string; started_at: string; ended_at: string | null;
  reason: string | null; end_reason: string | null; changed_by: string | null; changed_at: string;
}

export interface CompanyAccess {
  id: string; company_id: string; discord_id: string; role: 'dirigeant' | 'acces_exceptionnel' | 'declarant'; rp_name?: string | null; valid_from: string;
  valid_until: string | null; suspended: boolean; reason: string | null; revoked_at: string | null; revoke_reason: string | null;
}

export interface CompanyEmployee {
  id: string; company_id: string; full_name: string; discord_id: string | null; position: string | null;
  hired_at: string | null; left_at: string | null; left_reason: string | null; weekly_salary: number | null;
}

export interface Tranche { de: number; a: number | null; base: number; taux: number; libelle: string; montant: number }

export interface Declaration {
  id: string; ref: string; company_id: string; period: string; version: number; supersedes_id: string | null;
  period_start?: string | null; period_end?: string | null;
  status: 'submitted' | 'validated' | 'rejected' | 'superseded'; rectificative: boolean; late: boolean; no_activity: boolean;
  account_balance?: number | null;
  ca: number; charges: number; masse: number; nb_salaries: number; resultat: number; impot_brut: number; impot: number;
  cotisations_brutes: number; cotisations: number; maj_pct: number; majoration: number; credit: number; total: number;
  detail: { is: Tranche[]; cot: Tranche[]; cotBase: string } & ChargesCap;
  salaries: { nom: string; salaire: number }[];
  justificatifs?: { path: string; name: string; size: number | null }[];
  exoneration: null | { rang: number; sur: number; tauxIS: number; tauxCot: number; montantIS: number; montantCot: number; montantAutres?: number; fin: string };
  declarant_name: string; note: string | null; submitted_at: string; deadline: string; review_note: string | null;
  late_waived_amount?: number | null; late_waived_at?: string | null; late_waived_by_name?: string | null; late_waived_reason?: string | null;
}

export interface Assessment {
  id: string; ref: string; company_id: string; declaration_id: string; version: number; status: 'a_payer' | 'payee' | 'annulee' | 'remplacee';
  amount: number; issued_at: string; due_at: string; paid_at: string | null; pdf_status: 'pending' | 'generated' | 'failed'; pdf_path: string | null;
  snapshot?: Record<string, unknown>; image_status?: 'pending' | 'generated' | 'failed' | null; image_path?: string | null;
}

export interface DeclarationPreview {
  ca: number; charges: number; masse: number; resultat: number; impotBrut: number; impot: number; cotisationsBrutes: number;
  cotisations: number; majPct: number; majoration: number; total: number; late: boolean; deadline: string; period: string;
  ruleVersion: number; exoneration: Declaration['exoneration']; justifSeuil?: number | null;
  autres?: number; autresBruts?: number;
  detail: { is: Tranche[]; cot: Tranche[]; cotBase: string; salaries: { nom: string; salaire: number; cotisation: number; taux: number }[] } & ChargesCap & AutresDetail;
}

/** Ligne d'un impôt personnalisé dans le détail du calcul (absent sur les anciennes déclarations). */
export interface AutreLigne {
  id: string; nom: string; assiette: string; calcul: 'taux' | 'bareme' | 'paliers' | 'forfait'; taux?: number | null; montantForfait?: number | null;
  seuil?: number | null; base: number | null; brut: number; exoneration: number; montant: number; tranches: Tranche[];
  salaries: { nom: string; salaire: number; montant: number }[]; nbSalaries: number | null;
}
export interface AutresDetail { autres?: AutreLigne[] }

/** Plafond des charges déductibles (absent sur les anciennes déclarations). */
export interface ChargesCap {
  chargesDeductibles?: number; chargesNonDeductibles?: number; plafondPct?: number | null; plafondCharges?: number | null; justifie?: boolean;
}

export interface Agent {
  id: string; matricule: string; discord_id: string; profile_id: string | null; last_name: string; first_name: string;
  birth_date: string | null; phone: string | null; address: string | null; email: string | null; grade_id: string | null;
  service_id: string | null; position: string | null; superior_id: string | null; arrival_date: string | null;
  start_date: string | null; departure_date: string | null; departure_reason: string | null; access_granted: boolean;
  notes: string | null; created_at: string; updated_at: string; removed_at: string | null; removed_reason: string | null;
}

export interface AgentHistory {
  id: number; agent_id: string; action: 'creation' | 'modification' | 'depart' | 'retour' | 'liaison_compte';
  changes: Record<string, unknown>; reason: string | null; actor_name: string | null; at: string;
}

export type ContractStatus = 'brouillon' | 'a_signer' | 'signe_agent' | 'signe' | 'annule';
export interface Contract {
  id: string; ref: string; legacy_id: string | null; agent_id: string; kind: 'contrat' | 'avenant' | 'renouvellement'; parent_id: string | null;
  status: ContractStatus; requires_countersign: boolean; current_version: number; cancel_reason: string | null; signed_pdf_path: string | null;
  created_at: string; updated_at: string;
}
export interface ContractVersion {
  id: string; contract_id: string; version: number; data: Record<string, string | number | null>;
  template: ContractTemplate; template_version: number;
  content_hash: string; sent_at: string | null; revision_reason: string | null; pdf_path: string | null; pdf_status: string; created_at: string;
}
export interface ContractSignatureRow {
  id: string; contract_id: string; version_id: string; role: 'agent' | 'prefecture'; discord_id: string; rp_name: string;
  signer_quality: string | null; content_hash: string; signed_at: string; legacy: boolean;
}
export interface ContractFileTemplate { id: string; name: string; archived_at: string | null; created_at: string }
export interface ContractFileTemplateVersion {
  id: string; template_id: string; version: number; format: 'docx' | 'odt' | 'pdf'; path: string; file_name: string; sha256: string;
  tags: string[]; mapping: Record<string, MappingEntry>; defaults: Record<string, string | number>; reason: string; created_at: string;
}
export interface ContractTemplateVersion { id: string; version: number; fields: Record<string, string>; articles: { titre: string; texte: string }[]; reason: string; source: string; created_at: string }

export interface PayCalc {
  heures: number; heuresPayees: number; plafondHeures: number | null; taux: number | null; tauxSource: string; salaire: number; prime: number;
  primeNom: string; bonus: number; bonusMotif: string | null; retenueMotif: string | null; retenues: { nom: string; montant: number }[];
  totalRetenues: number; brut: number; plafonne: boolean; payeMax: number | null; regles: number;
}
export interface PayHours { id: string; agent_id: string; period: string; hours: number; bonus: number; bonus_reason: string | null; deduction: number; deduction_reason: string | null; note: string | null; entered_by_name: string | null; updated_at: string }
export interface Payslip {
  id: string; ref: string; agent_id: string; period: string; version: number; supersedes_id: string | null; status: 'valide' | 'paye' | 'remplace';
  amount: number; snapshot: PayCalc & { agent: { nom: string; matricule: string; discordId: string; grade: string | null; service: string | null }; debut: string; fin: string };
  rule_version: number; correction_reason: string | null; validated_by_name: string | null; validated_at: string; paid_by_name: string | null; paid_at: string | null;
  pdf_path: string | null; pdf_status: string; created_at: string;
}

export type AppointmentStatus = 'prevu' | 'confirme' | 'annule' | 'termine' | 'absent';
export interface Appointment {
  id: string; ref: string; visitor_last_name: string; visitor_first_name: string | null; visitor_birth_date: string | null; visitor_discord_id: string | null;
  organization: string | null; reason: string; starts_at: string; duration_minutes: number; ends_at: string; host_agent_id: string | null;
  service_id: string | null; notes: string | null; status: AppointmentStatus; expected_visitor: boolean; override_reason: string | null; created_at: string;
}
export interface AppointmentHistory { id: number; appointment_id: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; actor_name: string | null; at: string }
export interface AvailabilitySlot { id: string; agent_id: string; weekday: number; start_time: string; end_time: string }
export interface AvailabilitySettings { agent_id: string; accepting: boolean; slot_minutes: number; note: string | null; public_booking?: boolean }
export interface AvailabilityException { id: string; agent_id: string | null; kind: 'indisponible' | 'conge' | 'fermeture'; starts_at: string; ends_at: string; reason: string | null; cancelled_at: string | null }

export interface Visit {
  id: string; ref: string; visitor_id: string; kind: 'rendez_vous' | 'spontane'; status: 'present' | 'sorti' | 'annule';
  last_name: string; first_name: string | null; birth_date: string | null; discord_id: string | null; organization: string | null; quality: string | null;
  reason: string; requested_agent_id: string | null; requested_service_id: string | null; appointment_id: string | null; expected_visitor_id: string | null;
  arrived_at: string; registered_by_name: string | null; notes: string | null; match_status: 'aucun' | 'a_verifier' | 'confirme' | null;
  alert_entry_id: string | null; departed_at: string | null; departed_by_name: string | null; exit_observations: string | null; cancel_reason: string | null;
  sex?: string | null; nationality?: string | null; height_cm?: number | null; id_number?: string | null; photo_path?: string | null;
}
export interface ExpectedVisitor {
  id: string; appointment_id: string | null; visitor_last_name: string; visitor_first_name: string | null; visitor_birth_date: string | null;
  visitor_discord_id: string | null; organization: string | null; expected_at: string; host_name: string | null; service_name: string | null;
  authorized_reason: string; status: 'attendu' | 'arrive' | 'absent' | 'annule'; updated_at: string;
}
export interface VisitItem {
  id: string; visit_id: string; receipt: string; item_type: string; description: string; brand: string | null; quantity: number; condition: string | null;
  storage_location: string | null; notes: string | null; status: 'consigne' | 'a_restituer' | 'restitue' | 'restitue_partiel' | 'non_restitue' | 'conteste' | 'incident';
  deposited_at: string; deposited_by_name: string | null; returned_at: string | null; returned_by_name: string | null; return_note: string | null; incident_id: string | null;
}
export interface WatchEntry {
  id: string; ref: string; last_name: string; first_name: string | null; birth_date: string | null; discord_id: string | null; aliases: string[]; level: string;
  reason: string; instructions: string | null; status: 'a_valider' | 'actif' | 'leve' | 'expire' | 'rejete'; valid_until: string | null;
  created_by: string | null; created_by_name: string | null; created_at: string; close_reason: string | null;
  validated_at?: string | null; photo_path?: string | null; details?: Record<string, string | boolean>;
}
export interface LookupResult {
  appointments: { expected_visitor_id: string; appointment_id: string; expected_at: string; host_name: string | null; service_name: string | null;
    authorized_reason: string; visitor: string; match: 'confirmee' | 'a_verifier'; criteria: string[] }[];
  watchlist: { entry_id: string; ref: string; level: string; level_label: string; severity: number; name: string; birth_date: string | null; reason: string;
    instructions: string | null; match: 'confirmee' | 'a_verifier'; criteria: string[] }[];
  watchlist_checked: boolean; red_alert: boolean; to_verify: boolean;
}
export interface SecurityIncident { id: string; ref: string; kind: string; title: string; description: string; visit_id: string | null; status: 'ouvert' | 'clos'; resolution: string | null; created_by_name: string | null; created_at: string }
export interface SecurityNote { id: string; visitor_id: string | null; visit_id: string | null; category: string; confidentiality: 'standard' | 'restreint'; body: string; corrects_id: string | null; correction_reason: string | null; author_name: string; created_at: string }
