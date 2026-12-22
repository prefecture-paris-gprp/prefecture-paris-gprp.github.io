import { describe, expect, it } from 'vitest';
import { bilanText, formatQty, type OpBilan } from './model';
import { bilanSvg } from './bilanDoc';

const b: OpBilan = { totaux: { interpellation: 5, saisie_stupefiants: 1250.5, saisie_numeraire: 12000, fermeture_administrative: 1 }, resultats: 4,
  services: [{ account_id: 'a', name: 'Police', totaux: { interpellation: 5 } }], cibles: { traitee: 1, a_traiter: 1 }, cibles_total: 2, services_engages: 1 };

describe('opérations', () => {
  it('quantités lisibles', () => {
    expect(formatQty('saisie_stupefiants', 1250.5)).toBe('1,25 kg');
    expect(formatQty('saisie_stupefiants', 300)).toBe('300 g');
    expect(formatQty('saisie_numeraire', 12000)).toMatch(/^12\s000 €$/);
    expect(formatQty('interpellation', 3)).toBe('3 personne(s)');
  });
  it('texte de bilan et document', () => {
    const t = bilanText(b);
    expect(t).toContain('Interpellations : 5 personne(s)');
    expect(t).toContain('Cibles traitées : 1 sur 2');
    expect(t).not.toContain('Gardes à vue');
    const svg = bilanSvg({ ref: 'OP-ABC', name: 'Place nette', zone: 'Cité', status: 'cloture', activated_at: null, closed_at: null, authority: null }, b);
    expect(svg).toContain('OPÉRATION TERMINÉE');
    expect(svg).toContain('1,25 kg');
  });
});
