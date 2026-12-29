import { applyValues, compare, defaultClasse, lineKey, nameKey, parseDate, parseMontant, parseReleve } from './releve';

const MD = `| Date             | Sens   | Source | Catégorie | Libellé | Contrepartie | Montant | Pris en compte |
| ---------------- | ------ | ------ | --------- | ------- | ------------ | ------- | -------------- |
| 13/12/2026 22:24 | Sortie | Banque | Retrait   |         |              | -204000 | Oui |
| 13/12/2026 22:24 | Entrée | Banque | Virement  | Facture — Garage | Client A | 240000 | Oui |
| 13/12/2026 21:36 | Sortie | Banque | Retrait   | Sac d'impôts scellé | | -57813 | Oui |
| 12/12/2026 20:56 | Entrée | Banque | Compensation réduction donateur — Garage | | | 37600 | Oui |
| Date             | Sens   | Source | Catégorie | Libellé | Contrepartie | Montant | Pris en compte |
| 12/12/2026 17:20 | Sortie | Banque | Virement  | Paie productivité | Hugo DELPORTE | -120000 | Oui |
| 12/12/2026 17:19 | Sortie | Banque | Virement  | Paie productivité | Anna  Bellamy | -120000 | Oui |
| 10/12/2026 17:19 | Sortie | Banque | Achat     | Pièces | Fournisseur | -5000 | Non |
| 6/12/2026 23:00  | Entrée | Banque | Virement  | Facture — Garage | Client B | 1000 | Oui |`;

describe('relevé bancaire collé', () => {
  it('montants et dates', () => {
    expect(parseMontant('-1 234,50 €')).toBe(-1234.5);
    expect(parseMontant('1.234.567')).toBe(1234567);
    expect(parseMontant('(500)')).toBe(-500);
    expect(parseMontant('abc')).toBeNaN();
    expect(parseDate('9/12/2026 01:44')).toEqual({ date: '2026-12-09', heure: '01:44' });
    expect(parseDate('2026-12-13')).toEqual({ date: '2026-12-13', heure: '' });
    expect(parseDate('46004').date).toBe('2025-12-13');
  });

  it('tableau Markdown : en-têtes répétés ignorés, colonnes reconnues', () => {
    const { lignes, ignorees } = parseReleve(MD);
    expect(lignes).toHaveLength(8);
    expect(ignorees).toBe(0);
    expect(lignes[1]).toMatchObject({ date: '2026-12-13', sens: 'entree', montant: 240000, contrepartie: 'Client A', groupe: 'Entrée · Virement · Facture — Garage' });
    expect(lignes[6]!.prisEnCompte).toBe(false);
  });

  it('collage Excel (tabulations, colonnes Débit/Crédit, sans sens)', () => {
    const { lignes } = parseReleve('Date\tLibellé\tDébit\tCrédit\n13/12/2026\tVente\t\t1 500\n13/12/2026\tAchat\t200\t');
    expect(lignes.map((l) => [l.sens, l.montant])).toEqual([['entree', 1500], ['sortie', -200]]);
  });

  it('classement proposé', () => {
    expect(defaultClasse({ sens: 'entree', categorie: 'Virement', libelle: 'Facture' })).toBe('ca');
    expect(defaultClasse({ sens: 'sortie', categorie: 'Virement', libelle: 'Paie productivité' })).toBe('salaires');
    expect(defaultClasse({ sens: 'sortie', categorie: 'Retrait', libelle: "Sac d'impôts scellé" })).toBe('impots');
    expect(defaultClasse({ sens: 'sortie', categorie: 'Retrait', libelle: '' })).toBe('retrait');
    expect(defaultClasse({ sens: 'sortie', categorie: 'Achat', libelle: 'Pièces' })).toBe('charges');
  });

  it('comparaison sur la semaine : totaux, hors période, salariés', () => {
    const { lignes } = parseReleve(MD);
    const c = compare(lignes, { debut: '2026-12-07', fin: '2026-12-13' }, { 'Sortie · Retrait': 'charges' },
      [{ nom: 'DELPORTE Hugo', salaire: 240000 }, { nom: 'MORETTI Enzo', salaire: 1000 }]);
    expect(c.totaux).toMatchObject({ ca: 277600, charges: 204000, salaires: 240000, impots: 57813 });
    expect(c.horsPeriode).toHaveLength(1);
    expect(c.nonPrises).toHaveLength(1);
    expect(c.salaries).toEqual([
      { nom: 'DELPORTE Hugo', declare: 240000, verse: 120000, lignes: 1 },
      { nom: 'MORETTI Enzo', declare: 1000, verse: 0, lignes: 0 },
      { nom: 'Anna Bellamy', declare: null, verse: 120000, lignes: 1 },
    ]);
    expect(nameKey('DELPORTE  Hugo')).toBe(nameKey('Hugo Delporte'));
  });
});

describe('applyValues', () => {
  it('reprend CA, charges et salariés payés du relevé', () => {
    const cmp = {
      dansPeriode: [], horsPeriode: [], nonPrises: [], groupes: [],
      totaux: { ca: 350000, charges: 180000, salaires: 200000, retrait: 0, impots: 20000, don: 0, ignore: 0 },
      salaries: [
        { nom: 'Alice MARTIN', declare: 90000, verse: 90000, lignes: 1 },
        { nom: 'Bob DURAND', declare: 60000, verse: 0, lignes: 0 },
        { nom: 'Charlie NOIR', declare: null, verse: 40000, lignes: 1 },
      ],
    };
    const v = applyValues(cmp, '2026-12-07', '2026-12-13');
    expect(v.ca).toBe(350000);
    expect(v.charges).toBe(180000);
    expect(v.salaries).toEqual([
      { nom: 'Alice MARTIN', salaire: 90000 }, { nom: 'Charlie NOIR', salaire: 40000 },
      { nom: '(paies sans bénéficiaire)', salaire: 70000 },
    ]);
    expect(v.note).toContain('du 07/12/2026 au 13/12/2026');
    expect(applyValues({ ...cmp, totaux: { ...cmp.totaux, charges: -5 } }, null, null).charges).toBe(0);
  });
});

describe('dons', () => {
  const texte = [
    '27/12/2026 14:55\tEntrée\tBanque\tFacture reçue (cash) — XPL\t\t\t303721\tOui',
    '25/12/2026 18:22\tEntrée\tBanque\tFacture reçue (cash) — XPL\t\t\t12500\tOui',
    '24/12/2026 10:00\tEntrée\tBanque\tDépôt\tDon de Jean\t\t5000\tOui',
  ].join('\n');
  const semaine = { debut: '2026-12-21', fin: '2026-12-27' };
  it('un libellé « don » est classé en don, compté nulle part', () => {
    const { lignes } = parseReleve(texte);
    const c = compare(lignes, semaine, {}, []);
    expect(c.totaux.ca).toBe(303721 + 12500);
    expect(c.totaux.don).toBe(5000);
  });
  it('une ligne peut être classée à part au milieu de son groupe', () => {
    const { lignes } = parseReleve(texte);
    const don = lignes.find((l) => l.montant === 303721)!;
    const c = compare(lignes, semaine, { [lineKey(don)]: 'don' }, []);
    expect(c.totaux.ca).toBe(12500);
    expect(c.totaux.don).toBe(303721 + 5000);
    expect(c.groupes.find((g) => g.groupe === don.groupe)!.classe).toBe('ca');
  });
});
