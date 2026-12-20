import { describe, expect, it } from 'vitest';
import { describeAutre, slugify, validateAutres, validateParams, type AutreImpot, type TaxParams } from './rules';

const base: AutreImpot = { id: 'tca', nom: 'Taxe sur le CA', actif: true, assiette: 'ca', calcul: 'taux', taux: 2 };

describe('autres impôts', () => {
  it('identifiant lisible et unique', () => {
    expect(slugify('Taxe sur l’alcool')).toBe('taxe-sur-l-alcool');
    expect(slugify('Taxe', ['taxe', 'taxe-2'])).toBe('taxe-3');
    expect(slugify('!!!')).toBe('impot');
  });
  it('explication en clair', () => {
    expect(describeAutre(base)).toBe('2 % du chiffre d’affaires');
    expect(describeAutre({ ...base, assiette: 'salarie', calcul: 'forfait', montant: 100 })).toBe('100 € par salarié payé');
    expect(describeAutre({ ...base, assiette: 'aucune', calcul: 'forfait', montant: 500, exonerable: true })).toBe('500 € par semaine d’activité · exonération de démarrage appliquée');
    expect(describeAutre({ ...base, seuil: 50000 })).toContain('à partir de 50');
  });
  it('validation alignée sur le serveur', () => {
    expect(validateAutres([base])).toEqual([]);
    expect(validateAutres([base, { ...base, nom: 'Autre' }])[0]).toContain('double');
    expect(validateAutres([{ ...base, assiette: 'aucune' }])[0]).toContain('forfaitaire');
    expect(validateAutres([{ ...base, taux: 120 }])[0]).toContain('taux');
    expect(validateAutres([{ ...base, nom: 'A' }])[0]).toContain('nom');
    expect(validateAutres([{ ...base, calcul: 'bareme', bareme: [{ taux: 5, jusqua: 100, libelle: '' }] }])[0]).toContain('illimitée');
    const p = { baremeIS: [{ taux: 0, jusqua: null, libelle: '' }], baremeCot: [{ taux: 0, jusqua: null, libelle: '' }], baremeCotBase: 'individuel',
      majoration: 10, delaiJours: 2, exoActive: false, exoIS: 0, exoCot: 0, exoPeriodes: 1, exoDegressif: false, autresImpots: [{ ...base, taux: -1 }] } as TaxParams;
    expect(validateParams(p).some((e) => e.includes('Taxe sur le CA'))).toBe(true);
  });
});
