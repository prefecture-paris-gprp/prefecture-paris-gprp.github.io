import { describe, expect, it } from 'vitest';
import { isOpen, statusLabel, summary } from './api';

describe('démarches citoyennes', () => {
  it('libellés de statut selon le type', () => {
    expect(statusLabel('suggestion', 'acceptee').label).toBe('Retenue');
    expect(statusLabel('association', 'acceptee').label).toBe('Acceptée');
    expect(statusLabel('evenement', 'complement').tone).toBe('warning');
    expect(isOpen('complement')).toBe(true);
    expect(isOpen('annulee')).toBe(false);
  });
  it('résume le formulaire déposé dans l’ordre, sans champs vides', () => {
    const r = summary('association', { nom: 'Les Amis', domaine: 'quartier', siege: 'Quai', membres: 4, cotisation: 25000, fondateurs: '' });
    expect(r.map(([l]) => l)).toEqual(['Nom', 'Domaine', 'Siège', 'Membres fondateurs', 'Cotisation annuelle prévue']);
    expect(r[1]![1]).toBe('Vie de quartier');
    expect(r[4]![1]).toMatch(/^25\s000 €$/);
    const e = summary('evenement', { titre: 'Fête', organisateur: 'association', structure: 'Les Amis', besoins: ['police', 'son'] });
    expect(Object.fromEntries(e).Organisateur).toBe('Une association : Les Amis');
    expect(Object.fromEntries(e).Besoins).toBe('Présence des forces de l’ordre, Diffusion sonore');
  });
});
