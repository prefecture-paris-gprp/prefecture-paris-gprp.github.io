import { describe, expect, it } from 'vitest';
import { normalizeDoc, sectionsToCorps, systemPrompt, userPrompt } from './documentAi';

describe('rédaction IA de documents', () => {
  it('consignes : contexte, rédacteur, gabarit adaptable', () => {
    const s = systemPrompt({ context: 'Serveur RP', today: '2026-12-13', auteur: { nom: 'Jean DUPONT', fonction: 'Chef de cabinet' }, exemple: null });
    expect(s).toContain('Serveur RP');
    expect(s).toContain('Jean DUPONT, Chef de cabinet');
    expect(s).toContain('NOTE DE SERVICE');
    expect(s).toContain('les documents émanent de la Préfecture de police');
    expect(userPrompt({ type: 'Convocation', demande: 'Convoquer M. X' })).toContain('Type de document : Convocation');
  });

  it('corps : articles numérotés, rubriques et paragraphes', () => {
    expect(sectionsToCorps([
      { type: 'titre', title: 'Dispositions', content: '' },
      { type: 'article', title: 'ARTICLE 4 — Objet', content: 'Texte.' },
      { type: 'rubrique', title: 'Contexte', content: 'Para.' },
      { type: 'paragraphe', title: '', content: 'Madame, Monsieur.' },
    ])).toBe('TITRE I — DISPOSITIONS\n\nARTICLE 1 — Objet\nTexte.\n\n# Contexte\nPara.\n\nMadame, Monsieur.');
  });

  it('normalisation : types, intitulé, signature et valeurs par défaut', () => {
    const d = normalizeDoc({
      typeDocument: 'Note de service', intitule: 'Note de service n°12', objet: 'Tenue réglementaire',
      meta: [{ label: 'Destinataires :', value: 'Tous les agents' }, { label: '', value: '' }],
      preambule: [], sections: [{ type: 'rubrique', title: 'Rappel', content: 'La tenue est obligatoire.' }, { type: 'bizarre', content: 'x' }],
      faitA: 'Fait à Paris,', signature: ['Le directeur de cabinet,'],
    }, '2026-12-13', { signataire: 'Jean DUPONT' });
    expect(d.intitule).toBe('NOTE DE SERVICE');
    expect(d.meta).toEqual([{ label: 'Destinataires', value: 'Tous les agents' }]);
    expect(d.corps).toBe('# Rappel\nLa tenue est obligatoire.\n\nx');
    expect(d.faitA).toBe('Paris');
    expect(d.signataire).toBe('Jean DUPONT');
    expect(d.date).toBe('2026-12-13');
    expect(d.sautDePage).toBe(false);
  });
});
