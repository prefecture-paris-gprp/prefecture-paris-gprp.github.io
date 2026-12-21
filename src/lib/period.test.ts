import { addWeeks, periodMonday, periodOf } from './period';

describe('semaines ISO', () => {
  it('29/11/2026 → 2026-S48', () => expect(periodOf(new Date(2026, 10, 29))).toBe('2026-S48'));
  it('31/12/2026 → 2026-S53', () => expect(periodOf(new Date(2026, 11, 31))).toBe('2026-S53'));
  it('lundi de 2026-S43 = 19/10/2026 (comme le serveur)', () => expect(periodMonday('2026-S43').toISOString().slice(0, 10)).toBe('2026-10-19'));
  it('passage d’année', () => { expect(addWeeks('2026-S53', 1)).toBe('2027-S01'); expect(addWeeks('2027-S01', -1)).toBe('2026-S53'); });
});

describe('semaines affichées', () => {
  it('le lundi 23 au dimanche 29 novembre 2026 est la semaine 48', async () => {
    const { formatPeriod } = await import('./format');
    expect(periodOf(new Date(2026, 10, 23))).toBe('2026-S48');
    expect(periodOf(new Date(2026, 10, 29))).toBe('2026-S48');
    expect(periodOf(new Date(2026, 10, 30))).toBe('2026-S49');
    expect(formatPeriod('2026-S48')).toBe('Semaine 48 de 2026 (23/11/2026 – 29/11/2026)');
    expect(formatPeriod('2026-S52', 5)).toBe('Semaine 52 de 2026 (18/12/2026 – 24/12/2026)');
    expect(formatPeriod('2026-S52', 7)).toBe('Semaine 52 de 2026 (20/12/2026 – 26/12/2026)');
  });
});
