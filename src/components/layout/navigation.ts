import type { LucideIcon } from 'lucide-react';
import { CarFront, KeySquare, Mailbox, UserX,
  Eye, Map as MapIcon, Headset, Images, Mail,
  Activity, AlertOctagon, RadioTower, Globe, IdCard, Inbox, Award, Siren, Banknote, BarChart3, Briefcase, ClipboardCheck, ClipboardList, FileCheck2, HardDriveDownload, SearchCheck, Trophy, BookOpen, Megaphone, PenLine, Database, Landmark, Library, MessagesSquare, Bell, DoorOpen, ShieldAlert, CalendarClock, CalendarDays, Building2, Coins, Receipt, FileSignature, FilePlus2, FileSpreadsheet, FileText, FileUp, LayoutDashboard, ListChecks, Network, Scale, ScrollText, Send, ShieldCheck, UserRound, Users, Truck, HandHeart, FileStack, Smartphone, History } from 'lucide-react';
import type { PermissionCheck } from '@/auth/permissions';

export interface NavItem { to: string; label: string; icon: LucideIcon; check?: PermissionCheck; approvedOnly?: boolean;
  /** Réservé aux agents : masqué pour les comptes uniquement liés à une entreprise. */
  agentOnly?: boolean;
  /** Réservé aux comptes externes (entreprises, services publics, citoyens) : masqué pour les seuls agents. */
  partnerOnly?: boolean;
  /** Registre des radiations : affiché selon l'accès calculé par le serveur. */
  radiations?: boolean;
  /** Déclaration de dépôt de permis : rôle Discord autorisé. */
  permisDepot?: boolean;
  /** Version portable : accès calculé par le serveur (droit, service public, entreprise, rôle). */
  portable?: boolean;
  /** Compte approuvé par son rôle Discord : demande d'accès complémentaire. */
  roleRequest?: boolean }
export interface NavGroup { label: string; items: NavItem[] }

/** Seuls les modules réellement implémentés figurent ici. Le masquage d'un
 *  lien n'est pas une protection : routes et base de données sont protégées. */
