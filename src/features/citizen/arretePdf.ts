// Composition PDF de l'arrêté au modèle officiel (voir arreteText.ts pour la syntaxe).
import { PDFDocument, rgb, degrees, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import qrcode from 'qrcode-generator';
import { DEFAULT_SIGNATURE, longDate, parseDispositif, parseVisas, runs, type ArreteDoc, type Run } from './arreteText';

export { DEFAULT_SIGNATURE };
export interface ArreteAssets {
  cadre: Uint8Array; logoPrefecture: Uint8Array; logoRepublique: Uint8Array;
  sans: Uint8Array; sansBold: Uint8Array; serif: Uint8Array; serifBold: Uint8Array;
}

// -----------------------------------------------------------------------------
// Composition
// -----------------------------------------------------------------------------
const CM = 72 / 2.54;
const W = 21 * CM; const H = 29.7 * CM;
const LEFT = 1.372 * CM; const WIDTH = 18.256 * CM;
const TOP = 5.35 * CM; const BOTTOM = 28.1 * CM;
const BODY = 10; const LEAD = 12.2; const PARA = 14;
const BLACK = rgb(0, 0, 0);

interface Fonts { sans: PDFFont; sansBold: PDFFont; serif: PDFFont; serifBold: PDFFont }
interface Word { text: string; font: PDFFont; size: number; w: number; space: boolean }

/** Caractères absents des polices remplacés (pas de carré vide dans le PDF). */
function cleaner(fonts: Fonts) {
  const sets = new Map<PDFFont, Set<number>>();
  for (const f of Object.values(fonts)) sets.set(f, new Set(f.getCharacterSet()));
  return (s: string, f: PDFFont) => {
    const set = sets.get(f)!;
    return Array.from(s.normalize('NFC').replace(/[\u2028\u2029\u00ad]/g, '').replace(/[\u2009\u202f]/g, '\u00a0'))
      .map((ch) => (set.has(ch.codePointAt(0)!) ? ch : ch === '\u00a0' ? ' ' : ch === '\u2019' ? "'" : ch.codePointAt(0)! > 0x2bff ? '' : '?')).join('');
  };
}

class Composer {
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  constructor(private pdf: PDFDocument, private f: Fonts, private img: { cadre: PDFImage; pp: PDFImage; rf: PDFImage },
    private clean: (s: string, f: PDFFont) => string, private watermark: { text: string; color: [number, number, number] } | null) {}

  newPage() {
    this.page = this.pdf.addPage([W, H]);
    this.pages.push(this.page);
    this.page.drawImage(this.img.cadre, { x: 0, y: 0, width: W, height: H });
    this.page.drawImage(this.img.pp, { x: 1.27 * CM, y: H - (0.82 + 3.929) * CM, width: 6.101 * CM, height: 3.929 * CM });
    this.page.drawImage(this.img.rf, { x: 7.362 * CM, y: H - (0.82 + 4.179) * CM, width: 6.276 * CM, height: 4.179 * CM });
    if (this.watermark) {
      const [r, g, b] = this.watermark.color;
      const size = 96; const font = this.f.sansBold; const t = this.clean(this.watermark.text, font);
      const w = font.widthOfTextAtSize(t, size);
      const a = Math.PI / 4.6;
      this.page.drawText(t, { x: W / 2 - (w / 2) * Math.cos(a) + (size / 3) * Math.sin(a), y: H / 2 - (w / 2) * Math.sin(a) - (size / 3) * Math.cos(a),
        size, font, color: rgb(r, g, b), opacity: 0.13, rotate: degrees((a * 180) / Math.PI) });
    }
    this.y = TOP;
  }
  room(h: number) { if (this.y + h > BOTTOM) this.newPage(); }
  space(h: number) { if (this.y > TOP + 0.1) this.y += h; }

  words(rs: Run[], size: number, regular: PDFFont, bold: PDFFont): Word[] {
    const out: Word[] = [];
    for (const r of rs) {
      const font = r.bold ? bold : regular;
      const parts = this.clean(r.text, font).split(/( +)/);
      for (const p of parts) {
        if (!p) continue;
        if (/^ +$/.test(p)) { if (out.length) out[out.length - 1]!.space = true; continue; }
        out.push({ text: p, font, size, w: font.widthOfTextAtSize(p, size), space: false });
      }
    }
    return out;
  }

  /** Découpe en lignes (mot trop long coupé). */
  wrap(ws: Word[], width: number): Word[][] {
    const lines: Word[][] = []; let cur: Word[] = []; let w = 0;
    const sp = (x: Word) => x.font.widthOfTextAtSize(' ', x.size);
    for (const word of ws) {
      const add = (cur.length && cur[cur.length - 1]!.space ? sp(cur[cur.length - 1]!) : 0) + word.w;
      if (cur.length && w + add > width) { lines.push(cur); cur = []; w = 0; }
      if (!cur.length && word.w > width) {
        let s = '';
        for (const ch of Array.from(word.text)) {
          if (s && word.font.widthOfTextAtSize(s + ch, word.size) > width) { lines.push([{ ...word, text: s, w: word.font.widthOfTextAtSize(s, word.size), space: false }]); s = ''; }
          s += ch;
        }
        cur = [{ ...word, text: s, w: word.font.widthOfTextAtSize(s, word.size) }]; w = cur[0]!.w; continue;
      }
      w += cur.length ? add : word.w;
      cur.push(word);
    }
    if (cur.length) lines.push(cur);
    return lines;
  }

  drawLine(line: Word[], x: number, width: number, align: 'left' | 'center' | 'right' | 'justify', lead: number) {
    const sp = (wd: Word) => wd.font.widthOfTextAtSize(' ', wd.size);
    const natural = line.reduce((s, wd, i) => s + wd.w + (i < line.length - 1 && wd.space ? sp(wd) : 0), 0);
    const gaps = line.slice(0, -1).filter((wd) => wd.space).length;
    let extra = 0; let cx = x;
    if (align === 'center') cx = x + (width - natural) / 2;
    else if (align === 'right') cx = x + width - natural;
    else if (align === 'justify' && gaps > 0) extra = (width - natural) / gaps;
    const size = Math.max(...line.map((wd) => wd.size));
    const base = H - (this.y + size * 0.95);
    line.forEach((wd, i) => {
      this.page.drawText(wd.text, { x: cx, y: base, size: wd.size, font: wd.font, color: BLACK });
      cx += wd.w + (i < line.length - 1 && wd.space ? sp(wd) + extra : 0);
    });
    this.y += lead;
  }

  /** Paragraphe : lignes coupées, justifié (sauf dernière ligne). */
  para(rs: Run[], opts: { size?: number; lead?: number; regular?: PDFFont; bold?: PDFFont; align?: 'left' | 'center' | 'right' | 'justify'; indent?: number } = {}) {
    const size = opts.size ?? BODY; const lead = opts.lead ?? LEAD; const x = LEFT + (opts.indent ?? 0); const width = WIDTH - (opts.indent ?? 0);
    const lines = this.wrap(this.words(rs, size, opts.regular ?? this.f.sans, opts.bold ?? this.f.sansBold), width);
    lines.forEach((l, i) => {
      this.room(lead);
      const align = opts.align ?? 'justify';
      this.drawLine(l, x, width, align === 'justify' && i === lines.length - 1 ? 'left' : align, lead);
    });
    return lines.length;
  }
  lineCount(rs: Run[], size: number, indent = 0) {
    return this.wrap(this.words(rs, size, this.f.sans, this.f.sansBold), WIDTH - indent).length;
  }
}

/** Document officiel au modèle de la Préfecture (cadre tricolore, logos).
 *  L'arrêté en est une configuration ; les autres documents (note de service,
 *  convocation, attestation…) adaptent l'intitulé, l'en-tête et les formules. */
export interface OfficialDoc {
  title: string;                                   // métadonnées du PDF
  entete?: string;                                 // « PRÉFECTURE DE PARIS »
  intitule: string;                                // « ARRÊTÉ n°… », « NOTE DE SERVICE »
  objet: string;                                   // centré, en capitales (vide = absent)
  meta?: { label: string; value: string }[];       // « Destinataires : … », « Objet : … »
  autorite?: string | null;                        // « Le Préfet de police, »
  preambule?: string;                              // visas / considérants (une ligne par paragraphe)
  formule?: string | null;                         // « ARRÊTE : », « DÉCIDE : »
  sautDePage?: boolean;                            // corps sur une nouvelle page
  corps: string;                                   // syntaxe du dispositif (titres, articles, listes, **gras**)
  lieuDate?: string | null;                        // « Fait à Paris, le 09 Novembre 2026. »
  signature: string;                               // lignes au-dessus du nom
  signataire: string;
  watermark?: { text: string; color: [number, number, number] } | null;
  verifyUrl?: string | null;
}

export async function buildArretePdf(doc: ArreteDoc, a: ArreteAssets): Promise<Uint8Array> {
  const projet = !doc.numero;
  return buildOfficialPdf({
    title: `Arrêté n°${doc.numero ?? 'projet'} ${doc.portant}`,
    intitule: `ARRÊTÉ n°${doc.numero ?? '(attribué à la publication)'}`,
    objet: doc.portant, autorite: 'Le Préfet de police,', preambule: doc.visas,
    formule: 'ARRÊTE :', sautDePage: true, corps: doc.dispositif,
    lieuDate: `Fait à Paris, le ${longDate(doc.faitLe)}.`, signature: doc.signature, signataire: doc.signataire,
    watermark: doc.abrogeLe ? { text: 'ABROGÉ', color: [0.75, 0.1, 0.1] }
      : projet || doc.projet ? { text: 'PROJET', color: [0.2, 0.2, 0.2] } : null,
    verifyUrl: doc.verifyUrl,
  }, a);
}

export async function buildOfficialPdf(doc: OfficialDoc, a: ArreteAssets): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(doc.title.slice(0, 250));
  pdf.setAuthor('Préfecture de police');
  pdf.setCreator('Préfecture de Paris — intranet');
  pdf.setProducer('Préfecture de Paris');
  const f: Fonts = {
    sans: await pdf.embedFont(a.sans, { subset: true }), sansBold: await pdf.embedFont(a.sansBold, { subset: true }),
    serif: await pdf.embedFont(a.serif, { subset: true }), serifBold: await pdf.embedFont(a.serifBold, { subset: true }),
  };
  const img = { cadre: await pdf.embedJpg(a.cadre), pp: await pdf.embedJpg(a.logoPrefecture), rf: await pdf.embedJpg(a.logoRepublique) };
  const c = new Composer(pdf, f, img, cleaner(f), doc.watermark ?? null);

  // En-tête, objet, mentions et préambule
  c.newPage();
  const entete = doc.entete ?? 'PRÉFECTURE DE PARIS';
  if (entete.trim()) { c.para([{ text: entete, bold: false }], { size: 14, lead: 18, regular: f.serif, align: 'center' }); c.y += 8; }
  if (doc.intitule.trim()) { c.para([{ text: doc.intitule.trim(), bold: true }], { align: 'center', lead: 13 }); c.y += 8; }
  if (doc.objet.trim()) { c.para([{ text: doc.objet.trim().toLocaleUpperCase('fr-FR'), bold: true }], { align: 'center', lead: 14 }); c.y += 6; }
  const meta = (doc.meta ?? []).filter((m) => m.label.trim() || m.value.trim());
  if (meta.length) {
    for (const m of meta) c.para([...(m.label.trim() ? [{ text: `${m.label.trim()} : `, bold: true }] : []), ...runs(m.value.trim())], { align: 'left' });
    c.y += 12;
  }
  if (doc.autorite?.trim()) c.para([{ text: doc.autorite.trim(), bold: true }], { size: 9.5, regular: f.serifBold, bold: f.serifBold, align: 'left' });
  for (const v of parseVisas(doc.preambule ?? '')) { c.y += PARA; c.para(v); }

  // Corps (nouvelle page pour l'arrêté)
  if (doc.sautDePage) c.newPage(); else if (doc.autorite?.trim() || doc.preambule?.trim()) c.space(PARA);
  if (doc.formule?.trim()) c.para([{ text: doc.formule.trim(), bold: true }], { align: 'left' });
  for (const b of parseDispositif(doc.corps)) {
    if (b.type === 'titre' || b.type === 'article') {
      if (b.gap) c.space(b.type === 'titre' ? 10 : 9);
      c.room(LEAD * 3);   // titre jamais seul en bas de page
      c.para([{ text: b.type === 'titre' ? b.text.toLocaleUpperCase('fr-FR') : b.text, bold: true }],
        { size: 9.5, lead: 12, regular: f.serifBold, bold: f.serifBold, align: 'left' });
    } else if (b.type === 'para') {
      if (b.gap) c.space(PARA);
      for (const l of b.lines) c.para(l);
    } else if (b.type === 'list') {
      if (b.gap) c.space(PARA);
      for (const it of b.items) {
        c.room(LEAD + 3);
        const yb = c.y; const pg = c.page;
        c.para(it, { indent: 1.27 * CM, align: 'left', lead: LEAD + 2.6 });
        pg.drawText('•', { x: LEFT + 0.7 * CM, y: H - (yb + BODY * 0.95), size: BODY, font: f.sans, color: BLACK });
      }
    }
  }

  // Signature : bloc insécable, aligné à droite
  const sig = [
    ...(doc.lieuDate?.trim() ? [[{ text: doc.lieuDate.trim(), bold: false }], null] : []),
    ...doc.signature.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => runs(l)),
    ...(doc.signataire.trim() ? [[{ text: doc.signataire.trim(), bold: true }]] : []),
  ];
  if (sig.length) {
    const sigH = sig.reduce((h, l) => h + (l ? c.lineCount(l, BODY) * LEAD : PARA), 0) + PARA * 2;
    c.space(PARA * 2);
    c.room(Math.max(sigH, doc.verifyUrl ? QR_SIZE + 4 * LEAD : 0));
    const sigTop = c.y; const sigPage = c.page;
    for (const l of sig) {
      if (!l) { c.y += PARA; continue; }
      c.para(l, { align: 'right', regular: f.sans, bold: f.serifBold });
    }
    if (doc.verifyUrl) drawVerifyQr(sigPage, doc.verifyUrl, sigTop, f);
  }
  return pdf.save();
}

