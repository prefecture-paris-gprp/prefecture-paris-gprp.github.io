import { describe, expect, it } from 'vitest';
import { matches, parseLinks, type Radiation } from './model';

describe('radiations', () => {
  it('garde seulement les liens http(s)', () => {
    expect(parseLinks('https://medal.tv/a\n javascript:alert(1)  http://x.fr/b texte')).toEqual(['https://medal.tv/a', 'http://x.fr/b']);
  });
  it('cherche par nom, ID Discord, référence ou service', () => {
    const r = { ref: 'RAD-ABC123', target_name: 'Tony MONTANA', target_discord_id: '998877665544', type: 'fpe' } as Radiation;
    expect(matches(r, 'montana', 'Police')).toBe(true);
    expect(matches(r, '99887766', 'Police')).toBe(true);
    expect(matches(r, 'rad-abc', 'Police')).toBe(true);
    expect(matches(r, 'police', 'Police nationale')).toBe(true);
    expect(matches(r, 'ems', 'Police')).toBe(false);
  });
});
