import {
  AlarmClock, Banknote, Bell, BookOpenCheck, Building2, Calculator, CalendarClock, CircleSlash, ClipboardCheck, FileCheck2, FilePen, FilePlus2, FileSearch, Gavel,
  GraduationCap, HandCoins, KeyRound, Landmark, LayoutDashboard, ListChecks, Mail, Megaphone, MoonStar, PartyPopper, Percent, Receipt, Scale, Search, Sparkles,
  Layers, Truck, UserCog, UserMinus, UserPlus, UserRound, Users, Wallet,
} from 'lucide-react';
import { formatEuro } from '@/lib/format';
import { describeAutre } from '@/features/fiscal/rules';
import { B, Bareme, Calendar, Flow, FormDemo, LiveExample, Muted, ProfitBars, RulesFacts, Stagger, Timeline, lastMinute } from './widgets';
import type { TourData, TourStep } from './types';

export type { TourStep } from './types';
export { lastMinute } from './widgets';

const C = {
  start: 'Bienvenue',
  find: 'Se repérer',
  tax: 'Comprendre l’impôt',
  declare: 'Déclarer chaque semaine',
  late: 'Retards et relances',
  books: 'Charges et compte',
  pay: 'Payer',
  staff: 'Salariés',
  access: 'Dirigeants et accès',
  control: 'Contrôles et sanctions',
  site: 'Démarches et contact',
  end: 'Récapitulatif',
} as const;

/** Sommaire : un bouton par chapitre. */
function Summary({ chapters, goTo }: { chapters: { name: string; index: number; count: number }[]; goTo: (i: number) => void }) {
  return (
    <Stagger className="grid gap-1.5 sm:grid-cols-2">
      {chapters.filter((c) => c.name !== C.start).map((c, i) => (
        <button key={c.name} type="button" onClick={() => goTo(c.index)}
          className="group flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-left text-sm hover:border-primary hover:bg-primary-soft">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-muted group-hover:bg-primary group-hover:text-white">{i + 1}</span>
          <span className="min-w-0 flex-1 leading-tight">{c.name}<span className="block text-[11px] text-muted">{c.count} étape{c.count > 1 ? 's' : ''}</span></span>
        </button>))}
    </Stagger>
  );
}