// -----------------------------------------------------------------------------
// Code QR d'authenticité (à gauche du bloc de signature)
// -----------------------------------------------------------------------------
const QR_SIZE = 2.3 * CM;

/** Matrice du code QR (true = module noir). */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, col) => q.isDark(r, col)));
}

function drawVerifyQr(page: PDFPage, url: string, top: number, f: Fonts) {
  const m = qrMatrix(url);
  const cell = QR_SIZE / m.length;
  const y0 = H - top - QR_SIZE;
  page.drawRectangle({ x: LEFT - 2, y: y0 - 2, width: QR_SIZE + 4, height: QR_SIZE + 4, color: rgb(1, 1, 1) });
  m.forEach((row, r) => row.forEach((dark, col) => {
    if (dark) page.drawRectangle({ x: LEFT + col * cell, y: y0 + (m.length - 1 - r) * cell, width: cell + 0.05, height: cell + 0.05, color: BLACK });
  }));
  const lines = ['Authenticité : scannez ce code', 'pour consulter cet arrêté sur le', 'site officiel de la Préfecture.'];
  lines.forEach((l, i) => page.drawText(l, { x: LEFT, y: y0 - 10 - i * 8.5, size: 6.8, font: f.sans, color: rgb(0.25, 0.25, 0.25) }));
}

// -----------------------------------------------------------------------------
// Fichiers du modèle (servis par le site)
// -----------------------------------------------------------------------------
let assets: Promise<ArreteAssets> | null = null;
export function loadArreteAssets(): Promise<ArreteAssets> {
  const get = (p: string) => fetch(`${import.meta.env.BASE_URL}${p}`).then(async (r) => {
    if (!r.ok) throw new Error(`Modèle d’arrêté indisponible (${p})`);
    return new Uint8Array(await r.arrayBuffer());
  });
  assets ??= Promise.all([get('modeles/arrete/cadre.jpg'), get('modeles/arrete/logo-prefecture.jpg'), get('modeles/arrete/logo-republique.jpg'),
    get('fonts/PrefSans-Regular.ttf'), get('fonts/PrefSans-Bold.ttf'), get('fonts/PrefSerif-Regular.ttf'), get('fonts/PrefSerif-Bold.ttf')])
    .then(([cadre, logoPrefecture, logoRepublique, sans, sansBold, serif, serifBold]) => ({ cadre, logoPrefecture, logoRepublique, sans, sansBold, serif, serifBold }))
    .catch((e: unknown) => { assets = null; throw e; });
  return assets;
}
