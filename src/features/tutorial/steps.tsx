import type { ReactNode } from 'react';
import {
  Banknote, Bell, Building2, CalendarClock, FileCheck2, FilePlus2, Gavel, GraduationCap, KeyRound, Landmark, Mail, Megaphone, PartyPopper, Search,
  ShieldCheck, UserCog, Users, Wallet,
} from 'lucide-react';
import { frDate } from '@shared/dates.ts';

export interface PeriodInfo { period: string; start: string; end: string; deadline: string; open: boolean }
export interface TourStep {
  title: string;
  body: ReactNode;
  icon?: ReactNode;
  chapter?: string;
  /** Page (et onglet) à afficher pendant l'étape. */
  route?: string;
  /** Valeur de l'attribut data-tour de l'élément à mettre en lumière. */
  target?: string;
  /** Élément de repli si la cible n'est pas affichée (bouton réservé, onglet masqué…). */
  fallback?: string;
}

/** « mardi 22 décembre à 23 h 59 » : la date limite est exclusive (minuit), on affiche la dernière minute utile. */
export function lastMinute(deadline: string): string {
  const d = new Date(new Date(deadline).getTime() - 60_000);
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).format(d);
  const hm = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(d).replace(':', ' h ');
  return `${day} à ${hm}`;
}

const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-ink">{children}</strong>;

/** Calendrier de la semaine à déclarer, avec les vraies dates quand elles sont connues. */
function Calendar({ info }: { info: PeriodInfo | null }) {
  if (!info) return <p className="text-muted">Les dates exactes de la semaine en cours s’affichent dans l’onglet « Imposition ».</p>;
  return (
    <div className="tour-cal grid grid-cols-3 gap-1.5 text-center text-xs">
      <div className="rounded-lg bg-surface-2 p-2"><p className="text-muted">Semaine</p><p className="font-semibold">n° {Number(info.period.split('-S')[1])}</p><p className="text-muted">du {frDate(info.start)} au {frDate(info.end)}</p></div>
      <div className="rounded-lg bg-primary-soft p-2"><p className="text-muted">Déclarable</p><p className="font-semibold">dès le lundi</p><p className="text-muted">qui suit la semaine</p></div>
      <div className={`rounded-lg p-2 ${info.open ? 'bg-warning/15' : 'bg-danger/15'}`}><p className="text-muted">Date limite</p><p className="font-semibold first-letter:uppercase">{lastMinute(info.deadline)}</p><p className="text-muted">{info.open ? 'à respecter' : 'dépassée'}</p></div>
    </div>
  );
}

