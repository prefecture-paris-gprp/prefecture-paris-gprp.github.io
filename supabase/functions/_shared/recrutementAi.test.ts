import { describe, expect, it } from 'vitest';
import { ficheText, MAX_DESCRIPTION, normalizeFiche, systemPrompt, userPrompt } from './recrutementAi';

describe('rédaction IA des fiches de poste', () => {
  it('consignes : service, grades, exemples', () => {
    const s = systemPrompt({ today: '2026-12-11', service: { name: 'Sécurité', description: 'Garde des bâtiments' }, services: ['Accueil', 'Sécurité'], grades: ['Préfet', 'Agent'], examples: [{ title: 'Agent d’accueil', description: 'Accueillir' }] });
    expect(s).toContain('Service qui recrute : Sécurité — Garde des bâtiments');
    expect(s).toContain('Préfet, Agent');
    expect(s).toContain('--- Agent d’accueil');
    expect(s).toContain('pas de mairie');
    expect(systemPrompt({ today: 'x', service: null, services: [], grades: [], examples: [] })).not.toContain('FICHES DÉJÀ');
    expect(userPrompt({ titre: 'Garde', consignes: '', actuel: 'Ancien' })).toContain('TEXTE ACTUEL');
    expect(userPrompt({ titre: 'Garde', consignes: '', actuel: '' })).not.toContain('TEXTE ACTUEL');
  });
  it('résultat nettoyé et mis en forme', () => {
    const f = normalizeFiche({ accroche: '  Rejoignez   la garde. ', missions: ['- Surveiller ;', '2) Contrôler', ''], profil: ['Rigueur'], conditions: ['Disponible le soir'], atouts: 'x' });
    expect(f).toEqual({ accroche: 'Rejoignez la garde.', missions: ['Surveiller', 'Contrôler'], profil: ['Rigueur'], atouts: [], conditions: ['Disponible le soir'] });
    expect(ficheText(f)).toBe('Rejoignez la garde.\n\nVos missions\n• Surveiller\n• Contrôler\n\nProfil recherché\n• Rigueur\n\nConditions\n• Disponible le soir');
    expect(normalizeFiche(null).missions).toEqual([]);
    const long = ficheText({ accroche: 'a'.repeat(600), missions: Array(8).fill('m'.repeat(300)), profil: Array(7).fill('p'.repeat(300)), atouts: [], conditions: [] });
    expect(long.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
  });
});
