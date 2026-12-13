// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { buildOfficialPdf, type ArreteAssets } from '@/features/citizen/arretePdf';
import { emptyContent, fileBase, officialOf, withDefaults } from './aiDoc';

const read = (p: string) => new Uint8Array(readFileSync(`public/${p}`));
const assets: ArreteAssets = {
  cadre: read('modeles/arrete/cadre.jpg'), logoPrefecture: read('modeles/arrete/logo-prefecture.jpg'), logoRepublique: read('modeles/arrete/logo-republique.jpg'),
  sans: read('fonts/PrefSans-Regular.ttf'), sansBold: read('fonts/PrefSans-Bold.ttf'), serif: read('fonts/PrefSerif-Regular.ttf'), serifBold: read('fonts/PrefSerif-Bold.ttf'),
};

const NOTE = {
  ...emptyContent('2026-12-13', 'Jean DUPONT'),
  intitule: 'NOTE DE SERVICE', numero: '2026-012', objet: 'Port de la tenue réglementaire',
  meta: [{ label: 'Destinataires', value: 'Ensemble des agents de la Préfecture' }, { label: 'Émetteur', value: 'Direction de cabinet' }],
  corps: '# Rappel\nLe port de la tenue réglementaire est **obligatoire** pendant le service.\n\n# Exceptions\n- missions en civil autorisées ;\n- formations.',
  signature: 'Le directeur de cabinet,',
};

describe('documents rédigés avec l’IA', () => {
  it('gabarit : intitulé numéroté, lieu et date, sans filigrane', () => {
    const o = officialOf(NOTE);
    expect(o.intitule).toBe('NOTE DE SERVICE n°2026-012');
    expect(o.lieuDate).toBe('Fait à Paris, le 13 Décembre 2026.');
    expect(o.autorite).toBeNull();
    expect(o.formule).toBeNull();
    expect(o.watermark).toBeNull();
    expect(officialOf({ ...NOTE, faitA: '' }).lieuDate).toBeNull();
    expect(fileBase(NOTE)).toBe('Note-de-service-2026-012');
  });
  it('contenu incomplet complété', () => {
    const c = withDefaults({ corps: 'x', meta: [{ label: 'A', value: 'B' }, null as never] }, '2026-12-13');
    expect(c.meta).toEqual([{ label: 'A', value: 'B' }]);
    expect(c.faitA).toBe('Paris');
  });
  it('PDF au modèle officiel, une page pour une note courte', async () => {
    const bytes = await buildOfficialPdf(officialOf(NOTE), assets);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toContain('NOTE DE SERVICE');
    if (process.env.DOC_OUT) writeFileSync(process.env.DOC_OUT, bytes);
  });
});
