// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { buildArretePdf, DEFAULT_SIGNATURE, qrMatrix, type ArreteAssets } from './arretePdf';
import { longDate, parseDispositif, parseVisas, visaRuns } from './arreteText';

const read = (p: string) => new Uint8Array(readFileSync(`public/${p}`));
const assets: ArreteAssets = {
  cadre: read('modeles/arrete/cadre.jpg'), logoPrefecture: read('modeles/arrete/logo-prefecture.jpg'), logoRepublique: read('modeles/arrete/logo-republique.jpg'),
  sans: read('fonts/PrefSans-Regular.ttf'), sansBold: read('fonts/PrefSans-Bold.ttf'), serif: read('fonts/PrefSerif-Regular.ttf'), serifBold: read('fonts/PrefSerif-Bold.ttf'),
};

export const SAMPLE = {
  numero: '2026-00006',
  portant: 'Portant renforcement exceptionnel des mesures de sécurité, de prévention des atteintes à l’ordre public et de protection des représentants de l’État et des institutions publiques sur le territoire de Paris',
  visas: `VU le Code général des collectivités territoriales, notamment ses articles L. 2512-13, L. 2512-14 et L. 2215-1 ;
VU le Code de la sécurité intérieure, notamment ses articles L. 211-1, L. 211-3, L. 211-4 et L. 226-1 ;
VU le Code de procédure pénale, notamment ses articles 78-2 et suivants relatifs aux contrôles d'identité ;
CONSIDÉRANT la diffusion récente sur les réseaux sociaux d'une vidéo comportant des menaces explicites de mort et d'exécution visant plusieurs hauts représentants de l'État, notamment des membres du corps préfectoral ;
CONSIDÉRANT que les circonstances actuelles justifient la mise en œuvre de mesures temporaires de sécurité renforcée, adaptées à la gravité de la menace, nécessaires et proportionnées, jusqu'au 15 novembre 2026 inclus ;
SUR proposition du Secrétaire Général de la Zone de Défense et de Sécurité de Paris;`,
  dispositif: `TITRE I — DISPOSITIONS GÉNÉRALES
ARTICLE 1 — Objet et durée d'application
Le présent arrêté institue un dispositif exceptionnel de renforcement des mesures de sécurité et de prévention des atteintes à l'ordre public sur le territoire de la commune de Paris.

Les dispositions du présent arrêté entrent en vigueur dès leur publication et demeurent applicables jusqu'au dimanche 15 novembre 2026 à 23 h 59.

ARTICLE 2 — Renforcement du dispositif de sécurité
Un dispositif renforcé de sécurité est mis en œuvre sur le territoire parisien.
Il porte notamment sur :
- La protection des bâtiments préfectoraux et institutionnels ;
- La sécurisation des lieux accueillant des représentants de l'État ;
- La protection des infrastructures et établissements publics sensibles.
Les services compétents adaptent leur dispositif en fonction de l'évaluation de la menace et des circonstances locales.

TITRE II — CONTRÔLES ET SÉCURISATION DES ESPACES PUBLICS
ARTICLE 3 — Contrôles d'identité et vérifications de sécurité
Des opérations renforcées de contrôle sont organisées aux abords des bâtiments institutionnels, des établissements publics sensibles et des lieux faisant l'objet d'une protection particulière. 🚨`,
  faitLe: '2026-11-09', signature: DEFAULT_SIGNATURE, signataire: 'Mathys MARQUINA',
};

