# État d'avancement

Mis à jour le 02/12/2026 (tous les modules du cahier des charges). « Terminé » signifie implémenté **et** couvert par des tests automatisés qui passent.

## Vérifications automatisées

| Suite | Résultat |
|---|---|
| Tests SQL (148 migrations, RLS multi-comptes sur chaque module) | 1858 assertions ✔ |
| Retrait des effectifs (`admin.users`, fiche compte ou fiche agent) : sans révocation, le compte revient « en attente » avec une demande vierge (grade, service, permissions effacés), fiche RH retirée puis rétablie si la nouvelle demande est approuvée | ✔ |
| Convoyage de fonds (`convoy.manage`) : entreprises désignées convoyeurs, ordre de collecte (à récupérer / à remettre) à chaque bulletin émis, disponibilités (créneaux + lieu) publiées par les entreprises et rendez-vous fixé par le convoyeur, validation du passage avec observations, « Valider la collecte » = date et heure de dépôt à la Préfecture notifiées, réception qui enregistre le paiement | ✔ |
| Accueil : lecture de la carte d’identité (capture collée, déposée ou photographiée) dans le navigateur — nom, prénoms, date de naissance, sexe, nationalité, taille, n° du document pré-remplis, cadre de la carte détecté et ajustable, photo d’identité conservée (stockage privé) sur la fiche visiteur et le passage | ✔ |
| Budget : enveloppes des services séparées des comptes bancaires (registre propre, page Enveloppes, allocation/réduction à la main) ; demande accordée prélevée sur l’enveloppe Salaires ou Moyens, avec ou sans virement depuis le compte de la Préfecture | ✔ |
| Budget : double validation des demandes (seuil réglable, 50 000 € par défaut) — au-delà, une seconde personne valide ou rejette avant tout prélèvement | ✔ |
| Discord : bouton « Vider la file » (messages non envoyés, par type d’événement, avec motif tracé) | ✔ |
| Discord, événements d’entreprise : au choix, chaque dirigeant un par un ou un rôle mentionné une seule fois dans un message groupé | ✔ |
| Demandes d’accès : « Déjà PDG : entreprise » affiché pour les dirigeants déjà enregistrés, bouton « Accepter en PDG » (Comptes et Entreprises) | ✔ |
| Services publics sans compte bancaire : seule la Préfecture a un compte, les services n’ont que des enveloppes ; demandes payées directement par la Préfecture, anciens comptes clôturés (historique archivé) | ✔ |
| Économies des services : case « Économies » par service, bouton « Ajouter aux économies » (nouveau budget ou budget non dépensé), plafond mensuel réglable avec jauge, « Utiliser » vers Salaires/Moyens | ✔ |
| Avis d’imposition en image (taille selon le nombre de salariés) : joint au message Discord « Bulletin d’imposition émis », affiché dans l’espace entreprise avec le tampon « À PAYER » puis « PAYÉ » | ✔ |
| Rappel de déclaration en image (même présentation que l’avis) joint au message Discord de la veille de l’échéance ; pas envoyé si la déclaration est déposée entre-temps | ✔ |
| Cartes professionnelles (Mon espace, fiche agent) : image PNG avec photo, nom, prénom, grade, poste, matricule et date de prise de fonctions ; textes réglables | ✔ |
| Tableau de direction (`direction.read`) : effectif, masse salariale, impôts émis / encaissés, impayés, budget, visiteurs, graphiques sur 4 à 26 semaines | ✔ |
| Tâches et « À faire » : liste personnelle sur le tableau de bord (contrats à signer, entretiens, habilitations, déclarations, demandes…), tâches assignées à une personne ou à un service, retards visibles | ✔ |
| Recrutement (`rh.recruit`) : postes ouverts, candidature via Discord (même compte en attente, /candidature), examen, entretien, notes internes, refus motivé, embauche = création de la fiche agent | ✔ |
| Formations et habilitations (`rh.trainings`) : catalogue, validité en mois, échéances à 30 jours, retrait motivé, affichage fiche agent / Mon espace | ✔ |
| Entretiens (`rh.evaluations`) : grille 1 à 5 aux critères réglables, objectifs, avis, transmission puis signature et commentaire de l’agent | ✔ |
| Licences et autorisations (`licences.manage`) : types réglables (pièces, validité, frais, entreprise ou particulier), dépôt avec fichiers, échanges, complément, décision, numéro AUT, document imprimable | ✔ |
| Contrôles fiscaux (`finance.controls`) : ciblage ou tirage au sort, convocation notifiée, rapport, redressement ajouté aux sanctions, onglet « Contrôles » de l’entreprise | ✔ |
| Classement des entreprises : top et secteurs par semaine, publication et affichage des montants réglables | ✔ |
| Sauvegarde et exports (`admin.backup`) : 15 exports Excel (CSV) et sauvegarde complète JSON, inscrits au journal | ✔ |
| Alertes d’incohérence sur les déclarations : 13 contrôles automatiques au dépôt (variation du CA, salaires et charges vs CA, registre des salariés et des charges, solde du compte, rectificatives, retards…), niveaux information / attention / grave aux seuils réglables, classement motivé, notification et Discord selon le niveau | ✔ |
| Signatures (Mon espace, fiche agent, Administration → Signatures) : bannière PNG générée avec photo, nom, fonction, e-mail et Discord ; textes de l’organisation, couleur, domaine e-mail et logos réglables | ✔ |
| Règlement intérieur (/reglement) : catégories colorées et ordonnées, sommaire, éditeur mis en forme (police, taille, couleur, surlignage, gras, italique, souligné, barré, titres, puces, numérotation, citation, alignement, liens), historique des versions, impression | ✔ |
| Espace informations (/informations) : informations et notes de service avec texte mis en forme, images et fichiers, destinataires Préfecture / entreprises / les deux, fenêtre à la prochaine connexion jusqu’à « J’ai lu », épinglage, date de fin, archivage, nombre de lecteurs | ✔ |
| Organigramme (/organigramme) : services reliés par des flèches, étiquettes photo + nom + fonction, responsables, couleurs, zoom, vue liste sur téléphone, export image, édition (services, sous-services, personnes du personnel ou externes, photos), import depuis le personnel | ✔ |
| Générateur de documents (/generateur) : modèles Word, odt ou PDF à balises, cases du formulaire personnalisables (texte, date, nombre, liste, oui/non, obligatoire, valeur par défaut), chaque case liée à une balise, valeurs automatiques (référence, date, auteur, signature manuscrite), versions, historique | ✔ |
| Contrat de travail officiel en PDF à balises (valeurs écrites à la place des balises, signature manuscrite, archive PDF) ; modèles Word convertis en PDF dans le navigateur ; modèle officiel installé et mis à jour automatiquement, signature au nom du signataire en police manuscrite (intégrée au fichier), cadres de page correctement affichés | ✔ |
| Dates au format jj/mm/aaaa partout (site, saisie, documents, bulletins, notifications) | ✔ |
| Contrat de travail officiel (Word à balises fourni) : formulaire construit à partir des balises, pré-rempli depuis la fiche agent, listes (services, supérieurs, postes, heures…) | ✔ |
| Bulletins du budget configurables (Administration → Notifications Discord) : textes à balises, aperçu en direct, image PNG jointe ou non, test avec bulletin d’exemple | ✔ |
| Remise à zéro fiscale (Règles fiscales → Remise à zéro) : retire les déclarations antérieures à une semaine, archive intégrale, suivi repart de cette semaine | ✔ |
| Autres impôts et taxes (Règles fiscales) : catégories personnalisées — assiette CA, bénéfice, charges, masse salariale, chaque salarié ou forfait ; taux, tranches progressives, tranches par paliers (pourcentage ou montant fixe) ou montant fixe ; seuil, exonération, majoration ; détail, avis et vue entreprise | ✔ |
| Sommes dues (redevance, rappel d’impôt, frais, amende…) avec libellé et échéance ; échéanciers de paiement sur bulletin ou somme due (versements datés, imputation dans l’ordre, retard, annulation) | ✔ |
| Total à régler sur chaque bulletin : impôt de la semaine + versements d’échéancier échus + sommes dues + bulletins impayés, figé sur l’avis (image, PDF, Discord) ; la collecte du convoyeur porte sur ce total et le dépôt est réparti ligne par ligne ; rien n’est compté deux fois, une somme réglée au guichet ou mise en échéancier est retirée de la collecte en attente | ✔ |
| Fiches de signalement PNG / PDF (Sécurité → Signalements) : bandeau « SIGNALEMENT ACTIF » / alerte prioritaire / non validé / levé, photo (stockage privé), identité et âge, signalement physique, signes distinctifs, armé / dangereux / risque de fuite, motif, consignes et conduite à tenir, véhicule, secteurs, service à prévenir, validité, mention de diffusion restreinte | ✔ |
| Semaine déclarée par entreprise (fiche entreprise → Imposition) : du lundi au dimanche par défaut, ou du vendredi au jeudi, etc. ; la déclaration reste à faire le dimanche ; dates figées dans chaque déclaration (rectificative comprise) et utilisées pour la comparaison avec le relevé, le contrôle des salariés, le registre des charges et l’avis | ✔ |
| Déclaration remplie avec le relevé bancaire : bouton « Remplir avec le relevé » dans le formulaire de déclaration, on colle le relevé (Excel, Sheets, tableau de la banque) ; seules les opérations de la semaine déclarée sont retenues, classement modifiable, chiffre d’affaires, charges et salariés pré-remplis à vérifier avant dépôt (calcul local, rien n’est envoyé) | ✔ |
| Analyse IA des déclarations (Gemini) : chaque déclaration déposée est relue automatiquement en plus des contrôles par règles (historique, registres salariés et charges, alertes, médianes du secteur) ; résumé, niveau de risque, anomalies ajoutées aux alertes (marquées IA, classables, notification au même seuil), relance manuelle par un agent, activation dans Alertes des déclarations | ✔ |
| Opérations dans ORSEC / NOVI : troisième type de dispositif « OPÉRATION » (modèle fourni « place nette »), avec services, missions, carte et communications ; cibles (personnes liées aux signalements, commerces liés aux entreprises, lieux), résultats saisis en direct par la Préfecture et les services engagés (interpellations, gardes à vue, contrôles, saisies, fermetures administratives…), bilan chiffré en direct exporté en PNG/PDF et proposé à la clôture | ✔ |
| OAD (opérations anti-délinquance) : modèles d’opération contrôle de flux, contrôle aux péages, contrôles routiers, transports et gares, sécurisation de quartier, établissements de nuit, rodéos urbains ; résultats propres aux contrôles (personnes et véhicules contrôlés, dépistages, permis retenus, immobilisations, fourrières, refus d’obtempérer, personnes recherchées…) | ✔ |
| Badge bêta-testeur : petite médaille accordée ou retirée par un administrateur des comptes depuis la fiche du compte, affichée sur « Mon espace » à côté du badge Binocle, tracée et notifiée | ✔ |
| Analyse IA moins sensible : consignes adaptées à l’économie RP (gros montants, variations, retards ignorés) et réglage de sensibilité (basse par défaut : seules les anomalies graves deviennent des alertes ; normale ; haute) | ✔ |
| Permis de conduire : saisie des rétentions (en attente) avec photo du permis et casier attribué, traitement par annulation de la rétention ou suspension avec durée (heures, jours, semaines, mois) et motifs, levée anticipée, antécédents du titulaire, code du casier visible des seuls habilités, permissions dédiées | ✔ |
| Radiations : demandes des services publics (radiation totale, FPE, secours, forces de l'ordre), ID Discord, motifs, captures, enregistrements et liens ; discussion ouverte à la Préfecture et à tous les services ; validation ou refus, changement de type, « tout personnage », demande de complément ; création directe par la Préfecture (validée d'office ou en attente) ; registre commun cherchable ; accès « voir » ou « demander » ajoutés par les responsables de service | ✔ |
| Rôles Discord sans bot : lus à chaque connexion Discord (droit « guilds.members.read ») sur le serveur configuré ; le rôle Discord d'un service public donne accès aux radiations du service et approuve automatiquement le compte « service public » | ✔ |
| Dépôt de permis dans la boîte aux lettres : les rôles Discord autorisés (serveur et rôles configurables) déclarent le dépôt (permis trouvé ou rétention avec motif, photo), suivi « Mes dépôts » ; la Préfecture voit les permis à récupérer, les range au casier et les traite (restitution, annulation, suspension) | ✔ |
| Approbation par rôle Discord sans demande d'accès (rôle de service ou de dépôt de permis), bouton « Faire une demande d'accès » complémentaire traité par l'administration ; prénom, nom et grade obligatoires à la première arrivée ; rôles relus toutes les 5 minutes, retour à la demande d'accès si le rôle est retiré ; journal de diagnostic de la lecture des rôles | ✔ |
| Suspensions de permis en cours visibles par les forces de l'ordre (rôles de dépôt), avec le motif ; suspensions finies masquées, l'auteur garde tous ses dépôts | ✔ |
| Rétentions de permis : suppression (motif, conservée dans l'audit) et rattachement de deux fiches en choisissant celle gardée et celle supprimée, avec reprise de la décision | ✔ |
| Citoyens sans demande d'accès : choix « citoyen » à la connexion, carte d'identité vérifiée (lecture automatique, sinon vérification par un agent) exigée pour écrire, faire une démarche ou prendre rendez-vous | ✔ |
| Pastilles de nouveautés sur les onglets du menu (nombre de notifications non lues de l'onglet, effacé à l'ouverture) | ✔ |
| Radiation validée : fiche en image (tampon « RADIÉ ») et message « Radiation TYPE NOM Prénom » sur le salon Discord réglable (événement « Radiation validée ») | ✔ |
| Iframes : contenus intégrés (code <iframe> ou adresse YouTube) dans les informations, publications citoyennes et règlement, en cadre isolé ; site utilisable dans une iframe (connexion Discord par une fenêtre à part) | ✔ |
| Relevé bancaire : date de versement des salaires (semaine même ou semaine suivante), jours de paie repérés dans le relevé (repris d'office s'il n'y en a qu'un) ; seules les paies de ce jour comptent, date reprise dans la note et relue au contrôle ; analyse IA informée | ✔ |
| Tâches planifiées allégées : fonctions lancées seulement s'il y a du travail en attente, prévisions budgétaires toutes les 5 min, historique pg_cron purgé chaque jour | ✔ |
| Appli sur téléphone : verrou de session propre à l'onglet (plus de blocage au retour d'arrière-plan), requêtes limitées à 25 s, bouton « Recharger » si le chargement dépasse 15 s | ✔ |
| Identités citoyennes : correction à la main par un agent (lecture d'origine conservée, correction tracée) ; avertissement O/0 et I/1 sur le numéro lu | ✔ |
| Version portable (téléphone en jeu, /portable/) : permission portable.access, code à usage unique (10 min, un seul appareil), appareils révocables, contrôle serveur à chaque requête ; impôts, rétentions et suspensions, radiations | ✔ |
| Discord : un événement déjà annoncé au rôle n'est plus réannoncé au rôle quand un nouvel envoi ne concerne qu'une personne (seule elle est mentionnée) | ✔ |
| Comptes de gestion (hors RP) : ajoutés par ID Discord par un administrateur, toutes les permissions (y compris futures), approbation automatique, absents de l'annuaire, des destinataires et des notifications de travail ; bascule « mode administrateur » / « mode RP » depuis le menu du profil | ✔ |
| Comparaison déclaration / relevé bancaire : coller le relevé (Excel, Sheets, tableau) depuis une déclaration, écarts CA / charges / salaires et par salarié, classement des opérations ajustable, résumé à copier (calcul local, rien n’est enregistré) ; bouton « Appliquer » ouvrant une déclaration rectificative pré-remplie avec les montants du relevé, à vérifier avant dépôt | ✔ |
| Associations : fiche (objet, siège, statut), bureau par identifiant Discord (président désigné par la Préfecture, trésorier, secrétaire, membre en lecture), registre des membres numéroté avec sorties motivées, journal des cotisations / dons / subventions / recettes / dépenses daté, horodaté et signé (annulation motivée, jamais de suppression), exports CSV, demandes de licences et autorisations au nom de l’association | ✔ |
| Identifiants générés automatiquement : SIREN (9 chiffres, clé de Luhn) et SIRET (SIREN + NIC) pour chaque entreprise, RNA (W + 9 chiffres), SIREN et SIRET pour chaque association ; existants complétés, uniques et non modifiables | ✔ |
| Pièces jointes dans tous les messages : contact citoyens/entreprises, demandes de moyens, communications de crise, assistance (en plus de la messagerie interne) ; 10 fichiers de 10 Mo au plus, visibles des seuls participants | ✔ |
| Associations à la semaine : saisie dans la semaine en cours (lundi 00 h, heure de Paris), bulletin financier hebdomadaire émis automatiquement pour chaque semaine écoulée (soldes d’ouverture et de clôture chaînés, entrées, dépenses, régularisations, détail des opérations, membres), figé, imprimable et exportable ; aperçu de la semaine en cours | ✔ |
| Démarches de l’espace citoyen : demande de création d’association, demande d’organisation d’événement (dates, lieu, participants, organisateur, besoins police / secours / voirie) et suggestion d’événement ; pièces jointes, suivi et échanges ; instruction par l’accueil (« contact.manage ») avec complément, acceptation ou refus motivés ; création directe de l’association depuis la demande (« associations.manage »), le demandeur en devient président | ✔ |
| Associations : numéro de téléphone obligatoire pour chaque membre inscrit ; pour une opération dont la personne n’est pas inscrite au registre, nom, prénom et téléphone obligatoires (membre inscrit : repris du registre) ; « Voir en tant que » étendu aux associations et aux personnes de leur bureau | ✔ |
| Import réel de la sauvegarde (2 passes + contrôles) | idempotent ✔, 28 contrôles ✔ |
| Vitest (permissions, gardes, règles fiscales, contrats, paie, PDF, Discord, dates, formulaires) | 71 tests ✔ (dont chiffrement Web Push vérifié,  remplissage réel de modèles Word / odt / PDF) |
| Bout en bout (build servi comme GitHub Pages, routes profondes, mobile) | ✔ |
| ESLint, TypeScript strict, build | ✔ |

## Couverture du cahier des charges

| § | Module | État |
|---|---|---|
| 4-5 | Comptes Discord, statuts, formulaire de demande d'accès (Préfecture / entreprise), permissions granulaires individuelles, par grade et par service, matrice | ✔ |
| 6-7 | Tableau de bord selon les droits, espace personnel (fiche, contrats, bulletins, absences, décisions, photo) | ✔ |
| 8 | RH : fiches historisées, absences et justificatifs, sanctions avec observations | ✔ |
| 9 | Contrats : modèle versionné (15 champs), PDF, lecteur intégré, signature RP, contre-signature, avenants ; création depuis la liste du personnel (poste, paie, horaires 21H – 23H pré-remplis) ; **modèles fichiers Word / odt / PDF** avec correspondance des balises et valeurs par défaut | ✔ |
| 10 | Heures, règles de paie versionnées, bulletins instantanés, corrections | ✔ |
| 11-16 | Entreprises, dirigeants, salariés (salaires habituels), déclarations, bulletins d'imposition, règles fiscales ; espace dirigeant avec son imposition détaillée ; charges détaillées (bénéfice net = CA − charges − salaires, seul imposé), solde du compte, déclarants ajoutés par le dirigeant ou les Finances publiques | ✔ |
| 8 | Suppression des fiches, grades et services (réelle sans historique, retrait sinon) | ✔ |
| 17 | Notifications Discord configurables par événement (activation, webhook, message, mention) : déclarations, messages, rendez-vous, visiteurs, contrats, paie, absences… | ✔ (à activer : webhooks ou bot + cron) |
| 18 | Sanctions et contentieux d'entreprise | ✔ |
| 19-21 | Calendrier, disponibilités, visiteurs attendus transmis à la Sécurité | ✔ |
| 22-28 | Registre, correspondances, alerte rouge, objets, restitution, fiche visiteur, notes | ✔ |
| 29 | Messagerie (directe, service, inter-services, pièces jointes) | ✔ |
| 30 | Centre de notifications ; application installable (écran d'accueil) ; notifications sur téléphone et ordinateur (Web Push) ; réglages par type et test | ✔ (à activer : fonction push-dispatch + cron) |
| 31 | Bibliothèque documentaire (droits, versions, archivage) | ✔ |
| — | Budget des services publics : comptes Préfecture et services, enveloppes (salaires, moyens, autres), dépôts/retraits/transferts, prévisions validées manuellement (impôts, contrats), contrats périodiques, demandes de moyens (priorité, précisions, décision par article), espace des services, bulletins PNG archivés et envoyés sur Discord, état de paye | ✔ (à activer : fonction budget-docs + cron) |
| 32-33 | Paramètres versionnés, journal d'audit | ✔ |
| 36 | Import de la sauvegarde | ✔ (fiscal, RH, paie, disponibilités, sécurité, documents) |

## Non vérifiable depuis l'environnement de développement

- Connexion Discord, Realtime, Storage et Edge Functions sur le projet Supabase réel, envoi réel sur
  Discord : logique testée sur PostgreSQL local reproduisant Supabase et avec Discord simulé.
- Tests de bout en bout authentifiés : nécessitent un projet Supabase de recette.

## Questions ouvertes (non bloquantes)

1. Déclaration « GPE » (S45) : à quelle entreprise la rattacher ?
2. Faut-il fusionner « Cabinet du Préfèt » et « Cabinet du Préfet » ?
3. Les modules trésorerie / prêts / véhicules / catalogue / achats de l'ancienne application doivent-ils être
   repris ? (conservés bruts en attendant)
4. Les « semaines dispensées » (pas de PDG) doivent-elles devenir une fonctionnalité (dispense de déclaration) ?
5. Le texte des articles du contrat n'était pas dans la sauvegarde : un texte de départ neutre est proposé
   (Ressources humaines → Modèle de contrat), à remplacer par votre modèle officiel.
6. Faut-il reprendre l'agenda interne (réunions) et les créneaux de permanence de l'ancienne application ?
