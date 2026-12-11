import { describe, expect, it } from 'vitest';
import { normalizeDraft, systemPrompt, userPrompt } from './arreteAi';

describe('rédaction IA des arrêtés', () => {
  it('consignes : contexte, date et exemples transmis', () => {
    const s = systemPrompt({ context: 'Serveur RP Grand Paris', today: '2026-12-11', examples: [{ numero: '2026-00006', portant: 'Portant test', visas: 'VU x ;', dispositif: 'ARTICLE 1' }] });
    expect(s).toContain('Serveur RP Grand Paris');
    expect(s).toContain('2026-12-11');
    expect(s).toContain('Il n\'existe PAS de mairie');
    expect(s).toContain('RÉELLES');
    expect(s.indexOf('CADRE PERMANENT')).toBeLessThan(s.indexOf('Serveur RP Grand Paris'));
    expect(s).toContain('Arrêté n°2026-00006 portant Portant test');
    expect(userPrompt({ theme: 'Feux', demande: 'Interdire', brouillon: { dispositif: 'ARTICLE 1 — A' } })).toContain('BROUILLON ACTUEL');
    expect(userPrompt({ theme: 'Feux', demande: 'Interdire', brouillon: null })).not.toContain('BROUILLON');
  });
  it('résultat nettoyé', () => {
    const d = normalizeDraft({
      portant: 'arrêté n°2026-00010 portant interdiction des feux', categorie: 'Sécurité',
      visas: [{ kind: 'VU', text: 'VU le Code ;' }, { kind: 'BIDON', text: 'CONSIDÉRANT que x ;' }, { kind: 'VU', text: '' }],
      sections: [{ type: 'titre', title: 'Titre I — dispositions générales' }, { type: 'article', title: 'ARTICLE 1 — Objet', content: 'Texte' }, { type: 'autre', title: '', content: '' }],
      effectiveFrom: '2026-12-12', effectiveUntil: '15/12/2026',
    });
    expect(d.portant).toBe('Portant interdiction des feux');
    expect(d.visas).toEqual([{ kind: 'VU', text: 'le Code ;' }, { kind: 'CONSIDÉRANT', text: 'que x ;' }]);
    expect(d.sections).toEqual([{ type: 'titre', title: 'DISPOSITIONS GÉNÉRALES' }, { type: 'article', title: 'Objet', content: 'Texte' }]);
    expect([d.effectiveFrom, d.effectiveUntil]).toEqual(['2026-12-12', null]);
    expect(normalizeDraft(null).sections).toEqual([]);
  });
});