export const NAVIGATION: NavGroup[] = [
  { label: 'Général', items: [
    { to: '/', label: 'Tableau de bord', icon: LayoutDashboard },
    { to: '/direction', label: 'Tableau de direction', icon: BarChart3, check: { any: ['direction.read'] } },
    { to: '/taches', label: 'Tâches', icon: ClipboardList, approvedOnly: true, agentOnly: true },
    { to: '/notifications', label: 'Notifications', icon: Bell },
    { to: '/assistance', label: 'Espace chatbot', icon: Headset, check: { any: ['chat.conseiller', 'chat.admin', 'admin.settings'] } },
    { to: '/informations', label: 'Informations', icon: Megaphone },
    { to: '/messagerie', label: 'Messagerie', icon: MessagesSquare, approvedOnly: true, agentOnly: true },
    { to: '/documents', label: 'Documents', icon: Library, check: { any: ['documents.read', 'documents.write'] } },
    { to: '/generateur', label: 'Générateur de documents', icon: FilePlus2, check: { any: ['docgen.use', 'docgen.manage'] } },
    { to: '/mon-espace', label: 'Mon espace', icon: UserRound, agentOnly: true },
    { to: '/version-portable', label: 'Version portable', icon: Smartphone, portable: true },
    { to: '/mes-contrats', label: 'Mes contrats', icon: FileSignature, approvedOnly: true, agentOnly: true },
    { to: '/mes-bulletins', label: 'Mes bulletins de paie', icon: Receipt, approvedOnly: true, agentOnly: true },
    { to: '/autorisations', label: 'Licences et autorisations', icon: FileCheck2 },
    { to: '/contact', label: 'Contacter la Préfecture', icon: Mail, partnerOnly: true },
    { to: '/radiations', label: 'Radiations', icon: UserX, radiations: true },
    { to: '/permis/depot', label: 'Déposer un permis', icon: Mailbox, permisDepot: true },
    { to: '/permis/suspensions', label: 'Suspensions en cours', icon: CarFront, permisDepot: true },
    { to: '/permis/historique', label: 'Historique par personne', icon: History, permisDepot: true },
    { to: '/demande-acces', label: 'Faire une demande d’accès', icon: Send, roleRequest: true },
  ] },
  { label: 'Préfecture', items: [
    { to: '/calendrier', label: 'Calendrier', icon: CalendarDays, approvedOnly: true, agentOnly: true },
    { to: '/disponibilites', label: 'Mes disponibilités', icon: CalendarClock, approvedOnly: true, agentOnly: true },
    { to: '/contacts', label: 'Messages de contact', icon: Mail, check: { any: ['contact.manage'] } },
    { to: '/demarches', label: 'Démarches des citoyens', icon: FileStack, check: { any: ['contact.manage', 'associations.manage'] } },
    { to: '/associations', label: 'Associations', icon: HandHeart, check: { any: ['associations.manage'] } },
    { to: '/rendez-vous-citoyens', label: 'Demandes des citoyens', icon: Inbox, check: { any: ['citizens.requests', 'calendar.read', 'calendar.write'] } },
    { to: '/espace-citoyen', label: 'Espace citoyen', icon: Globe, check: { any: ['citizens.publish'] } },
    { to: '/identites-citoyens', label: 'Identités des citoyens', icon: IdCard, check: { any: ['citizens.identities'] } },
    { to: '/permis', label: 'Permis de conduire', icon: CarFront, check: { any: ['permis.read', 'permis.write', 'permis.decide'] } },
    { to: '/organigramme', label: 'Organigramme', icon: Network, approvedOnly: true, agentOnly: true },
    { to: '/reglement', label: 'Règlement intérieur', icon: BookOpen, approvedOnly: true, agentOnly: true },
  ] },
  { label: 'Gestion de crise', items: [
    { to: '/crise', label: 'ORSEC / NOVI', icon: RadioTower, check: { any: ['crise.read', 'crise.manage'] } },
  ] },
  { label: 'Sécurité', items: [
    { to: '/securite/alerte', label: 'Alerte', icon: Siren, check: { any: ['security.visitors', 'security.watchlist'] } },
    { to: '/securite/registre', label: 'Registre des visiteurs', icon: DoorOpen, check: { any: ['security.visitors'] } },
    { to: '/securite/signalements', label: 'Signalements', icon: ShieldAlert, check: { any: ['security.watchlist', 'security.watchlist_write'] } },
    { to: '/securite/incidents', label: 'Incidents', icon: AlertOctagon, check: { any: ['security.visitors', 'security.items'] } },
  ] },
  { label: 'Ressources humaines', items: [
    { to: '/rh/agents', label: 'Personnel', icon: Users, check: { any: ['rh.read'] } },
    { to: '/rh/contrats', label: 'Contrats', icon: FileSignature, check: { any: ['rh.read', 'rh.contracts', 'rh.countersign'] } },
    { to: '/rh/modele-contrat', label: 'Modèle de contrat', icon: FileText, check: { any: ['rh.contracts'] } },
    { to: '/rh/modeles-fichiers', label: 'Modèles fichiers', icon: FileUp, check: { any: ['rh.contracts'] } },
    { to: '/recrutement', label: 'Recrutement', icon: Briefcase, check: { any: ['rh.recruit'] } },
    { to: '/rh/formations', label: 'Formations et habilitations', icon: Award, check: { any: ['rh.trainings'] } },
    { to: '/rh/entretiens', label: 'Entretiens', icon: ClipboardCheck, check: { any: ['rh.evaluations'] } },
  ] },
  { label: 'Paie', items: [
    { to: '/paie', label: 'Heures et paie', icon: Banknote, check: { any: ['paie.hours', 'paie.read', 'paie.validate', 'paie.pay'] } },
    { to: '/paie/regles', label: 'Règles de paie', icon: Coins, check: { any: ['paie.rules', 'paie.read'] } },
  ] },
  { label: 'Finances publiques', items: [
    { to: '/entreprises', label: 'Entreprises', icon: Building2, check: { any: ['finance.read', 'companies.manage'] } },
    { to: '/fiscalite/declarations', label: 'Déclarations', icon: FileSpreadsheet, check: { any: ['finance.read', 'finance.declarations'] } },
    { to: '/fiscalite/suivi', label: 'Suivi des déclarations', icon: ListChecks, check: { any: ['finance.read', 'finance.declarations'] } },
    { to: '/fiscalite/relances', label: 'Relances et mises en demeure', icon: AlertOctagon, check: { any: ['finance.read', 'finance.declarations'] } },
    { to: '/fiscalite/alertes', label: 'Alertes des déclarations', icon: Siren, check: { any: ['finance.read', 'finance.declarations', 'finance.rules'] } },
    { to: '/fiscalite/regles', label: 'Règles fiscales', icon: Scale, check: { any: ['finance.read', 'finance.rules'] } },
    { to: '/fiscalite/controles', label: 'Contrôles fiscaux', icon: SearchCheck, check: { any: ['finance.controls'] } },
    { to: '/fiscalite/convoyage', label: 'Convoyage de fonds', icon: Truck, check: { any: ['convoy.manage', 'finance.read'] } },
    { to: '/classement', label: 'Classement des entreprises', icon: Trophy, check: { any: ['finance.read', 'finance.rules'] } },
  ] },
  { label: 'Budget', items: [
    { to: '/budget', label: 'Budget des services publics', icon: Landmark, check: { any: ['budget.read', 'budget.manage', 'budget.decide'] } },
  ] },
  { label: 'Administration', items: [
    { to: '/admin/comptes', label: 'Comptes', icon: ShieldCheck, check: { any: ['admin.users'] } },
    { to: '/admin/activite', label: 'Activité des comptes', icon: Activity, check: { any: ['admin.activity'] } },
    { to: '/admin/permissions', label: 'Matrice des permissions', icon: ListChecks, check: { any: ['admin.permissions'] } },
    { to: '/admin/gestion', label: 'Comptes de gestion', icon: KeySquare, check: { any: ['admin.permissions'] } },
    { to: '/admin/referentiels', label: 'Grades et services', icon: Network, check: { any: ['admin.settings'] } },
    { to: '/admin/import', label: 'Import de la sauvegarde', icon: Database, check: { any: ['admin.settings'] } },
    { to: '/admin/signatures', label: 'Signatures et cartes', icon: PenLine, check: { any: ['admin.settings'] } },
    { to: '/admin/galerie', label: 'Galerie d’images', icon: Images, check: { any: ['gallery.manage', 'admin.settings'] } },
    { to: '/admin/cartes', label: 'Cartes opérationnelles', icon: MapIcon, check: { any: ['admin.settings', 'crise.manage'] } },
    { to: '/admin/apercu', label: 'Voir le site en tant que…', icon: Eye, check: { any: ['admin.view_as'] } },
    { to: '/admin/notifications', label: 'Notifications Discord', icon: Bell, check: { any: ['discord.manage'] } },
    { to: '/admin/discord', label: 'File Discord', icon: Send, check: { any: ['discord.manage'] } },
    { to: '/admin/audit', label: 'Journal d’audit', icon: ScrollText, check: { any: ['audit.read'] } },
    { to: '/admin/sauvegarde', label: 'Sauvegarde et exports', icon: HardDriveDownload, check: { any: ['admin.backup'] } },
  ] },
];
