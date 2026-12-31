import { ErrorBoundary } from '@/components/ErrorBoundary';
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthProvider, RETURN_KEY, useAuth } from '@/auth/AuthProvider';
import { RequirePermission, RequireSession } from '@/auth/guards';
import { ToastProvider } from '@/components/ui/Toast';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { BlockedPage, ExtraRequestPage, PendingPage } from '@/pages/StatusPages';
import { ViewAsBanner } from '@/features/admin/ViewAsPage';
import { NotFoundPage } from '@/pages/ForbiddenPage';
import { ManualPage as BudgetManualPage } from '@/features/budget/ManualPage';

import { ChatBubble } from '@/features/assistance/ChatBubble';
import { JeanBinocle } from '@/features/jean-binocle/JeanBinocle';

const PortablePage = lazy(() => import('@/features/portable/PortableDevicesPage').then((m) => ({ default: m.PortablePage })));
const ViewAsPage = lazy(() => import('@/features/admin/ViewAsPage').then((m) => ({ default: m.ViewAsPage })));
const SecurityAlertPage = lazy(() => import('@/features/security/SecurityAlertPage').then((m) => ({ default: m.SecurityAlertPage })));
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const NotificationPreferencesPage = lazy(() => import('@/features/notifications/NotificationPreferencesPage').then((m) => ({ default: m.NotificationPreferencesPage })));
const AccountsPage = lazy(() => import('@/features/admin/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const AccountDetailPage = lazy(() => import('@/features/admin/AccountDetailPage').then((m) => ({ default: m.AccountDetailPage })));
const PermissionMatrixPage = lazy(() => import('@/features/admin/PermissionMatrixPage').then((m) => ({ default: m.PermissionMatrixPage })));
const ReferentialsPage = lazy(() => import('@/features/admin/ReferentialsPage').then((m) => ({ default: m.ReferentialsPage })));
const ImportBackupPage = lazy(() => import('@/features/admin/ImportBackupPage').then((m) => ({ default: m.ImportBackupPage })));
const ActivityPage = lazy(() => import('@/features/admin/ActivityPage').then((m) => ({ default: m.ActivityPage })));
const BudgetPage = lazy(() => import('@/features/budget/BudgetPage').then((m) => ({ default: m.BudgetPage })));
const AccountPage = lazy(() => import('@/features/budget/AccountPage').then((m) => ({ default: m.AccountPage })));
const RequestPage = lazy(() => import('@/features/budget/RequestPage').then((m) => ({ default: m.RequestPage })));
const CrisisPage = lazy(() => import('@/features/crise/CrisisPage').then((m) => ({ default: m.CrisisPage })));
const DispositifPage = lazy(() => import('@/features/crise/DispositifPage').then((m) => ({ default: m.DispositifPage })));
const FichePage = lazy(() => import('@/features/crise/FichePage').then((m) => ({ default: m.FichePage })));
const ServiceCrisisList = lazy(() => import('@/features/crise/ServiceCrisisPage').then((m) => ({ default: m.ServiceCrisisList })));
const ServiceCrisisPage = lazy(() => import('@/features/crise/ServiceCrisisPage').then((m) => ({ default: m.ServiceCrisisPage })));
const CartesSettingsPage = lazy(() => import('@/features/crise/map/CartesSettingsPage').then((m) => ({ default: m.CartesSettingsPage })));
const AuditPage = lazy(() => import('@/features/admin/AuditPage').then((m) => ({ default: m.AuditPage })));
const DiscordOutboxPage = lazy(() => import('@/features/admin/DiscordOutboxPage').then((m) => ({ default: m.DiscordOutboxPage })));
const NotificationSettingsPage = lazy(() => import('@/features/admin/NotificationSettingsPage').then((m) => ({ default: m.NotificationSettingsPage })));
const CompaniesPage = lazy(() => import('@/features/companies/CompaniesPage').then((m) => ({ default: m.CompaniesPage })));
const AssociationsPage = lazy(() => import('@/features/associations/AssociationsPage').then((m) => ({ default: m.AssociationsPage })));
const AssociationPage = lazy(() => import('@/features/associations/AssociationPage').then((m) => ({ default: m.AssociationPage })));
const CompanyPage = lazy(() => import('@/features/companies/CompanyPage').then((m) => ({ default: m.CompanyPage })));
const ConvoyPage = lazy(() => import('@/features/convoy/ConvoyPage').then((m) => ({ default: m.ConvoyPage })));
const ConvoyAdminPage = lazy(() => import('@/features/convoy/ConvoyAdminPage').then((m) => ({ default: m.ConvoyAdminPage })));
const DeclarationsPage = lazy(() => import('@/features/fiscal/DeclarationsPage').then((m) => ({ default: m.DeclarationsPage })));
const DeclarationAlertsPage = lazy(() => import('@/features/fiscal/DeclarationAlerts').then((m) => ({ default: m.DeclarationAlertsPage })));
const DeclarationTrackingPage = lazy(() => import('@/features/fiscal/DeclarationTrackingPage').then((m) => ({ default: m.DeclarationTrackingPage })));
const RecoveryTrackingPage = lazy(() => import('@/features/fiscal/RecoveryTrackingPage').then((m) => ({ default: m.RecoveryTrackingPage })));
const GalleryPage = lazy(() => import('@/features/gallery/Gallery').then((m) => ({ default: m.GalleryPage })));
const GalleryAdminPage = lazy(() => import('@/features/gallery/GalleryAdminPage').then((m) => ({ default: m.GalleryAdminPage })));
const TaxRulesEditorPage = lazy(() => import('@/features/fiscal/TaxRulesPage').then((m) => ({ default: m.TaxRulesEditorPage })));
const TaxRulesPage = lazy(() => import('@/features/fiscal/TaxRulesPage').then((m) => ({ default: m.TaxRulesPage })));
const AgentsPage = lazy(() => import('@/features/rh/AgentsPage').then((m) => ({ default: m.AgentsPage })));
const AgentDetailPage = lazy(() => import('@/features/rh/AgentDetailPage').then((m) => ({ default: m.AgentDetailPage })));
const MySpacePage = lazy(() => import('@/features/profile/MySpacePage').then((m) => ({ default: m.MySpacePage })));
const ContractsPage = lazy(() => import('@/features/contracts/ContractsPage').then((m) => ({ default: m.ContractsPage })));
const ContractDetailPage = lazy(() => import('@/features/contracts/ContractDetailPage').then((m) => ({ default: m.ContractDetailPage })));
const ContractTemplatePage = lazy(() => import('@/features/contracts/ContractTemplatePage').then((m) => ({ default: m.ContractTemplatePage })));
const ContractFileTemplatesPage = lazy(() => import('@/features/contracts/ContractFileTemplatesPage').then((m) => ({ default: m.ContractFileTemplatesPage })));
const PayrollPage = lazy(() => import('@/features/payroll/PayrollPage').then((m) => ({ default: m.PayrollPage })));
const PayRulesPage = lazy(() => import('@/features/payroll/PayRulesPage').then((m) => ({ default: m.PayRulesPage })));
const MyPayslipsPage = lazy(() => import('@/features/payroll/MyPayslipsPage').then((m) => ({ default: m.MyPayslipsPage })));
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const AvailabilityPage = lazy(() => import('@/features/calendar/AvailabilityPage').then((m) => ({ default: m.AvailabilityPage })));
const RegistryPage = lazy(() => import('@/features/security/RegistryPage').then((m) => ({ default: m.RegistryPage })));
const WatchlistPage = lazy(() => import('@/features/security/WatchlistPage').then((m) => ({ default: m.WatchlistPage })));
const IncidentsPage = lazy(() => import('@/features/security/IncidentsPage').then((m) => ({ default: m.IncidentsPage })));
const PermisPage = lazy(() => import('@/features/permis/PermisPage').then((m) => ({ default: m.PermisPage })));
const SiteManagersPage = lazy(() => import('@/features/admin/SiteManagersPage').then((m) => ({ default: m.SiteManagersPage })));
const PermisDepotPage = lazy(() => import('@/features/permis/PermisDepotPage').then((m) => ({ default: m.PermisDepotPage })));
const HistoriquePage = lazy(() => import('@/features/permis/HistoriquePage').then((m) => ({ default: m.HistoriquePage })));
const SuspensionsPage = lazy(() => import('@/features/permis/SuspensionsPage').then((m) => ({ default: m.SuspensionsPage })));
const RadiationsPage = lazy(() => import('@/features/radiations/RadiationsPage').then((m) => ({ default: m.RadiationsPage })));
const RadiationPage = lazy(() => import('@/features/radiations/RadiationPage').then((m) => ({ default: m.RadiationPage })));
const VisitorPage = lazy(() => import('@/features/security/VisitorPage').then((m) => ({ default: m.VisitorPage })));
const MessagingPage = lazy(() => import('@/features/messaging/MessagingPage').then((m) => ({ default: m.MessagingPage })));
const DocumentsPage = lazy(() => import('@/features/documents/DocumentsPage').then((m) => ({ default: m.DocumentsPage })));
const GeneratorPage = lazy(() => import('@/features/generator/GeneratorPage').then((m) => ({ default: m.GeneratorPage })));
const OrgChartPage = lazy(() => import('@/features/org/OrgChartPage').then((m) => ({ default: m.OrgChartPage })));
const RulesPage = lazy(() => import('@/features/rules/RulesPage').then((m) => ({ default: m.RulesPage })));
const SignatureSettingsPage = lazy(() => import('@/features/signature/SignatureSettingsPage').then((m) => ({ default: m.SignatureSettingsPage })));
const InfoDetailPage = lazy(() => import('@/features/info/InfoPages').then((m) => ({ default: m.InfoDetailPage })));
const InfoListPage = lazy(() => import('@/features/info/InfoPages').then((m) => ({ default: m.InfoListPage })));
const GeneratedDocPage = lazy(() => import('@/features/generator/GeneratedDocPage').then((m) => ({ default: m.GeneratedDocPage })));
const AiDocPage = lazy(() => import('@/features/generator/AiDocPage').then((m) => ({ default: m.AiDocPage })));
const DirectionPage = lazy(() => import('@/features/mgmt/DirectionPage').then((m) => ({ default: m.DirectionPage })));
const TasksPage = lazy(() => import('@/features/mgmt/TasksPage').then((m) => ({ default: m.TasksPage })));
const CandidatureStandalone = lazy(() => import('@/features/mgmt/RecruitmentPages').then((m) => ({ default: m.CandidatureStandalone })));
const RecruitmentPage = lazy(() => import('@/features/mgmt/RecruitmentPages').then((m) => ({ default: m.RecruitmentPage })));
const EvaluationsPage = lazy(() => import('@/features/mgmt/HrDevPages').then((m) => ({ default: m.EvaluationsPage })));
const TrainingsPage = lazy(() => import('@/features/mgmt/HrDevPages').then((m) => ({ default: m.TrainingsPage })));
const LicencePage = lazy(() => import('@/features/mgmt/LicencePages').then((m) => ({ default: m.LicencePage })));
const LicencesPage = lazy(() => import('@/features/mgmt/LicencePages').then((m) => ({ default: m.LicencesPage })));
const BackupPage = lazy(() => import('@/features/mgmt/FinanceExtraPages').then((m) => ({ default: m.BackupPage })));
const ControlsPage = lazy(() => import('@/features/mgmt/FinanceExtraPages').then((m) => ({ default: m.ControlsPage })));
const RankingPage = lazy(() => import('@/features/mgmt/FinanceExtraPages').then((m) => ({ default: m.RankingPage })));
const CitizenLayout = lazy(() => import('@/features/citizen/CitizenLayout').then((m) => ({ default: m.CitizenLayout })));
const CitizenArretesPage = lazy(() => import('@/features/citizen/CitizenPages').then((m) => ({ default: m.CitizenArretesPage })));
const CitizenHome = lazy(() => import('@/features/citizen/CitizenPages').then((m) => ({ default: m.CitizenHome })));
const CitizenInfoPage = lazy(() => import('@/features/citizen/CitizenPages').then((m) => ({ default: m.CitizenInfoPage })));
const CitizenAppointmentsPage = lazy(() => import('@/features/citizen/CitizenAppointments').then((m) => ({ default: m.CitizenAppointmentsPage })));
const CitizenAdminPage = lazy(() => import('@/features/citizen/CitizenAdminPage').then((m) => ({ default: m.CitizenAdminPage })));
const CitizenInboxPage = lazy(() => import('@/features/citizen/CitizenInboxPage').then((m) => ({ default: m.CitizenInboxPage })));
const CitizenContactPage = lazy(() => import('@/features/contact/ContactPages').then((m) => ({ default: m.CitizenContactPage })));
const ContactPage = lazy(() => import('@/features/contact/ContactPages').then((m) => ({ default: m.ContactPage })));
const ContactInboxPage = lazy(() => import('@/features/contact/ContactInboxPage').then((m) => ({ default: m.ContactInboxPage })));
const CitizenDemarchesPage = lazy(() => import('@/features/demarches/DemarchesPages').then((m) => ({ default: m.CitizenDemarchesPage })));
const DemarchesInboxPage = lazy(() => import('@/features/demarches/DemarchesPages').then((m) => ({ default: m.DemarchesInboxPage })));
const CitizenIdentitiesPage = lazy(() => import('@/features/citizen/CitizenIdentitiesPage').then((m) => ({ default: m.CitizenIdentitiesPage })));
const AssistancePage = lazy(() => import('@/features/assistance/AssistancePage').then((m) => ({ default: m.AssistancePage })));

/** Après le retour de Discord, rouvre la page demandée (ex. rendez-vous citoyen). */
function ReturnAfterLogin() {
  const { session } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!session) return;
    let to: string | null = null;
    try {
      const raw = localStorage.getItem(RETURN_KEY); localStorage.removeItem(RETURN_KEY);
      const v = raw ? JSON.parse(raw) as { to?: string; at?: number } : null;
      if (v?.to && typeof v.at === 'number' && Date.now() - v.at < 30 * 60_000) to = v.to;
    } catch { /* stockage indisponible */ }
    if (to && to.startsWith('/') && !to.startsWith('//')) navigate(to, { replace: true });
  }, [session, navigate]);
  return null;
}

