import { describe, expect, it } from 'vitest';
import { companyTourSteps, lastMinute } from './steps';

const base = { companyId: 'c', companyName: 'Garage', info: null, overview: null };

describe('tutoriel entreprise', () => {
  it('affiche la dernière minute utile avant la date limite', () => {
    expect(lastMinute('2026-12-22T23:00:00Z')).toBe('mardi 22 décembre à 23 h 59');
  });
  it('montre l’ajout de déclarant au dirigeant seulement', () => {
    expect(companyTourSteps({ ...base, leader: true }).some((s) => s.target === 'add-declarant')).toBe(true);
    expect(companyTourSteps({ ...base, leader: false }).some((s) => s.target === 'add-declarant')).toBe(false);
  });
  it('a un sommaire et des chapitres complets', () => {
    const steps = companyTourSteps({ ...base, leader: true });
    expect(steps[1]?.title).toBe('Sommaire');
    expect(new Set(steps.map((s) => s.chapter)).size).toBe(12);
    expect(steps.length).toBeGreaterThan(35);
  });
});