export function companyTourSteps({ companyId, companyName, leader, info }: { companyId: string; companyName: string; leader: boolean; info: PeriodInfo | null }): TourStep[] {
  const page = (tab: string) => `/entreprise/${companyId}?onglet=${tab}`;
  const steps: TourStep[] = [
    { icon: <GraduationCap />, title: 'Bienvenue dans votre espace entreprise', body: <>
      <p>Ce tutoriel vous montre tout ce qu’il faut savoir pour gérer <B>{companyName}</B> sur le site : déclarer chaque semaine, respecter les dates, payer, gérer vos salariés et vos accès.</p>
      <p className="text-muted">Comptez 2 minutes. Utilisez « Suivant » ou les flèches du clavier ; vous pouvez le relancer à tout moment avec le bouton « Tutoriel ».</p></> },
    { chapter: 'Navigation', icon: <Building2 />, route: page('imposition'), target: 'nav-company', fallback: 'menu-button', title: 'Votre entreprise dans le menu', body: <>
      <p>Toutes vos entreprises apparaissent sous <B>Mes entreprises</B>. Un clic ouvre l’espace de l’entreprise, organisé en onglets.</p>
      <p className="text-muted">Sur téléphone, le menu s’ouvre avec le bouton ☰ en haut à gauche.</p></> },
    { chapter: 'Déclarer', icon: <Landmark />, route: page('imposition'), target: 'tab-imposition', title: 'Imposition : votre point de départ', body: <>
      <p>Cet onglet explique <B>comment votre entreprise est imposée</B> (barèmes de l’impôt et des cotisations), indique la <B>déclaration à déposer</B> et propose un <B>simulateur</B> pour estimer votre impôt avant de déclarer.</p></> },
    { chapter: 'Déclarer', icon: <CalendarClock />, route: page('declarations'), target: 'tab-declarations', title: 'Le calendrier des déclarations', body: <>
      <p>On déclare <B>chaque semaine</B>. Une semaine va du <B>lundi au dimanche</B> ; elle se déclare <B>à partir du lundi suivant</B>, jusqu’à la date limite.</p>
      <Calendar info={info} />
      <p>Passé la date limite, une <B>majoration de retard</B> s’applique automatiquement, puis viennent les relances et la mise en demeure.</p></> },
    { chapter: 'Déclarer', icon: <FilePlus2 />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', title: 'Déposer une déclaration', body: <>
      <p>Cliquez sur <B>Nouvelle déclaration</B> puis renseignez :</p>
      <ul className="list-disc space-y-0.5 pl-5">
        <li>la <B>semaine</B> déclarée ;</li>
        <li>le <B>chiffre d’affaires</B> de la semaine ;</li>
        <li>les <B>charges</B> (dépenses de l’entreprise) ;</li>
        <li>le <B>solde du compte</B> (facultatif) et vos justificatifs.</li>
      </ul>
      <p>Une erreur ? Ouvrez la déclaration et déposez une <B>rectificative</B> : l’ancienne version reste dans l’historique.</p></> },
    { chapter: 'Déclarer', icon: <Wallet />, route: page('finances'), target: 'tab-finances', title: 'Charges et compte', body: <>
      <p>Enregistrez ici vos <B>charges</B> au fil de la semaine, avec leurs justificatifs, et le <B>solde du compte</B> de l’entreprise.</p>
      <p>La carte « Comment l’impôt est calculé » montre ce qui est déduit avant imposition.</p></> },
    { chapter: 'Payer', icon: <Banknote />, route: page('bulletins'), target: 'tab-bulletins', title: 'Bulletins et paiements', body: <>
      <p>Une fois votre déclaration validée, la Préfecture émet un <B>avis d’imposition</B> (téléchargeable en PDF) avec le montant à payer.</p>
      <p>Il est à régler <B>au plus tard le dimanche à 23 h 59</B> de la semaine d’émission. Les paiements et leur reste dû s’affichent ici.</p></> },
    { chapter: 'Salariés', icon: <Users />, route: page('salaries'), target: 'add-employee', fallback: 'tab-salaries', title: 'Gérer vos salariés', body: <>
      <p><B>Ajouter un salarié</B> : nom, poste, salaire par semaine et date d’entrée.</p>
      <p>Quand quelqu’un part, cliquez sur <B>Sortie</B> (date et motif) : il passe dans « Anciens salariés » et l’historique est conservé. Les salaires comptent dans le calcul de vos cotisations, tenez la liste à jour.</p></> },
    { chapter: 'Salariés', icon: <UserCog />, route: page('dirigeants'), target: 'tab-dirigeants', title: 'Dirigeants', body: <>
      <p>L’historique des dirigeants de l’entreprise. Un changement de dirigeant se fait auprès de la Préfecture (par « Contacter la Préfecture »).</p></> },
  ];
  if (leader) steps.push(
    { chapter: 'Accès', icon: <KeyRound />, route: page('acces'), target: 'add-declarant', fallback: 'tab-acces', title: 'Donner un accès à un déclarant', body: <>
      <p>En tant que dirigeant, vous pouvez déléguer : <B>Ajouter un déclarant</B> avec son <B>nom</B> et son <B>identifiant Discord</B>, et si besoin une date de fin d’accès.</p>
      <p>Le déclarant se connecte au site avec Discord : l’entreprise apparaît alors dans son menu. Il peut <B>déclarer, saisir les charges et gérer les salariés</B>. Vous pouvez lui <B>retirer</B> l’accès à tout moment.</p></> },
  );
  else steps.push(
    { chapter: 'Accès', icon: <KeyRound />, title: 'Les accès à l’entreprise', body: <>
      <p>Seul le <B>dirigeant</B> peut ajouter ou retirer des <B>déclarants</B> (onglet « Accès et déclarants »). Un déclarant peut déclarer, saisir les charges et gérer les salariés.</p>
      <p>Besoin d’un accès en plus ? Demandez-le à votre dirigeant.</p></> },
  );
  steps.push(
    { chapter: 'Contrôle', icon: <Gavel />, route: page('sanctions'), target: 'tab-sanctions', title: 'Sanctions, litiges et contrôles', body: <>
      <p><B>Sanctions et litiges</B> : majorations et sanctions éventuelles, que vous pouvez <B>contester</B>.</p>
      <p><B>Contrôles</B> : les contrôles fiscaux ouverts sur l’entreprise et leurs conclusions.</p></> },
    { chapter: 'Le reste du site', icon: <FileCheck2 />, target: 'nav-/autorisations', fallback: 'menu-button', title: 'Licences et autorisations', body: <>
      <p>Demandez une <B>licence</B> ou une <B>autorisation</B> (débit de boissons, événement…), joignez vos pièces et suivez l’instruction en échangeant avec la Préfecture.</p></> },
    { chapter: 'Le reste du site', icon: <Mail />, target: 'nav-/contact', fallback: 'menu-button', title: 'Contacter la Préfecture', body: <>
      <p>Une question, un changement de dirigeant, une contestation ? Écrivez à la Préfecture ou <B>prenez rendez-vous</B>. Vous pouvez joindre des fichiers à vos messages.</p></> },
    { chapter: 'Le reste du site', icon: <Megaphone />, target: 'nav-/informations', fallback: 'menu-button', title: 'Informations', body: <>
      <p>Les annonces et communiqués de la Préfecture destinés aux entreprises.</p></> },
    { chapter: 'Le reste du site', icon: <Bell />, target: 'notifications', title: 'Notifications', body: <>
      <p>La cloche vous prévient : déclaration à déposer, avis émis, relance, réponse à un message… Le chiffre rouge indique les nouveautés.</p></> },
    { chapter: 'Le reste du site', icon: <Search />, target: 'search', title: 'Recherche', body: <>
      <p>Retrouvez rapidement une page ou une rubrique du site depuis la barre de recherche.</p></> },
    { icon: <PartyPopper />, target: 'tour-start', title: 'C’est tout bon !', body: <>
      <p>Vous savez l’essentiel. Retenez surtout : <B>une déclaration chaque semaine</B>, dès le lundi et avant la date limite, et <B>le paiement avant dimanche 23 h 59</B>.</p>
      <p className="flex items-center gap-1.5 text-muted"><ShieldCheck className="h-4 w-4" /> Ce bouton relance le tutoriel quand vous voulez.</p></> },
  );
  return steps;
}
