// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { FONT_FILES } from '@shared/budgetDocs';
import { ageOn, sheetBanner, sheetFileName, watchSheetSvg, type SheetEntry } from './watchSheet';

const E: SheetEntry = {
  ref: 'SIG-0001', last_name: 'Exemple', first_name: 'Jean', birth_date: '1990-07-21', discord_id: '123456789012345678', aliases: ['Le Fantôme'],
  level: 'actif', level_label: 'Signalement actif', severity: 3, reason: 'Vols répétés dans le hall d’accueil <script>.', instructions: 'Ne pas laisser entrer. Prévenir le chef de poste.',
  status: 'actif', valid_until: '2027-03-01', created_at: '2026-12-01T10:00:00Z', validated_at: '2026-12-02T10:00:00Z',
  details: { taille: '1 m 82', corpulence: 'Athlétique', cheveux: 'Bruns, courts', yeux: 'Marron', signes: 'Tatouage de dragon sur l’avant-bras gauche', tenue: 'Veste en cuir noire',
    vehicule: 'Berline grise', secteurs: 'Gare, parvis', conduite: 'Ne pas intervenir seul.', contact: 'Poste central de sécurité', arme: true, fuite: true, sexe: 'Homme' },
};

describe('fiche de signalement', () => {
  it('bandeau selon état et niveau', () => {
    expect(sheetBanner(E).label).toBe('SIGNALEMENT ACTIF');
    expect(sheetBanner({ ...E, severity: 4 }).label).toBe('ALERTE PRIORITAIRE');
    expect(sheetBanner({ ...E, status: 'a_valider' }).label).toBe('NON VALIDÉ');
    expect(sheetBanner({ ...E, status: 'leve' }).label).toBe('SIGNALEMENT LEVÉ');
  });
  it('contenu échappé, consignes, dangers', () => {
    const s = watchSheetSvg(E, { issuedAt: '2026-12-21T10:00:00Z', issuedBy: 'Agent Test' });
    expect(s).toContain('SIGNALEMENT ACTIF'); expect(s).toContain('EXEMPLE'); expect(s).toContain('CONSIGNES · CONDUITE À TENIR');
    expect(s).toContain('SUSCEPTIBLE D’ÊTRE ARMÉ'); expect(s).toContain('&lt;script&gt;'); expect(s).not.toContain('<script>');
    expect(s).toContain('PAS DE PHOTO'); expect(s).toContain('(36 ans)');
    expect(ageOn('2000-12-22', new Date('2026-12-21T12:00:00Z'))).toBe(25);
    expect(sheetFileName(E, 'pdf')).toBe('Fiche-SIG-0001-Exemple-Jean.pdf');
  });
  it('rendu PNG avec photo', async () => {
    await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm')).catch(() => undefined);
    const fontBuffers = FONT_FILES.map((f) => new Uint8Array(readFileSync(`public/fonts/${f}`)));
    const photo = process.env.SHEET_PHOTO ? `data:image/jpeg;base64,${readFileSync(process.env.SHEET_PHOTO).toString('base64')}` : null;
    const png = new Resvg(watchSheetSvg(E, { photo, issuedAt: '2026-12-21T10:00:00Z' }), { font: { fontBuffers, defaultFontFamily: 'Inter', loadSystemFonts: false } }).render().asPng();
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    if (process.env.SHEET_OUT) writeFileSync(process.env.SHEET_OUT, png);
  });
});
