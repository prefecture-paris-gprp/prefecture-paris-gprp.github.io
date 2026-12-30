import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthProvider, RETURN_KEY, useAuth } from '@/auth/AuthProvider';
import { RequirePermission, RequireSession } from '@/auth/guards';
import { ToastProvider } from '@/components/ui/Toast';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { BlockedPage, ExtraRequestPage, PendingPage } from '@/pages/StatusPages';
import { ViewAsBanner, ViewAsPage } from '@/features/admin/ViewAsPage';
import { NotFoundPage } from '@/pages/ForbiddenPage';
import { SecurityAlertPage } from '@/features/security/SecurityAlertPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { NotificationPreferencesPage } from '@/features/notifications/NotificationPreferencesPage';
import { AccountsPage } from '@/features/admin/AccountsPage';
import { AccountDetailPage } from '@/features/admin/AccountDetailPage';
import { PermissionMatrixPage } from '@/features/admin/PermissionMatrixPage';
import { ReferentialsPage } from '@/features/admin/ReferentialsPage';
import { ImportBackupPage } from '@/features/admin/ImportBackupPage';
import { ActivityPage } from '@/features/admin/ActivityPage';
import { BudgetPage } from '@/features/budget/BudgetPage';
import { AccountPage } from '@/features/budget/AccountPage';
import { RequestPage } from '@/features/budget/RequestPage';
import { ManualPage as BudgetManualPage } from '@/features/budget/ManualPage';
import { CrisisPage } from '@/features/crise/CrisisPage';
import { DispositifPage } from '@/features/crise/DispositifPage';
import { FichePage } from '@/features/crise/FichePage';
import { ServiceCrisisList, ServiceCrisisPage } from '@/features/crise/ServiceCrisisPage';
import { CartesSettingsPage } from '@/features/crise/map/CartesSettingsPage';
import { AuditPage } from '@/features/admin/AuditPage';
import { DiscordOutboxPage } from '@/features/admin/DiscordOutboxPage';
import { NotificationSettingsPage } from '@/features/admin/NotificationSettingsPage';
import { CompaniesPage } from '@/features/companies/CompaniesPage';
import { AssociationsPage } from '@/features/associations/AssociationsPage';
import { AssociationPage } from '@/features/associations/AssociationPage';
import { CompanyPage } from '@/features/companies/CompanyPage';
import { ConvoyPage } from '@/features/convoy/ConvoyPage';
import { ConvoyAdminPage } from '@/features/convoy/ConvoyAdminPage';
import { DeclarationsPage } from '@/features/fiscal/DeclarationsPage';
import { DeclarationAlertsPage } from '@/features/fiscal/DeclarationAlerts';
import { DeclarationTrackingPage } from '@/features/fiscal/DeclarationTrackingPage';
import { RecoveryTrackingPage } from '@/features/fiscal/RecoveryTrackingPage';
import { GalleryPage } from '@/features/gallery/Gallery';
import { GalleryAdminPage } from '@/features/gallery/GalleryAdminPage';
import { TaxRulesEditorPage, TaxRulesPage } from '@/features/fiscal/TaxRulesPage';
import { AgentsPage } from '@/features/rh/AgentsPage';
import { AgentDetailPage } from '@/features/rh/AgentDetailPage';
import { MySpacePage } from '@/features/profile/MySpacePage';
import { ContractsPage } from '@/features/contracts/ContractsPage';
import { ContractDetailPage } from '@/features/contracts/ContractDetailPage';
import { ContractTemplatePage } from '@/features/contracts/ContractTemplatePage';
import { ContractFileTemplatesPage } from '@/features/contracts/ContractFileTemplatesPage';
import { PayrollPage } from '@/features/payroll/PayrollPage';
import { PayRulesPage } from '@/features/payroll/PayRulesPage';
import { MyPayslipsPage } from '@/features/payroll/MyPayslipsPage';
import { CalendarPage } from '@/features/calendar/CalendarPage';
import { AvailabilityPage } from '@/features/calendar/AvailabilityPage';
import { RegistryPage } from '@/features/security/RegistryPage';
import { WatchlistPage } from '@/features/security/WatchlistPage';
import { IncidentsPage } from '@/features/security/IncidentsPage';
import { PermisPage } from '@/features/permis/PermisPage';
import { SiteManagersPage } from '@/features/admin/SiteManagersPage';
import { PermisDepotPage } from '@/features/permis/PermisDepotPage';
import { SuspensionsPage } from '@/features/permis/SuspensionsPage';
import { RadiationsPage } from '@/features/radiations/RadiationsPage';
import { RadiationPage } from '@/features/radiations/RadiationPage';
import { PortableDevicesPage } from '@/features/portable/PortableDevicesPage';
import { VisitorPage } from '@/features/security/VisitorPage';
import { MessagingPage } from '@/features/messaging/MessagingPage';
import { DocumentsPage } from '@/features/documents/DocumentsPage';
import { GeneratorPage } from '@/features/generator/GeneratorPage';
import { OrgChartPage } from '@/features/org/OrgChartPage';
import { RulesPage } from '@/features/rules/RulesPage';
import { SignatureSettingsPage } from '@/features/signature/SignatureSettingsPage';
import { InfoDetailPage, InfoListPage } from '@/features/info/InfoPages';
import { GeneratedDocPage } from '@/features/generator/GeneratedDocPage';
import { AiDocPage } from '@/features/generator/AiDocPage';
import { DirectionPage } from '@/features/mgmt/DirectionPage';
import { TasksPage } from '@/features/mgmt/TasksPage';
import { CandidatureStandalone, RecruitmentPage } from '@/features/mgmt/RecruitmentPages';
import { EvaluationsPage, TrainingsPage } from '@/features/mgmt/HrDevPages';
import { LicencePage, LicencesPage } from '@/features/mgmt/LicencePages';
import { BackupPage, ControlsPage, RankingPage } from '@/features/mgmt/FinanceExtraPages';

import { CitizenLayout } from '@/features/citizen/CitizenLayout';
import { CitizenArretesPage, CitizenHome, CitizenInfoPage } from '@/features/citizen/CitizenPages';
import { CitizenAppointmentsPage } from '@/features/citizen/CitizenAppointments';
import { CitizenAdminPage } from '@/features/citizen/CitizenAdminPage';
import { CitizenInboxPage } from '@/features/citizen/CitizenInboxPage';
import { CitizenContactPage, ContactPage } from '@/features/contact/ContactPages';
import { ContactInboxPage } from '@/features/contact/ContactInboxPage';
import { CitizenDemarchesPage, DemarchesInboxPage } from '@/features/demarches/DemarchesPages';
import { CitizenIdentitiesPage } from '@/features/citizen/CitizenIdentitiesPage';
import { AssistancePage } from '@/features/assistance/AssistancePage';
import { ChatBubble } from '@/features/assistance/ChatBubble';
import { JeanBinocle } from '@/features/jean-binocle/JeanBinocle';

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
          <Route element={<RequirePermission check={{ any: ['portable.access', 'admin.users'] }} />}>
            <Route path="appareils-portables" element={<PortableDevicesPage />} />
          </Route>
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
