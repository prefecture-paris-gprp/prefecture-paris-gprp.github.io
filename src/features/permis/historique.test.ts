import { describe, expect, it } from 'vitest';
import { groupByPerson, type HistEntry } from './HistoriquePage';

const base = (o: Partial<HistEntry>): HistEntry => ({ id: Math.random().toString(), ref: 'R', holder_name: 'Jean DUPONT', holder_birth: null, permit_number: null,
  infraction: 'alcool', facts: null, retained_at: '2026-12-01T10:00:00Z', place: null, service: null, officer: null, status: 'traitee', decision: 'annulee',
  suspension_amount: null, suspension_unit: null, suspension_start: null, suspension_end: null, decision_reasons: null, decided_at: null,
  lifted_at: null, lift_reason: null, origin: 'prefecture', depot_motif: null, ...o });

describe('groupByPerson', () => {
  it('regroupe sans tenir compte des accents ni de la casse et compte les suspensions', () => {
    const now = new Date('2026-12-10T00:00:00Z');
    const p = groupByPerson([
      base({ holder_name: 'Jérôme Martin', permit_number: 'AB1', retained_at: '2026-11-01T10:00:00Z' }),
      base({ holder_name: 'JEROME  MARTIN', permit_number: 'AB1', decision: 'suspension', suspension_start: '2026-12-05T00:00:00Z', suspension_end: '2026-12-20T00:00:00Z', retained_at: '2026-12-05T10:00:00Z' }),
      base({ holder_name: 'Autre' }),
    ], now);
    expect(p).toHaveLength(2);
    const j = p.find((x) => x.key === 'jerome martin')!;
    expect(j.entries).toHaveLength(2);
    expect(j.entries[0]?.retained_at).toBe('2026-12-05T10:00:00Z');
    expect(j.suspensions).toBe(1);
    expect(j.activeUntil).toBe('2026-12-20T00:00:00Z');
    expect(j.permits).toEqual(['AB1']);
  });
});
