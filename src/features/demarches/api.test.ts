import { describe, expect, it } from 'vitest';
import { isOpen, statusLabel, summary } from './api';

describe('démarches citoyennes', () => {
  it('libellés de statut selon le type', () => {
    expect(statusLabel('suggestion', 'acceptee').label).toBe('Retenue');
    expect(statusLabel('entreprise', 'acceptee').label).toBe('Acceptée');
    expect(statusLabel('evenement', 'complement').tone).toBe('warning');
    expect(isOpen('complement')).toBe(true);
    expect(isOpen('annulee')).toBe(false);
  });
  it('résume le formulaire déposé dans l’ordre, sans champs vides', () => {
    const r = summary('entreprise', { nom: 'Boulangerie', secteur: 'commerce', forme: 'SARL', employes: 4, apport: 25000, associes: '' });
    expect(r.map(([l]) => l)).toEqual(['Nom', 'Secteur', 'Forme', 'Employés prévus', 'Apport de départ']);
    expect(r[1]![1]).toBe('Commerce');
    expect(r[4]![1]).toMatch(/^25\s000 €$/);
    const e = summary('evenement', { titre: 'Fête', organisateur: 'association', structure: 'Les Amis', besoins: ['police', 'son'] });
    expect(Object.fromEntries(e).Organisateur).toBe('Une association : Les Amis');
    expect(Object.fromEntries(e).Besoins).toBe('Présence des forces de l’ordre, Diffusion sonore');
  });
});
