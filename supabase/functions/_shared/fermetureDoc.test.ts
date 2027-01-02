import { describe, expect, it } from 'vitest';
import { fermeturePath, fermetureSvg, SAMPLE_FERMETURE } from './fermetureDoc';

describe('arrêté de fermeture en image', () => {
  it('établissement, échéance et référence', () => {
    const svg = fermetureSvg(SAMPLE_FERMETURE);
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('FERMETURE ADMINISTRATIVE');
    expect(svg).toContain('Taxi G7');
    expect(svg).toContain('SE-EXEMPLE');
  });
  it('sans terme ni motif', () => {
    expect(fermetureSvg({ ...SAMPLE_FERMETURE, endsAt: null, reason: null, authority: null })).toContain('SANS TERME');
    expect(fermeturePath('c1', { ref: 'SE-1' }, 'abcdef123456')).toBe('c1/sanctions/SE-1-fermeture-abcdef12.png');
  });
});
