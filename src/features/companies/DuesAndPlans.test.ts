import { describe, expect, it } from 'vitest';
import { buildSchedule, scheduleErrors } from './DuesAndPlans';

describe('échéancier', () => {
  it('répartit en parts égales, le reste sur le dernier versement', () => {
    const s = buildSchedule(10000, 3, '2026-12-21', 'semaine');
    expect(s.map((x) => x.amount)).toEqual([3333, 3333, 3334]);
    expect(s.map((x) => x.date)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
  });
  it('fréquences', () => {
    expect(buildSchedule(100, 2, '2026-12-21', 'quinzaine')[1]!.date).toBe('2027-01-04');
    expect(buildSchedule(300, 3, '2027-01-31', 'mois').map((x) => x.date)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(buildSchedule(100, 1, '2026-12-21', 'mois')).toEqual([]);
  });
  it('contrôles alignés sur le serveur', () => {
    const ok = buildSchedule(1000, 2, '2026-12-21', 'semaine');
    expect(scheduleErrors(ok, 1000, '2026-12-21')).toEqual([]);
    expect(scheduleErrors(ok, 1200, '2026-12-21')[0]).toContain('Total');
    expect(scheduleErrors(ok, 1000, '2026-12-22')[0]).toContain('première');
    expect(scheduleErrors([ok[1]!, ok[0]!], 1000, '2026-12-01')[0]).toContain('après la précédente');
    expect(scheduleErrors([{ date: '2026-12-21', amount: 0 }, { date: '2026-12-28', amount: 1000 }], 1000, '2026-12-21')[0]).toContain('montant');
  });
});