export function companyTourSteps({ companyId, companyName, leader, info, overview }: TourData): TourStep[] {
  const page = (tab: string) => `/entreprise/${companyId}?onglet=${tab}`;
  const rules = overview?.rules ?? null;
  const maj = rules ? `${rules.majoration} %` : 'un pourcentage fixé par les règles fiscales';
  const deadline = info ? lastMinute(info.deadline) : null;
  const cotIndividuel = (rules?.baremeCotBase ?? 'individuel') !== 'masse';
  const autres = rules?.autresImpots ?? [];

  const steps: TourStep[] = [
    // ── Bienvenue ────────────────────────────────────────────────────────────
    { chapter: C.start, icon: <GraduationCap />, title: 'Bienvenue dans votre espace entreprise', body: <>
      <p>Ce tutoriel complet vous apprend à gérer <B>{companyName}</B> sur le site : comprendre votre impôt, <B>déclarer chaque semaine</B>, respecter les dates, payer, gérer vos salariés et vos accès, et faire vos démarches.</p>
      <Stagger className="grid grid-cols-3 gap-1.5 text-center text-xs">
        <div className="rounded-lg bg-surface-2 p-2"><p className="text-lg font-bold">11</p><p className="text-muted">chapitres</p></div>
        <div className="rounded-lg bg-surface-2 p-2"><p className="text-lg font-bold">~8</p><p className="text-muted">minutes</p></div>
        <div className="rounded-lg bg-surface-2 p-2"><p className="text-lg font-bold">0</p><p className="text-muted">risque : rien n’est enregistré</p></div>
      </Stagger>
      <Muted>Avancez avec « Suivant » ou les flèches du clavier. Le bouton « Sommaire » en haut de la bulle permet de sauter à un chapitre.</Muted></> },
    { chapter: C.start, wide: true, icon: <ListChecks />, title: 'Sommaire', body: ({ chapters, goTo }) => <>
      <p>Suivez tout le parcours avec « Suivant », ou choisissez directement un chapitre :</p>
      <Summary chapters={chapters} goTo={goTo} /></> },

    // ── Se repérer ───────────────────────────────────────────────────────────
    { chapter: C.find, icon: <LayoutDashboard />, route: '/', target: 'dash-companies', title: 'Le tableau de bord', body: <>
      <p>À chaque connexion, le tableau de bord résume vos entreprises : <B>la semaine à déclarer</B>, son <B>échéance</B> et ce qui reste à faire.</p>
      <p>C’est le premier endroit à regarder chaque lundi.</p></> },
    { chapter: C.find, icon: <Building2 />, route: page('synthese'), target: 'nav-company', fallback: 'menu-button', title: 'Votre entreprise dans le menu', body: <>
      <p>Toutes vos entreprises apparaissent sous <B>Mes entreprises</B>. Un clic ouvre l’espace de l’entreprise, organisé en <B>onglets</B>.</p>
      <Muted>Sur téléphone, le menu s’ouvre avec le bouton ☰ en haut à gauche.</Muted></> },
    { chapter: C.find, icon: <Wallet />, route: page('synthese'), target: 'due', fallback: 'tab-synthese', title: 'La synthèse', body: <>
      <p>L’onglet <B>Synthèse</B> donne l’essentiel d’un coup d’œil : le <B>dirigeant actuel</B>, le <B>montant restant dû</B> (impôts et pénalités non réglés), l’<B>effectif</B> et les <B>sanctions en cours</B>.</p>
      {overview && <p>Aujourd’hui, il reste <B>{formatEuro(overview.amountDue)}</B> à payer pour {companyName}.</p>}</> },
    { chapter: C.find, icon: <UserRound />, target: 'profile', title: 'Votre profil', body: <>
      <p>Votre nom RP et votre espace. Le menu donne accès aux <B>réglages des notifications</B> (dont les notifications sur téléphone) et à la <B>déconnexion</B>.</p></> },
    { chapter: C.find, icon: <MoonStar />, target: 'theme', title: 'Thème clair ou sombre', body: <p>Basculez entre le thème clair et le thème sombre, selon votre confort.</p> },

    // ── Comprendre l'impôt ───────────────────────────────────────────────────
    { chapter: C.tax, icon: <Landmark />, route: page('imposition'), target: 'tab-imposition', title: 'L’onglet Imposition', body: <>
      <p>Il regroupe tout ce qui concerne votre fiscalité : la <B>déclaration à déposer</B>, le <B>montant restant dû</B>, vos <B>salariés actifs</B> et votre <B>masse salariale</B>, les <B>barèmes</B> et un <B>simulateur</B>.</p></> },
    { chapter: C.tax, icon: <Scale />, route: page('imposition'), target: 'how-taxed', fallback: 'tab-imposition', title: 'Ce qui est imposé : le bénéfice', body: <>
      <p>Ce n’est <B>pas le chiffre d’affaires</B> qui est imposé, mais le <B>bénéfice net</B> :</p>
      <ProfitBars ca={60000} charges={15000} salaires={12000} />
      <p>Si le résultat est négatif (déficit), il n’y a <B>pas d’impôt sur le bénéfice</B> cette semaine-là.</p></> },
    { chapter: C.tax, icon: <Percent />, route: page('imposition'), target: 'how-taxed', fallback: 'tab-imposition', title: 'Le barème de l’impôt', body: <>
      <p>L’impôt est <B>progressif, par tranches</B> : chaque taux ne s’applique qu’à la part du bénéfice comprise dans sa tranche.</p>
      {rules ? <Bareme rows={rules.baremeIS} /> : <Muted>Le barème en vigueur est affiché dans l’onglet Imposition.</Muted>}
      {rules && <Muted>Barème en vigueur : version {rules.version}. Il peut évoluer ; l’onglet Imposition affiche toujours le barème à jour.</Muted>}</> },
    { chapter: C.tax, icon: <Users />, route: page('imposition'), target: 'how-taxed', fallback: 'tab-imposition', title: 'Les cotisations sur les salaires', body: <>
      <p>En plus de l’impôt, des <B>cotisations</B> sont dues sur les salaires, {cotIndividuel ? <>calculées <B>salarié par salarié</B> (sur le salaire de chacun)</> : <>calculées sur la <B>masse salariale</B> totale</>} :</p>
      {rules ? <Bareme rows={rules.baremeCot} unit="salaire" /> : null}
      <Muted>Les salaires réduisent votre bénéfice imposable, mais génèrent des cotisations : déclarez-les exactement.</Muted></> },
    ...(autres.length > 0 ? [{ chapter: C.tax, icon: <Layers />, route: page('imposition'), target: 'other-taxes', fallback: 'how-taxed', title: 'Les autres impôts et taxes', body: <>
      <p>La Préfecture applique aussi {autres.length > 1 ? <><B>{autres.length} autres taxes</B></> : <>une <B>autre taxe</B></>}, calculée{autres.length > 1 ? 's' : ''} automatiquement à chaque déclaration :</p>
      <Stagger className="space-y-1.5">{autres.map((a) => (
        <div key={a.id} className="rounded-lg bg-surface-2 p-2"><p className="font-semibold">{a.nom}</p><p className="text-xs text-muted">{describeAutre(a)}</p></div>))}
      </Stagger>
      <Muted>Elles apparaissent dans le détail du calcul et sur l’avis d’imposition. La majoration de retard s’y applique aussi.</Muted></> } satisfies TourStep] : []),
    { chapter: C.tax, icon: <Sparkles />, route: page('imposition'), target: 'tab-imposition', title: 'L’exonération de démarrage', body: <>
      <p>Une entreprise qui démarre peut bénéficier d’une <B>exonération</B> sur ses premières semaines : une réduction en pourcentage de l’impôt et des cotisations, parfois <B>dégressive</B> (elle diminue chaque semaine).</p>
      {overview?.exemption
        ? <p className="rounded-lg bg-success/10 p-2">{companyName} est exonérée : <B>semaine {overview.exemption.rang} sur {overview.exemption.sur}</B>, −{overview.exemption.exoIS} % d’impôt et −{overview.exemption.exoCot} % de cotisations.</p>
        : <Muted>Quand elle s’applique, elle s’affiche en haut de l’onglet Imposition et dans le détail de chaque déclaration.</Muted>}</> },
    { chapter: C.tax, icon: <Calculator />, route: page('imposition'), target: 'simulator', fallback: 'tab-imposition', title: 'Le simulateur', body: <>
      <p>Avant de déclarer, tapez un <B>chiffre d’affaires</B> et des <B>charges</B> : le simulateur reprend vos salaires habituels et affiche l’impôt exact, tranche par tranche.</p>
      <p><B>Rien n’est enregistré</B> : servez-vous-en autant que vous voulez.</p></> },

    // ── Déclarer chaque semaine ─────────────────────────────────────────────
    { chapter: C.declare, icon: <CalendarClock />, route: page('declarations'), target: 'tab-declarations', title: 'Le cycle d’une semaine', body: <>
      <Timeline items={[
        { t: 'Du lundi au dimanche', d: 'Votre entreprise travaille : notez ventes, charges et salaires.' },
        { t: 'À partir du lundi suivant', d: 'La semaine devient déclarable.' },
        { t: deadline ? `Avant ${deadline}` : 'Avant la date limite', d: 'Vous déposez la déclaration.' },
        { t: 'Validation par les Finances publiques', d: 'Un avis d’imposition est émis.' },
        { t: 'Avant le dimanche 23 h 59', d: 'Vous réglez l’avis de la semaine d’émission.' },
      ]} /></> },
    { chapter: C.declare, icon: <AlarmClock />, route: page('declarations'), target: 'tab-declarations', title: 'La semaine à déclarer maintenant', body: <>
      <Calendar info={info} />
      <RulesFacts rules={rules} />
      <Muted>Une seule déclaration par semaine. Tant que la semaine en cours n’est pas terminée, le bouton reste bloqué jusqu’au lundi.</Muted></> },
    { chapter: C.declare, icon: <FilePlus2 />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', title: 'Ouvrir une déclaration', body: <>
      <p>Cliquez sur <B>Nouvelle déclaration</B>. La semaine à déclarer est proposée automatiquement.</p></> },
    { chapter: C.declare, icon: <FilePen />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', wide: true, title: 'Le formulaire, champ par champ', body: <>
      <FormDemo />
      <Muted>Montants en euros, nombres entiers. Le chiffre d’affaires peut être négatif en cas de perte.</Muted></> },
    { chapter: C.declare, icon: <Users />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', title: 'Les salariés dans la déclaration', body: <>
      <p>La liste des salariés est <B>pré-remplie</B> avec vos salariés actifs et leur salaire habituel (onglet Salariés).</p>
      <p>Corrigez le salaire réellement versé cette semaine, ajoutez une ligne pour un salarié payé ponctuellement, ou retirez-en un qui n’a pas travaillé.</p></> },
    { chapter: C.declare, icon: <Receipt />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', title: 'Charges et justificatifs', body: <>
      <p>Les <B>charges</B> sont les dépenses de l’entreprise (achats, location, véhicules…). Le formulaire reprend le total des charges saisies dans « Charges et compte ».</p>
      <p>Joignez vos <B>justificatifs</B> (PDF ou image, 10 Mo, 10 fichiers maximum). Selon les règles en vigueur :</p>
      <ul className="list-disc space-y-0.5 pl-5">
        <li>au-delà d’un <B>plafond</B> en % du chiffre d’affaires, les charges sans justificatif ne sont pas déduites ;</li>
        <li>au-delà d’un <B>seuil</B>, une déclaration sans justificatif est signalée aux Finances publiques.</li>
      </ul>
      <Muted>Le formulaire vous prévient dès qu’un de ces cas se présente.</Muted></> },
    { chapter: C.declare, icon: <CircleSlash />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', title: 'Une semaine sans activité', body: <>
      <p>Pas d’activité cette semaine ? Cochez <B>« Aucune activité sur la période »</B> : la déclaration est déposée à zéro.</p>
      <p>Il faut <B>quand même déclarer</B> : une semaine non déclarée part en retard.</p></> },
    { chapter: C.declare, icon: <Calculator />, route: page('declarations'), target: 'declare-button', fallback: 'tab-declarations', wide: true, title: 'Exemple chiffré', body: <>
      <p>Avant d’envoyer, le formulaire affiche le <B>détail du calcul</B>. Exemple avec les règles en vigueur : 60 000 € de CA, 15 000 € de charges, deux salariés à 6 000 € :</p>
      <LiveExample companyId={companyId} period={info?.period ?? overview?.period ?? null} />
      <Muted>Calcul fait par le serveur, exactement comme pour une vraie déclaration. Rien n’est enregistré.</Muted></> },
    { chapter: C.declare, icon: <ClipboardCheck />, route: page('declarations'), target: 'tab-declarations', title: 'Après le dépôt', body: <>
      <p>Chaque déclaration a une <B>référence</B> et un <B>statut</B> :</p>
      <Flow steps={[{ l: 'Déposée', tone: 'info' }, { l: 'Validée', tone: 'success' }]} />
      <Flow steps={[{ l: 'Déposée', tone: 'info' }, { l: 'Rejetée', tone: 'danger' }]} />
      <p>Une déclaration <B>validée</B> donne lieu à un avis d’imposition. Une déclaration <B>rejetée</B> doit être déposée à nouveau, corrigée.</p></> },
    { chapter: C.declare, icon: <FileSearch />, route: page('declarations'), target: 'tab-declarations', title: 'Corriger : la rectificative', body: <>
      <p>Une erreur ? Cliquez sur la déclaration puis <B>Déposer une rectificative</B>. La nouvelle version remplace l’ancienne :</p>
      <Flow steps={[{ l: 'v1 Remplacée', tone: 'neutral' }, { l: 'v2 Déposée', tone: 'info' }]} />
      <Muted>L’historique reste visible : l’ancienne version et son avis passent en « Remplacé ».</Muted></> },

    // ── Retards et relances ─────────────────────────────────────────────────
    { chapter: C.late, icon: <AlarmClock />, route: page('declarations'), target: 'tab-declarations', title: 'En cas de retard', body: <>
      <p>Une déclaration déposée après la date limite est marquée <B>Retard</B> et majorée automatiquement de <B>{maj}</B>.</p>
      <Flow steps={[{ l: 'Rappel avant l’échéance', tone: 'info' }, { l: 'Retard + majoration', tone: 'warning' }, { l: 'Relance', tone: 'warning' }, { l: 'Mise en demeure', tone: 'danger' }]} />
      <p>Sans réponse, la Préfecture peut aller jusqu’à une <B>taxation d’office</B> et des <B>sanctions</B>. Vous êtes prévenu à chaque étape par notification.</p></> },
    { chapter: C.late, icon: <Mail />, target: 'nav-/contact', fallback: 'menu-button', title: 'Un empêchement ?', body: <>
      <p>Vous savez que vous ne pourrez pas déclarer à temps, ou votre entreprise est fermée une semaine ? <B>Prévenez la Préfecture avant l’échéance</B> par « Contacter la Préfecture ».</p>
      <p>Les Finances publiques peuvent <B>dispenser une semaine</B> : elle apparaît alors comme « dispensée » et n’est pas à déclarer.</p></> },

    // ── Charges et compte ───────────────────────────────────────────────────
    { chapter: C.books, icon: <Receipt />, route: page('finances'), target: 'add-charge', fallback: 'tab-finances', title: 'Saisir vos charges au fil de l’eau', body: <>
      <p><B>Ajouter une charge</B> : date, catégorie, libellé et montant. Chaque charge est horodatée et rattachée à sa semaine.</p>
      <p>Au moment de déclarer, le total de la semaine est repris automatiquement. Une charge saisie par erreur s’<B>annule</B> avec un motif (elle reste visible, barrée).</p></> },
    { chapter: C.books, icon: <Landmark />, route: page('finances'), target: 'balance', fallback: 'tab-finances', title: 'Le solde du compte', body: <>
      <p>Indiquez le <B>solde du compte</B> de l’entreprise (négatif en cas de découvert). Il est <B>informatif</B> : il n’entre pas dans le calcul de l’impôt, mais aide les Finances publiques à suivre votre situation.</p></> },

    // ── Payer ───────────────────────────────────────────────────────────────
    { chapter: C.pay, icon: <Banknote />, route: page('bulletins'), target: 'tab-bulletins', title: 'L’avis d’imposition', body: <>
      <p>Pour chaque déclaration validée, un <B>avis</B> est émis avec sa référence, son montant et son <B>échéance</B>. Il se télécharge en <B>PDF</B>.</p>
      <Flow steps={[{ l: 'À payer', tone: 'warning' }, { l: 'Payé', tone: 'success' }]} />
      <p>Échéance : <B>dimanche 23 h 59</B> de la semaine où l’avis est émis.</p></> },
    { chapter: C.pay, icon: <HandCoins />, route: page('bulletins'), target: 'tab-bulletins', title: 'Comment payer', body: <>
      <p>Réglez le montant auprès des <B>Finances publiques</B> en jeu. L’agent enregistre le paiement : l’avis passe en <B>Payé</B> et le montant restant dû diminue.</p>
      <p>Un avis impayé à l’échéance entraîne une <B>pénalité</B>, des relances puis des sanctions.</p></> },
    { chapter: C.pay, icon: <Truck />, route: page('bulletins'), target: 'tab-collecte', fallback: 'tab-bulletins', title: 'La collecte de fonds', body: <>
      <p>Pour certains montants, la Préfecture envoie un <B>convoyeur de fonds</B> récupérer le paiement. L’onglet <B>Collecte de fonds</B> apparaît alors.</p>
      <p>Indiquez-y vos <B>disponibilités</B> : le convoyeur fixe l’heure de son passage dans l’un de vos créneaux, au lieu indiqué.</p></> },

    // ── Salariés ────────────────────────────────────────────────────────────
    { chapter: C.staff, icon: <UserPlus />, route: page('salaries'), target: 'add-employee', fallback: 'tab-salaries', title: 'Embaucher : ajouter un salarié', body: <>
      <p><B>Ajouter un salarié</B> : nom RP, poste, <B>salaire par semaine</B> et date d’entrée.</p>
      <p>Ces salaires pré-remplissent vos déclarations et servent au simulateur.</p></> },
    { chapter: C.staff, icon: <UserMinus />, route: page('salaries'), target: 'tab-salaries', title: 'Modifier, ou enregistrer un départ', body: <>
      <p><B>Modifier</B> : changement de poste ou de salaire.</p>
      <p><B>Sortie</B> : date et motif du départ. Le salarié passe dans « Anciens salariés » ; son historique est conservé.</p>
      <Muted>Tenez la liste à jour : un salarié parti qui reste actif fausse vos déclarations pré-remplies.</Muted></> },

    // ── Dirigeants et accès ─────────────────────────────────────────────────
    { chapter: C.access, icon: <UserCog />, route: page('dirigeants'), target: 'tab-dirigeants', title: 'Les dirigeants', body: <>
      <p>L’historique des dirigeants de l’entreprise, avec leurs dates. Le dirigeant actuel a tous les droits sur l’espace entreprise.</p>
      <p>Un <B>changement de dirigeant</B> (vente, départ) se demande à la Préfecture.</p></> },
  ];

  if (leader) steps.push(
    { chapter: C.access, icon: <KeyRound />, route: page('acces'), target: 'add-declarant', fallback: 'tab-acces', title: 'Déléguer à un déclarant', body: <>
      <p><B>Ajouter un déclarant</B> : son <B>nom</B>, son <B>identifiant Discord</B> et, si besoin, une <B>date de fin</B> d’accès.</p>
      <Timeline items={[
        { t: 'Vous l’ajoutez', d: 'Nom + identifiant Discord.' },
        { t: 'Il se connecte avec Discord', d: 'L’entreprise apparaît dans son menu.' },
        { t: 'Il travaille pour vous', d: 'Déclarations, charges et salariés.' },
      ]} />
      <p>Vous pouvez lui <B>retirer</B> l’accès à tout moment ; l’accès expire seul à la date de fin.</p></> },
    { chapter: C.access, icon: <BookOpenCheck />, route: page('acces'), target: 'tab-acces', title: 'Qui peut faire quoi', body: <>
      <Stagger className="space-y-1.5 text-xs">
        <div className="rounded-lg bg-surface-2 p-2"><B>Dirigeant</B> — tout, y compris ajouter et retirer des déclarants.</div>
        <div className="rounded-lg bg-surface-2 p-2"><B>Déclarant</B> — déclarer, saisir les charges, gérer les salariés.</div>
        <div className="rounded-lg bg-surface-2 p-2"><B>Accès exceptionnel</B> — accordé par la Préfecture, pour une durée limitée et avec un motif.</div>
      </Stagger>
      <Muted>Chaque action est enregistrée avec son auteur : vous savez toujours qui a déclaré quoi.</Muted></> },
  );
  else steps.push(
    { chapter: C.access, icon: <KeyRound />, title: 'Les accès à l’entreprise', body: <>
      <p>Seul le <B>dirigeant</B> peut ajouter ou retirer des <B>déclarants</B> (onglet « Accès et déclarants »).</p>
      <Stagger className="space-y-1.5 text-xs">
        <div className="rounded-lg bg-surface-2 p-2"><B>Déclarant</B> — déclarer, saisir les charges, gérer les salariés.</div>
        <div className="rounded-lg bg-surface-2 p-2"><B>Accès exceptionnel</B> — accordé par la Préfecture, pour une durée limitée.</div>
      </Stagger>
      <p>Besoin d’un accès en plus ? Demandez-le à votre dirigeant.</p></> },
  );

  steps.push(
    // ── Contrôles et sanctions ──────────────────────────────────────────────
    { chapter: C.control, icon: <Gavel />, route: page('sanctions'), target: 'tab-sanctions', title: 'Sanctions et litiges', body: <>
      <p>Les sanctions éventuelles (avertissement, amende, fermeture administrative, litige…) et leur statut :</p>
      <Flow steps={[{ l: 'Active', tone: 'danger' }, { l: 'Contestée', tone: 'warning' }, { l: 'Levée / modifiée', tone: 'success' }]} />
      <p>Pour <B>contester</B>, écrivez à la Préfecture en expliquant vos raisons et en joignant vos preuves : la contestation est enregistrée sur la sanction.</p></> },
    { chapter: C.control, icon: <FileSearch />, route: page('controles'), target: 'tab-controles', fallback: 'tab-sanctions', title: 'Les contrôles fiscaux', body: <>
      <p>Les Finances publiques peuvent <B>contrôler</B> vos déclarations : comparaison avec vos relevés, vérification des justificatifs.</p>
      <p>Cet onglet montre les contrôles ouverts et leurs conclusions. Gardez vos justificatifs : ils sont votre meilleure défense.</p></> },

    // ── Démarches et contact ────────────────────────────────────────────────
    { chapter: C.site, icon: <FileCheck2 />, target: 'nav-/autorisations', fallback: 'menu-button', title: 'Licences et autorisations', body: <>
      <p>Demandez une <B>licence</B> ou une <B>autorisation</B> (débit de boissons, événement…) en joignant vos pièces.</p>
      <Flow steps={[{ l: 'Déposée', tone: 'info' }, { l: 'En instruction' }, { l: 'Complément demandé', tone: 'warning' }, { l: 'Accordée', tone: 'success' }]} />
      <p>Échangez avec la Préfecture dans la demande (pièces jointes affichées dans chaque message). Une fois accordée, l’autorisation est <B>numérotée</B>, a une <B>durée de validité</B> et s’imprime.</p></> },
    { chapter: C.site, icon: <Mail />, target: 'nav-/contact', fallback: 'menu-button', title: 'Contacter la Préfecture', body: <>
      <p>Écrivez à un <B>service</B> précis (ou à l’accueil si vous ne savez pas), <B>au nom de votre entreprise</B>, ou <B>demandez un rendez-vous</B>.</p>
      <p>Joignez des fichiers et suivez les réponses dans le fil de discussion.</p></> },
    { chapter: C.site, icon: <Megaphone />, target: 'nav-/informations', fallback: 'menu-button', title: 'Informations', body: <p>Les <B>annonces et communiqués</B> de la Préfecture destinés aux entreprises : nouvelles règles, événements, rappels.</p> },
    { chapter: C.site, icon: <Bell />, target: 'notifications', title: 'Notifications', body: <>
      <p>La cloche vous prévient : <B>déclaration à déposer</B>, avis émis, relance, réponse à un message, décision sur une demande…</p>
      <p>Le chiffre rouge indique les nouveautés. Un coup d’œil chaque jour suffit.</p></> },
    { chapter: C.site, icon: <Search />, target: 'search', title: 'Recherche', body: <p>Retrouvez rapidement une page ou une rubrique du site depuis la barre de recherche (raccourci <B>Ctrl K</B> sur ordinateur).</p> },

    // ── Récapitulatif ───────────────────────────────────────────────────────
    { chapter: C.end, icon: <PartyPopper />, target: 'tour-start', wide: true, title: 'Le mémo de l’entreprise', body: <>
      <Stagger className="space-y-1.5 text-xs">
        <div className="flex gap-2 rounded-lg bg-primary-soft p-2"><CalendarClock className="h-4 w-4 shrink-0 text-primary" /><span><B>Chaque lundi</B> : déclarez la semaine écoulée{deadline ? <>, au plus tard <B>{deadline}</B> pour la semaine en cours</> : null}.</span></div>
        <div className="flex gap-2 rounded-lg bg-surface-2 p-2"><Receipt className="h-4 w-4 shrink-0 text-primary" /><span>Saisissez vos <B>charges</B> au fil de la semaine et gardez les <B>justificatifs</B>.</span></div>
        <div className="flex gap-2 rounded-lg bg-surface-2 p-2"><Users className="h-4 w-4 shrink-0 text-primary" /><span>Tenez la liste des <B>salariés</B> à jour.</span></div>
        <div className="flex gap-2 rounded-lg bg-warning/10 p-2"><Banknote className="h-4 w-4 shrink-0 text-warning" /><span>Payez chaque avis <B>avant le dimanche 23 h 59</B>.</span></div>
        <div className="flex gap-2 rounded-lg bg-danger/10 p-2"><AlarmClock className="h-4 w-4 shrink-0 text-danger" /><span>Retard = <B>+{maj}</B>, puis relances et mise en demeure.</span></div>
      </Stagger>
      <Muted>Le bouton « Tutoriel » relance cette visite quand vous voulez, ou directement un chapitre via le sommaire.</Muted></> },
  );
  return steps;
}
