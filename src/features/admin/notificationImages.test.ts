import { describe, expect, it } from 'vitest';
import { NOTIFICATION_IMAGES } from './notificationImages';

describe('images des notifications Discord', () => {
  it('chaque notification à image a son exemple', () => {
    expect(Object.keys(NOTIFICATION_IMAGES).sort()).toEqual(['budget_decision', 'budget_demande', 'budget_etat_paye', 'bulletin_emis', 'controle_clos', 'controle_convocation', 'controle_ouvert', 'declaration_manquante', 'fermeture', 'mise_en_demeure', 'radiation_validee', 'rappel_echeance', 'relance_retard']);
    for (const img of Object.values(NOTIFICATION_IMAGES)) expect(img.svg()).toMatch(/^<svg/);
    expect(NOTIFICATION_IMAGES.declaration_manquante!.svg()).toContain('MAJORATION');
    expect(NOTIFICATION_IMAGES.rappel_echeance!.svg()).toContain('À DÉCLARER');
    expect(NOTIFICATION_IMAGES.bulletin_emis!.svg()).toContain('À PAYER');
    expect(NOTIFICATION_IMAGES.controle_ouvert!.svg()).toContain('CONTRÔLE');
    expect(NOTIFICATION_IMAGES.controle_clos!.svg()).toContain('REDRESSEMENT');
    expect(NOTIFICATION_IMAGES.fermeture!.svg()).toContain('FERMETURE ADMINISTRATIVE');
  });
});
