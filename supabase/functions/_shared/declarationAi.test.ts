import { describe, expect, it } from 'vitest';
import { normalizeAnalyse, SYSTEM_PROMPT, userPrompt } from './declarationAi';

describe('analyse IA des déclarations', () => {
  it('consignes et contexte', () => {
    expect(SYSTEM_PROMPT).toContain('Dans le doute, ne signale rien');
    expect(SYSTEM_PROMPT).toContain('120 000 €');
    expect(userPrompt({ declaration: { ca: 1000 } })).toContain('"ca":1000');
  });
  it('résultat nettoyé, borné et trié', () => {
    const a = normalizeAnalyse({ resume: '  Rien   de grave. ', risque: 9, anomalies: [
      { titre: 'Petit écart', explication: 'x', niveau: 1 }, { titre: ' CA hors norme ', explication: ' Dix   fois ', niveau: '3' },
      { titre: '', explication: 'vide', niveau: 2 }, { titre: 'Bizarre', niveau: -4 }, null] });
    expect(a.resume).toBe('Rien de grave.');
    expect(a.risque).toBe(3);
    expect(a.anomalies).toEqual([
      { titre: 'CA hors norme', explication: 'Dix fois', niveau: 3 },
      { titre: 'Petit écart', explication: 'x', niveau: 1 },
      { titre: 'Bizarre', explication: '', niveau: 1 }]);
    expect(normalizeAnalyse(null)).toEqual({ resume: '', risque: 0, anomalies: [] });
    expect(normalizeAnalyse({ anomalies: Array(12).fill({ titre: 't', niveau: 2 }) }).anomalies).toHaveLength(8);
  });
});
