import { describe, expect, it } from 'vitest';
import { dureeText, etat, suspensionEnd } from './model';

describe('permis de conduire', () => {
  it('calcule la fin de suspension', () => {
    const s = new Date(2026, 0, 31, 10, 0);
    expect(suspensionEnd(s, 48, 'heures').getTime() - s.getTime()).toBe(48 * 3600_000);
    expect(suspensionEnd(s, 2, 'semaines').getDate()).toBe(14);
    expect(suspensionEnd(new Date(2026, 0, 15), 3, 'mois').getMonth()).toBe(3);
  });
  it('donne l’état affiché', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    expect(etat({ status: 'en_attente', decision: null, suspension_end: null, lifted_at: null }, now)).toBe('en_attente');
    expect(etat({ status: 'traitee', decision: 'annulee', suspension_end: null, lifted_at: null }, now)).toBe('annulee');
    expect(etat({ status: 'traitee', decision: 'suspension', suspension_end: '2026-07-01T00:00:00Z', lifted_at: null }, now)).toBe('suspendu');
    expect(etat({ status: 'traitee', decision: 'suspension', suspension_end: '2026-05-01T00:00:00Z', lifted_at: null }, now)).toBe('terminee');
    expect(etat({ status: 'traitee', decision: 'suspension', suspension_end: '2026-07-01T00:00:00Z', lifted_at: '2026-05-20T00:00:00Z' }, now)).toBe('levee');
    expect(etat({ status: 'traitee', decision: 'annulation', suspension_end: '2026-07-01T00:00:00Z', lifted_at: null }, now)).toBe('interdit');
    expect(etat({ status: 'traitee', decision: 'annulation', suspension_end: '2026-05-01T00:00:00Z', lifted_at: null }, now)).toBe('annule');
  });
  it('accorde les unités', () => {
    expect(dureeText(1, 'jours')).toBe('1 jour');
    expect(dureeText(3, 'mois')).toBe('3 mois');
  });
});