export function AppRoutes() {
  return (
    <>
    <ReturnAfterLogin />
    <ViewAsBanner />
    <ChatBubble />
    <JeanBinocle />
    <Suspense fallback={<FullPageSpinner />}>
    <Routes>
      <Route path="/connexion" element={<LoginPage />} />
      {/* Espace citoyen : public, hors session (la prise de rendez-vous demande une connexion Discord, sans validation). */}
      <Route path="/citoyens" element={<CitizenLayout />}>
        <Route index element={<CitizenHome />} />
        <Route path="informations" element={<CitizenInfoPage />} />
        <Route path="informations/:id" element={<CitizenInfoPage />} />
        <Route path="arretes" element={<CitizenArretesPage />} />
        <Route path="arretes/:id" element={<CitizenArretesPage />} />
        <Route path="rendez-vous" element={<CitizenAppointmentsPage />} />
        <Route path="demarches" element={<CitizenDemarchesPage />} />
        <Route path="contact" element={<CitizenContactPage />} />
      </Route>
      <Route path="/en-attente" element={<PendingPage />} />
      <Route path="/acces-bloque" element={<BlockedPage />} />
      <Route path="/candidature" element={<CandidatureStandalone />} />
      <Route element={<RequireSession />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="galerie" element={<GalleryPage />} />
          <Route path="notifications/reglages" element={<NotificationPreferencesPage />} />
          {/* Espace entreprise : dirigeant (même en attente côté Préfecture) ou agent habilité ; la RLS tranche. */}
          <Route path="entreprise/:id" element={<CompanyPage />} />
          {/* Espace association : bureau (même en attente) ou Préfecture ; la RLS tranche. */}
          <Route path="association/:id" element={<AssociationPage />} />
          <Route path="convoyage/:id" element={<ConvoyPage />} />
          {/* Informations : Préfecture et entreprises ; la RLS choisit ce que chacun voit. */}
          <Route path="informations" element={<InfoListPage />} />
          <Route path="informations/:id" element={<InfoDetailPage />} />
          {/* Espace d'un service public (membre) ou des finances ; la RLS tranche. */}
          <Route path="budget/compte/:id" element={<AccountPage />} />
          <Route path="budget/demande/:id" element={<RequestPage />} />
          <Route path="budget/manuel" element={<BudgetManualPage />} />
          <Route path="crise/fiche/:account" element={<FichePage />} />
          <Route path="crise/service/:account" element={<ServiceCrisisList />} />
          <Route path="crise/:id/service/:account" element={<ServiceCrisisPage />} />
          <Route element={<RequirePermission check={{ any: ['crise.read', 'crise.manage'] }} />}>
            <Route path="crise" element={<CrisisPage />} />
            <Route path="crise/:id" element={<DispositifPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['chat.conseiller', 'chat.admin', 'admin.settings'] }} />}>
            <Route path="assistance" element={<AssistancePage />} />
          </Route>
          <Route path="permis/depot" element={<PermisDepotPage />} />
          <Route path="permis/suspensions" element={<SuspensionsPage />} />
          <Route path="permis/historique" element={<HistoriquePage />} />
          <Route path="demande-acces" element={<ExtraRequestPage />} />
          <Route path="radiations" element={<RadiationsPage />} />
          <Route path="radiations/:id" element={<RadiationPage />} />
          <Route path="autorisations" element={<LicencesPage />} />
          <Route path="autorisations/:id" element={<LicencePage />} />
          <Route path="classement" element={<RankingPage />} />
          {/* Mon espace : tout compte connecté non bloqué (photo de profil comprise). */}
          <Route path="mon-espace" element={<MySpacePage />} />
          <Route path="ma-fiche" element={<Navigate to="/mon-espace" replace />} />
          <Route element={<RequirePermission />}>
            <Route path="mes-contrats" element={<ContractsPage mine />} />
            <Route path="mes-contrats/:id" element={<ContractDetailPage mine />} />
            <Route path="mes-bulletins" element={<MyPayslipsPage />} />
            <Route path="disponibilites" element={<AvailabilityPage />} />
            <Route path="messagerie" element={<MessagingPage />} />
            <Route path="messagerie/:id" element={<MessagingPage />} />
            <Route path="organigramme" element={<OrgChartPage />} />
            <Route path="reglement" element={<RulesPage />} />
            <Route path="taches" element={<TasksPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['documents.read', 'documents.write'] }} />}>
            <Route path="documents" element={<DocumentsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['docgen.use', 'docgen.manage'] }} />}>
            <Route path="generateur" element={<GeneratorPage />} />
            <Route path="generateur/document/:id" element={<GeneratedDocPage />} />
            <Route path="generateur/ia/:id" element={<AiDocPage />} />
          </Route>
          {/* Calendrier : vue complète avec calendar.read/write ; sinon la base ne renvoie que les rendez-vous de l'agent. */}
          <Route element={<RequirePermission />}>
            <Route path="calendrier" element={<CalendarPage />} />
          </Route>
          <Route path="securite/alerte" element={<SecurityAlertPage />} />
          <Route element={<RequirePermission check={{ any: ['security.visitors'] }} />}>
            <Route path="securite/registre" element={<RegistryPage />} />
            <Route path="securite/attendus" element={<RegistryPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['security.visitors', 'security.watchlist'] }} />}>
            <Route path="securite/visiteurs/:id" element={<VisitorPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['security.watchlist', 'security.watchlist_write'] }} />}>
            <Route path="securite/signalements" element={<WatchlistPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['security.visitors', 'security.items'] }} />}>
            <Route path="securite/incidents" element={<IncidentsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['permis.read', 'permis.write', 'permis.decide'] }} />}>
            <Route path="permis" element={<PermisPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['paie.hours', 'paie.read', 'paie.validate', 'paie.pay'] }} />}>
            <Route path="paie" element={<PayrollPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['paie.rules', 'paie.read'] }} />}>
            <Route path="paie/regles" element={<PayRulesPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.read', 'rh.contracts', 'rh.countersign'] }} />}>
            <Route path="rh/contrats" element={<ContractsPage />} />
            <Route path="rh/contrats/:id" element={<ContractDetailPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.contracts'] }} />}>
            <Route path="rh/modele-contrat" element={<ContractTemplatePage />} />
            <Route path="rh/modeles-fichiers" element={<ContractFileTemplatesPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.read'] }} />}>
            <Route path="rh/agents" element={<AgentsPage />} />
            <Route path="rh/agents/:id" element={<AgentDetailPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.read', 'companies.manage'] }} />}>
            <Route path="entreprises" element={<CompaniesPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.read', 'finance.declarations'] }} />}>
            <Route path="fiscalite/declarations" element={<DeclarationsPage />} />
            <Route path="fiscalite/declarations/:id" element={<DeclarationsPage />} />
            <Route path="fiscalite/suivi" element={<DeclarationTrackingPage />} />
            <Route path="fiscalite/relances" element={<RecoveryTrackingPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.read', 'finance.declarations', 'finance.rules'] }} />}>
            <Route path="fiscalite/alertes" element={<DeclarationAlertsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.read', 'finance.rules'] }} />}>
            <Route path="fiscalite/regles" element={<TaxRulesPage />} />
          </Route>
          <Route element={<RequirePermission check={{ all: ['finance.rules'] }} />}>
            <Route path="fiscalite/regles/modifier" element={<TaxRulesEditorPage />} />
          </Route>
          <Route path="appareils-portables" element={<Navigate to="/version-portable" replace />} />
          <Route path="version-portable" element={<PortablePage />} />
          <Route element={<RequirePermission check={{ any: ['admin.users'] }} />}>
            <Route path="admin/comptes" element={<AccountsPage />} />
            <Route path="admin/comptes/:id" element={<AccountDetailPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['admin.permissions'] }} />}>
            <Route path="admin/permissions" element={<PermissionMatrixPage />} />
            <Route path="admin/gestion" element={<SiteManagersPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['admin.settings'] }} />}>
            <Route path="admin/referentiels" element={<ReferentialsPage />} />
            <Route path="admin/import" element={<ImportBackupPage />} />
            <Route path="admin/signatures" element={<SignatureSettingsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['crise.manage', 'admin.settings'] }} />}>
            <Route path="admin/cartes" element={<CartesSettingsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['associations.manage'] }} />}>
            <Route path="associations" element={<AssociationsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['contact.manage'] }} />}>
            <Route path="contacts" element={<ContactInboxPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['contact.manage', 'associations.manage'] }} />}>
            <Route path="demarches" element={<DemarchesInboxPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['citizens.requests', 'calendar.read', 'calendar.write'] }} />}>
            <Route path="rendez-vous-citoyens" element={<CitizenInboxPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['admin.view_as'] }} />}>
            <Route path="admin/apercu" element={<ViewAsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['budget.read', 'budget.manage', 'budget.decide'] }} />}>
            <Route path="budget" element={<BudgetPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['discord.manage'] }} />}>
            <Route path="admin/discord" element={<DiscordOutboxPage />} />
            <Route path="admin/notifications" element={<NotificationSettingsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['gallery.manage', 'admin.settings'] }} />}>
            <Route path="admin/galerie" element={<GalleryAdminPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['audit.read'] }} />}>
            <Route path="admin/audit" element={<AuditPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['direction.read'] }} />}>
            <Route path="direction" element={<DirectionPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.recruit'] }} />}>
            <Route path="recrutement" element={<RecruitmentPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.trainings'] }} />}>
            <Route path="rh/formations" element={<TrainingsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['rh.evaluations'] }} />}>
            <Route path="rh/entretiens" element={<EvaluationsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['convoy.manage', 'finance.read'] }} />}>
            <Route path="fiscalite/convoyage" element={<ConvoyAdminPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.controls'] }} />}>
            <Route path="fiscalite/controles" element={<ControlsPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['admin.backup'] }} />}>
            <Route path="admin/sauvegarde" element={<BackupPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['citizens.publish'] }} />}>
            <Route path="espace-citoyen" element={<CitizenAdminPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['citizens.identities'] }} />}>
            <Route path="identites-citoyens" element={<CitizenIdentitiesPage />} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['admin.activity'] }} />}>
            <Route path="admin/activite" element={<ActivityPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
    </Suspense>
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary>
    <BrowserRouter basename={import.meta.env.BASE_URL} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
