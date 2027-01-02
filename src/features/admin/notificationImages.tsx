import { useMemo } from 'react';
import { avisSvg, rappelSvg, SAMPLE_AVIS, SAMPLE_DEMEURE, SAMPLE_RAPPEL, SAMPLE_RELANCE, SAMPLE_RETARD } from '@shared/avisDoc.ts';
import { docSvg, SAMPLE_DOCS } from '@shared/budgetDocs.ts';
import { controleSvg, SAMPLE_CONTROLES } from '@shared/controleDoc.ts';
import { radiationSvg, SAMPLE_RADIATION } from '@shared/radiationDoc.ts';
import { fermetureSvg, SAMPLE_FERMETURE } from '@shared/fermetureDoc.ts';

/** Image jointe à chaque notification Discord (les autres partent en texte seul). */
export interface NotificationImage { title: string; when: string; svg: () => string }

export const NOTIFICATION_IMAGES: Record<string, NotificationImage> = {
  bulletin_emis: { title: 'Avis d’imposition', when: 'Tampon « À PAYER », montants et détail par employé (hauteur selon le nombre d’employés). Dans l’espace entreprise, il passe à « PAYÉ » une fois réglé.', svg: () => avisSvg(SAMPLE_AVIS) },
  rappel_echeance: { title: 'Rappel de déclaration', when: 'Tampon « À DÉCLARER », envoyé 2 h avant l’échéance (réglable dans les règles fiscales).', svg: () => rappelSvg(SAMPLE_RAPPEL) },
  declaration_manquante: { title: 'Déclaration en retard', when: 'Tampon « MAJORATION » : déclaration non déposée à la date limite, la majoration automatique s’applique.', svg: () => rappelSvg(SAMPLE_RETARD) },
  relance_retard: { title: 'Relance de déclaration', when: 'Tampon « RELANCE » : toujours aucun dépôt 4 jours après la date limite (réglable dans les règles fiscales).', svg: () => rappelSvg(SAMPLE_RELANCE) },
  mise_en_demeure: { title: 'Mise en demeure', when: 'Tampon « MISE EN DEMEURE » : semaine toujours non déposée à la date limite de la déclaration suivante, avec le délai de régularisation et la taxation d’office.', svg: () => rappelSvg(SAMPLE_DEMEURE) },
  controle_ouvert: { title: 'Avis de contrôle fiscal', when: 'Tampon « CONTRÔLE », envoyé à l’ouverture si « Notifier l’entreprise » est coché.', svg: () => controleSvg(SAMPLE_CONTROLES.ouverture) },
  controle_convocation: { title: 'Convocation', when: 'Tampon « CONVOCATION » avec la date, l’heure et le lieu du rendez-vous.', svg: () => controleSvg(SAMPLE_CONTROLES.convocation) },
  controle_clos: { title: 'Conclusion du contrôle', when: 'Tampon « CONFORME », « REDRESSEMENT » (avec le montant) ou « SANCTION », et le rapport de contrôle.', svg: () => controleSvg(SAMPLE_CONTROLES.cloture) },
  fermeture: { title: 'Arrêté de fermeture', when: 'Tampon « FERMETURE », motif, autorité et date de fin, envoyé dès qu’une fermeture administrative est prononcée (à la main ou à la clôture d’un contrôle).', svg: () => fermetureSvg(SAMPLE_FERMETURE) },
  radiation_validee: { title: 'Fiche de radiation', when: 'Tampon « RADIÉ », type, portée, service demandeur et motifs, envoyée dès qu’une radiation est validée.', svg: () => radiationSvg(SAMPLE_RADIATION) },
  budget_demande: { title: 'Demande de moyens', when: 'Bulletin de la demande budgétaire d’un service.', svg: () => docSvg('demande', SAMPLE_DOCS.demande) },
  budget_decision: { title: 'Décision budgétaire', when: 'Tampon accordé, accordé en partie ou refusé.', svg: () => docSvg('decision', SAMPLE_DOCS.decision) },
  budget_etat_paye: { title: 'État de paye', when: 'Récapitulatif des salaires versés.', svg: () => docSvg('etat_paye', SAMPLE_DOCS.etat_paye) },
};

export function ImagePreview({ code }: { code: string }) {
  const img = NOTIFICATION_IMAGES[code];
  const svg = useMemo(() => (img ? img.svg() : ''), [img]);
  if (!img) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">{img.when}</p>
      <div className="overflow-hidden rounded-lg border border-border bg-white [&>svg]:h-auto [&>svg]:w-full" data-testid="notification-image" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-xs text-muted">Exemple avec des données fictives.</p>
    </div>
  );
}
