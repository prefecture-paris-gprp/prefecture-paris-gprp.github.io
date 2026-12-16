import { entriesCsv, roleCan, signed, toLocalInput, totals, type AssocEntry } from './api';

const e = (p: Partial<AssocEntry>): AssocEntry => ({ id: 'x', association_id: 'a', ref: 'AO-1', kind: 'don', amount: 100, occurred_at: '2026-12-10T10:00:00Z',
  label: 'L', counterparty: null, member_id: null, note: null, created_at: '2026-12-10T10:05:00Z', created_by_name: 'T', cancelled_at: null,
  cancelled_by_name: null, cancel_reason: null, ...p });

describe('associations', () => {
  it('totaux hors opérations annulées', () => {
    const t = totals([e({ kind: 'cotisation', amount: 500 }), e({ kind: 'don', amount: 10000 }), e({ kind: 'depense', amount: 3000 }),
      e({ kind: 'depense', amount: 999, cancelled_at: '2026-12-11T00:00:00Z' })]);
    expect(t).toMatchObject({ entrees: 10500, depenses: 3000, solde: 7500, nombre: 3, annulees: 1 });
    expect(t.parType.depense).toBe(3000);
    expect(signed(e({ kind: 'depense', amount: 50 }))).toBe(-50);
  });
  it('droits du bureau', () => {
    expect(roleCan('tresorier', 'compta')).toBe(true);
    expect(roleCan('tresorier', 'registre')).toBe(false);
    expect(roleCan('secretaire', 'registre')).toBe(true);
    expect(roleCan('membre', 'compta')).toBe(false);
    expect(roleCan('president', 'bureau')).toBe(true);
    expect(roleCan(null, 'compta')).toBe(false);
  });
  it('export CSV horodaté, échappement', () => {
    const csv = entriesCsv([e({ label: 'Achat; "spécial"', kind: 'depense' })]);
    const [head, row] = csv.split('\r\n');
    expect(head?.startsWith('Référence;Date et heure')).toBe(true);
    expect(row).toContain('"Achat; ""spécial"""');
    expect(row).toContain('10/12/2026 11:00:00');
    expect(row).toContain('10/12/2026 11:05:00');
  });
  it('champ date et heure local', () => {
    expect(toLocalInput(new Date(2026, 11, 5, 9, 7))).toBe('2026-12-05T09:07');
  });
});
