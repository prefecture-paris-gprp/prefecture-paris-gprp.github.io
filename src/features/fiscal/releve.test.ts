import { applyValues, compare, defaultClasse, nameKey, parseDate, parseMontant, parseReleve, salairesLeDeNote, joursDePaie, datePaieProposee } from './releve';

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
      dansPeriode: [], horsPeriode: [], nonPrises: [], salairesHorsSemaine: [], groupes: [],
      totaux: { ca: 350000, charges: 180000, salaires: 200000, retrait: 0, impots: 20000, ignore: 0 },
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
  it('date de versement des salaires : semaine même ou semaine suivante', () => {
    const { lignes } = parseReleve([
      'Date\tCatégorie\tContrepartie\tMontant',
      '08/12/2026\tPaie\tHugo DELPORTE\t-5000',
      '15/12/2026\tPaie\tHugo DELPORTE\t-5200',
      '15/12/2026\tPaie\tLéa MARTIN\t-3000',
      '15/12/2026\tVente\t\t9000',
      '10/12/2026\tVente\t\t4000',
    ].join('\n'));
    const week = { debut: '2026-12-07', fin: '2026-12-13' };
    const meme = compare(lignes, week, {}, []);
    expect(meme.totaux.salaires).toBe(5000);
    expect(meme.salairesHorsSemaine).toEqual([]);
    const apres = compare(lignes, week, {}, [{ nom: 'Léa Martin', salaire: 3000 }], '2026-12-15');
    expect(apres.totaux.salaires).toBe(8200);  // paies du 15 seulement ; celle du 08 (semaine précédente) écartée
    expect(apres.totaux.ca).toBe(4000);  // le reste suit la semaine déclarée
    expect(apres.salairesHorsSemaine).toHaveLength(2);
    expect(apres.salaries.find((s) => s.nom === 'Léa Martin')?.verse).toBe(3000);
    expect(compare(lignes, week, {}, [], '2026-12-30').totaux.salaires).toBe(5000);  // date hors limite : ignorée
    const v = applyValues(apres, week.debut, week.fin, 'declaration', '2026-12-15');
    expect(v.note).toContain('Salaires versés le 15/12/2026.');
    expect(salairesLeDeNote(v.note)).toBe('2026-12-15');
    expect(salairesLeDeNote('rien')).toBeNull();
  });
  it('jours de paie trouvés dans le relevé ; date proposée seulement s’il n’y en a qu’un', () => {
    const { lignes } = parseReleve([
      'Date\tCatégorie\tContrepartie\tMontant',
      '08/12/2026\tPaie\tHugo DELPORTE\t-5000',
      '15/12/2026\tPaie\tHugo DELPORTE\t-5200',
      '15/12/2026\tPaie\tLéa MARTIN\t-3000',
      '01/12/2026\tPaie\tLéa MARTIN\t-2000',
      '15/12/2026\tVente\t\t9000',
    ].join('\n'));
    const week = { debut: '2026-12-07', fin: '2026-12-13' };
    const j = joursDePaie(lignes, week, {});
    expect(j).toEqual([{ date: '2026-12-08', nombre: 1, total: 5000 }, { date: '2026-12-15', nombre: 2, total: 8200 }]);
    expect(datePaieProposee(j)).toBeNull();
    expect(datePaieProposee([j[1]!])).toBe('2026-12-15');
  });
});