describe('arrêté au modèle officiel', () => {
  it('visas : mot-clé en gras', () => {
    expect(visaRuns('VU le Code ;')).toEqual([{ text: 'VU', bold: true }, { text: ' le Code ;', bold: false }]);
    expect(visaRuns('SUR proposition du Secrétaire général ;')[0]).toEqual({ text: 'SUR proposition', bold: true });
    expect(visaRuns('CONSIDÉRANT que la situation…')[0]).toEqual({ text: 'CONSIDÉRANT', bold: true });
    expect(visaRuns('le texte normal')).toEqual([{ text: 'le texte normal', bold: false }]);
    expect(parseVisas('VU a\n\n  \nVU b')).toHaveLength(2);
  });
  it('dispositif : titres, articles, paragraphes, listes', () => {
    const b = parseDispositif(SAMPLE.dispositif);
    expect(b.map((x) => x.type).slice(0, 6)).toEqual(['titre', 'article', 'para', 'para', 'article', 'para']);
    expect(b.filter((x) => x.type === 'list')[0]).toMatchObject({ items: { length: 3 } });
    expect(parseDispositif('# Article 1\nTexte **gras**')[1]).toEqual({ type: 'para', gap: false, lines: [[{ text: 'Texte ', bold: false }, { text: 'gras', bold: true }]] });
  });
  it('code QR : matrice carrée avec repères de position', () => {
    const m = qrMatrix('https://prefecture-paris-gprp.github.io/citoyens/arretes/7f9c1d2e-0000-4000-8000-000000000000');
    expect(m.length).toBeGreaterThanOrEqual(25);
    expect(m.every((r) => r.length === m.length)).toBe(true);
    expect(m[0]!.slice(0, 7).every(Boolean)).toBe(true);
  });
  it('date longue', () => expect(longDate('2026-11-09')).toBe('09 Novembre 2026'));
  it('PDF : cadre sur chaque page, dispositif sur une nouvelle page', async () => {
    const bytes = await buildArretePdf({ ...SAMPLE, verifyUrl: 'https://prefecture-paris-gprp.github.io/citoyens/arretes/abc' }, assets);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(pdf.getTitle()).toContain('2026-00006');
    if (process.env.ARRETE_OUT) writeFileSync(process.env.ARRETE_OUT, bytes);
    const long = await buildArretePdf({ ...SAMPLE, numero: null, dispositif: Array.from({ length: 30 }, (_, i) => `ARTICLE ${i + 1} — Titre\n${'Texte du paragraphe. '.repeat(30)}`).join('\n\n') }, assets);
    expect((await PDFDocument.load(long)).getPageCount()).toBeGreaterThan(4);
    if (process.env.ARRETE_OUT) writeFileSync(process.env.ARRETE_OUT.replace('.pdf', '-long.pdf'), long);
  });
});

describe('édition par blocs', () => {
  it('visas : aller-retour', async () => {
    const { parseVisaItems, visasText } = await import('./arreteText');
    const items = parseVisaItems(SAMPLE.visas);
    expect(items.map((v) => v.kind)).toEqual(['VU', 'VU', 'VU', 'CONSIDÉRANT', 'CONSIDÉRANT', 'SUR proposition']);
    expect(visasText(items)).toBe(SAMPLE.visas);
    expect(visasText([{ kind: 'VU', text: '' }, { kind: '', text: 'libre' }])).toBe('libre');
  });
  it('dispositif : numérotation automatique et aller-retour', async () => {
    const { parseSections, sectionsText } = await import('./arreteText');
    const s = parseSections(SAMPLE.dispositif);
    expect(s.map((x) => x.type)).toEqual(['titre', 'article', 'article', 'titre', 'article']);
    expect(s[0]).toEqual({ type: 'titre', title: 'DISPOSITIONS GÉNÉRALES' });
    expect(sectionsText(s)).toBe(SAMPLE.dispositif.replace(/ 🚨$/, ' 🚨'));
    // Suppression d'un article : renumérotation
    const t = sectionsText(s.filter((_, i) => i !== 1));
    expect(t).toMatch(/^TITRE I — DISPOSITIONS GÉNÉRALES\nARTICLE 1 — Renforcement/);
    expect(t).toContain('TITRE II — CONTRÔLES');
    expect(t).toContain('ARTICLE 2 — Contrôles');
    expect(parseSections('Préambule\n\nArticle 1er : Objet\nTexte')).toEqual([{ type: 'texte', content: 'Préambule' }, { type: 'article', title: 'Objet', content: 'Texte' }]);
    expect(parseSections('Article L. 211-3 du code')).toEqual([{ type: 'texte', content: 'Article L. 211-3 du code' }]);
  });
});
