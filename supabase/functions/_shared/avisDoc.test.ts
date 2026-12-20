// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { FONT_FILES } from './budgetDocs';
import { avisPath, avisSvg, SAMPLE_AVIS } from './avisDoc';

const heightOf = (svg: string) => Number(/height="(\d+(?:\.\d+)?)"/.exec(svg)![1]);

describe('avis d’imposition', () => {
  it('contenu, tampon selon le statut', () => {
    const s = avisSvg(SAMPLE_AVIS);
    expect(s).toContain('AVIS D’IMPOSITION'); expect(s).toContain('À PAYER'); expect(s).toContain('22 099 €'); expect(s).toContain('Taxi G7');
    expect(s).toContain('Cotisations · John Garcia (salaire 60 908 €)'); expect(s).toContain('Impôt · de 20 000 € à 100 000 € à 17 %');
    expect(s).toContain('Impôt sur le bénéfice (14,26 % effectif)'); expect(s).toContain('au plus tard le dimanche'); expect(s).toContain('29/11/2026 à 23:59 (heure de Paris)');
    const paid = avisSvg({ ...SAMPLE_AVIS, status: 'payee', paid_at: '2026-11-25T10:00:00Z' });
    expect(paid).toContain('PAYÉ'); expect(paid).not.toContain('À PAYER'); expect(paid).toContain('Réglé le 25/11/2026');
    expect(avisPath('c1', 'BI-1', 'payee')).toBe('c1/avis/BI-1-payee.png');
  });
  it('la hauteur suit le nombre de salariés ; noms échappés', () => {
    const d = SAMPLE_AVIS.snapshot.declaration!;
    const many = { ...SAMPLE_AVIS, snapshot: { ...SAMPLE_AVIS.snapshot, declaration: { ...d, detail: { ...d.detail, salaries: Array.from({ length: 30 }, (_, i) => ({ nom: `Salarié <${i}>`, salaire: 1000, cotisation: 0 })) } } } };
    const s = avisSvg(many);
    expect(heightOf(s)).toBeGreaterThan(heightOf(avisSvg(SAMPLE_AVIS)) + 23 * 52 - 1);
    expect(s).toContain('Salarié &lt;29&gt;');
    const masse = { ...SAMPLE_AVIS, snapshot: { ...SAMPLE_AVIS.snapshot, declaration: { ...d, detail: { ...d.detail, cotBase: 'masse', cot: [{ de: 0, a: null, taux: 5, montant: 6959 }] } } } };
    expect(avisSvg(masse)).toContain('Cotisations · à 5 %');
  });
  it('autres impôts et leur exonération', () => {
    const d = SAMPLE_AVIS.snapshot.declaration!;
    const s = avisSvg({ ...SAMPLE_AVIS, snapshot: { ...SAMPLE_AVIS.snapshot, declaration: { ...d,
      detail: { ...d.detail, autres: [{ id: 'tca', nom: 'Taxe sur le CA', assiette: 'ca', calcul: 'taux', taux: 2, base: 100000, brut: 2000, montant: 1000 }] },
      exoneration: { rang: 1, sur: 3, tauxIS: 50, tauxCot: 0, montantIS: 10, montantCot: 0, montantAutres: 1000 } } } });
    expect(s).toContain('Taxe sur le CA (2 % de 100 000 €)'); expect(s).toContain('Exonération de démarrage sur les autres impôts');
  });
  it('autres sommes à régler et total', () => {
    const aRegler = { impot: 22099, autresTotal: 8000, total: 30099,
      autres: [{ type: 'echeance' as const, label: 'Échéancier du bulletin BI-1, versement 2', amount: 5000 }, { type: 'somme' as const, label: 'Redevance', amount: 3000 }] };
    const s = avisSvg({ ...SAMPLE_AVIS, snapshot: { ...SAMPLE_AVIS.snapshot, aRegler } });
    expect(s).toContain('Autres sommes à régler avec ce bulletin'); expect(s).toContain('Montant total à régler');
    expect(s).toContain('30 099'); expect(s).toContain('versement 2');
    const paid = avisSvg({ ...SAMPLE_AVIS, status: 'payee', paid_at: '2026-11-25T10:00:00Z', snapshot: { ...SAMPLE_AVIS.snapshot, aRegler } });
    expect(paid).not.toContain('Montant total à régler'); expect(paid).toContain('suivies séparément');
  });
  it('rendu PNG', async () => {
    await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm'));
    const fontBuffers = FONT_FILES.map((f) => new Uint8Array(readFileSync(`public/fonts/${f}`)));
    const png = new Resvg(avisSvg(SAMPLE_AVIS), { font: { fontBuffers, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    if (process.env.AVIS_OUT) writeFileSync(process.env.AVIS_OUT, png);
  });
});

describe('rappel de déclaration', () => {
  it('contenu et rendu', async () => {
    const { rappelSvg, SAMPLE_RAPPEL } = await import('./avisDoc');
    const s = rappelSvg(SAMPLE_RAPPEL);
    expect(s).toContain('RAPPEL DE DÉCLARATION'); expect(s).toContain('À DÉCLARER'); expect(s).toContain('02/12/2026 à 23h59');
    expect(s).toContain('Semaine 48'); expect(s).toContain('10 %'); expect(s).toContain('Taxi G7');
    expect(rappelSvg({ ...SAMPLE_RAPPEL, majorationPct: 0, lastPeriod: null, company: 'A <b>' })).toContain('A &lt;b&gt;');
    await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm')).catch(() => undefined);
    const fontBuffers = FONT_FILES.map((f) => new Uint8Array(readFileSync(`public/fonts/${f}`)));
    const png = new Resvg(s, { font: { fontBuffers, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
    if (process.env.RAPPEL_OUT) writeFileSync(process.env.RAPPEL_OUT, png);
  });
});

describe('avis de retard', () => {
  it('majoration automatique', async () => {
    const { rappelSvg, SAMPLE_RETARD } = await import('./avisDoc');
    const s = rappelSvg(SAMPLE_RETARD);
    expect(s).toContain('DÉCLARATION EN RETARD'); expect(s).toContain('MAJORATION'); expect(s).toContain('+ 10 %');
    expect(s).toContain('majoration automatique'); expect(s).not.toContain('À DÉCLARER');
    expect(rappelSvg({ ...SAMPLE_RETARD, majorationPct: 0 })).toContain('signalée comme manquante');
    await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm')).catch(() => undefined);
    const fontBuffers = FONT_FILES.map((f) => new Uint8Array(readFileSync(`public/fonts/${f}`)));
    const png = new Resvg(s, { font: { fontBuffers, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
    if (process.env.RETARD_OUT) writeFileSync(process.env.RETARD_OUT, png);
  });
});

describe('relance et mise en demeure', () => {
  it('relance puis mise en demeure', async () => {
    const { rappelSvg, SAMPLE_RELANCE, SAMPLE_DEMEURE } = await import('./avisDoc');
    const r = rappelSvg(SAMPLE_RELANCE);
    expect(r).toContain('RELANCE'); expect(r).toContain('mise en demeure vous sera adressée'); expect(r).not.toContain('MISE EN DEMEURE');
    const d = rappelSvg(SAMPLE_DEMEURE);
    expect(d).toContain('MISE EN DEMEURE'); expect(d).toContain('taxation d’office'); expect(d).toContain('40 %'); expect(d).toContain('Semaines non déposées'); expect(d).toContain('Semaine 48, Semaine 49');
    expect(rappelSvg({ ...SAMPLE_DEMEURE, officePct: null, regularisationAt: null })).toContain('sans délai');
  });
});
