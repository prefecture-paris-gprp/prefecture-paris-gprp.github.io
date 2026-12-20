// Génération du PDF d'un bulletin d'imposition à partir de son INSTANTANÉ
// (jamais recalculé). Dépend uniquement de pdf-lib (Deno via npm: et Node).
import { frDateTime } from './dates.ts';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

export interface Tranche { de: number; a: number | null; base: number; taux: number; libelle?: string; montant: number }
export interface AssessmentForPdf {
  ref: string; version: number; amount: number; issued_at: string; due_at: string; status: string; company_id: string;
  snapshot: {
    company: { code: string; name: string };
    declaration: {
      ref: string; period: string; ca: number; charges: number; masse: number; resultat: number; impot_brut: number; impot: number;
      cotisations_brutes: number; cotisations: number; maj_pct: number; majoration: number; credit: number; total: number; late: boolean;
      rectificative: boolean; version: number; declarant_name: string;
      detail: { is: Tranche[]; cot: Tranche[]; cotBase: string; autres?: { id: string; nom: string; brut: number; montant: number }[] };
      exoneration: null | { rang: number; sur: number; tauxIS: number; tauxCot: number; montantIS: number; montantCot: number; montantAutres?: number };
    };
    /** Autres sommes à régler avec ce bulletin (figées à l'émission). */
    aRegler?: { impot: number; autresTotal: number; total: number; autres: { label: string; amount: number }[] };
  };
}

/** Les polices standard PDF (WinAnsi) n'acceptent pas certains caractères
 *  (espaces fines insécables, flèches…) : on les normalise. */
export function pdfSafe(s: string): string {
  return s.replace(/[  ]/g, ' ').replace(/[→]/g, '->').replace(/[∞]/g, 'illimité').replace(/[’]/g, "'")
    .replace(/[–—]/g, '-').replace(/[^\x20-\x7e -ÿ€]/g, '');
}
export const euro = (n: number) => pdfSafe(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n)) + ' €';
const fmtDate = (s: string) => pdfSafe(frDateTime(s));

export async function buildAssessmentPdf(a: AssessmentForPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Bulletin d'imposition ${a.ref}`);
  doc.setSubject(`${a.snapshot.company.name} - ${a.snapshot.declaration.period}`);
  doc.setCreator('Préfecture de Police - Espace RP');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 50;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const pages: PDFPage[] = [page];
  const ensure = (h: number) => { if (y - h < M + 30) { page = doc.addPage([W, H]); pages.push(page); y = H - M; } };
  const text = (t: string, x: number, size = 10, f: PDFFont = font, color = rgb(0.1, 0.1, 0.15)) =>
    page.drawText(pdfSafe(t), { x, y, size, font: f, color });
  const right = (t: string, xr: number, size = 10, f: PDFFont = font) => {
    const s = pdfSafe(t); page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y, size, font: f });
  };
  const line = () => { page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.85) }); };
  const d = a.snapshot.declaration;

  page.drawRectangle({ x: M, y: y - 6, width: 6, height: 28, color: rgb(0, 0, 0.57) });
  text('PRÉFECTURE DE POLICE - FINANCES PUBLIQUES', M + 14, 9, bold); y -= 13;
  text('Document interne au jeu de rôle - sans valeur juridique réelle', M + 14, 7); y -= 30;
  text("BULLETIN D'IMPOSITION", M, 18, bold); y -= 20;
  text(`Référence ${a.ref}${a.version > 1 ? ` - version ${a.version}` : ''}`, M, 10); y -= 26;

  const kv = (k: string, v: string) => { ensure(14); text(k, M, 10, font, rgb(0.4, 0.4, 0.45)); text(v, M + 170, 10); y -= 14; };
  kv('Entreprise', `${a.snapshot.company.name} (${a.snapshot.company.code})`);
  kv('Période fiscale', d.period);
  kv('Déclaration', `${d.ref}${d.rectificative ? ` (rectificative v${d.version})` : ''} - ${d.declarant_name}`);
  kv("Date d'émission", fmtDate(a.issued_at));
  kv('Échéance', fmtDate(a.due_at));
  kv('Statut du paiement', a.status === 'payee' ? 'Payé' : a.status === 'a_payer' ? 'À payer' : a.status);
  y -= 10;

  const row = (k: string, v: number, b = false) => { ensure(14); text(k, M, 10, b ? bold : font); right(euro(v), W - M, 10, b ? bold : font); y -= 14; };
  ensure(20); text('Base de calcul', M, 12, bold); y -= 16; line();
  row("Chiffre d'affaires déclaré", d.ca); row('Charges retenues', -d.charges); row('Masse salariale', -d.masse);
  row('Base imposable (résultat)', d.resultat, true); y -= 8;

  const tranches = (title: string, rows: Tranche[]) => {
    if (!rows.length) return;
    ensure(34); text(title, M, 11, bold); y -= 14;
    text('Tranche', M, 8, bold); right('Base', 380, 8, bold); right('Taux', 450, 8, bold); right('Montant', W - M, 8, bold); y -= 12;
    for (const t of rows) {
      ensure(12);
      text(`${euro(t.de)} à ${t.a == null ? 'illimité' : euro(t.a)}${t.libelle ? ` (${t.libelle})` : ''}`, M, 9);
      right(euro(t.base), 380, 9); right(`${t.taux} %`, 450, 9); right(euro(t.montant), W - M, 9); y -= 12;
    }
    y -= 6;
  };
  tranches('Impôt - tranches et taux appliqués', d.detail.is);
  tranches(`Cotisations - ${d.detail.cotBase === 'masse' ? 'sur la masse salariale' : 'par salarié'}`, d.detail.cot);

  ensure(20); text('Liquidation', M, 12, bold); y -= 16; line();
  row('Impôt brut', d.impot_brut); row('Cotisations brutes', d.cotisations_brutes);
  for (const o of d.detail.autres ?? []) row(o.nom, o.brut);
  if (d.exoneration) {
    ensure(12); text(`Exonération de démarrage - période ${d.exoneration.rang}/${d.exoneration.sur} (${d.exoneration.tauxIS} % / ${d.exoneration.tauxCot} %)`, M, 9); y -= 12;
    row('Exonération sur impôt', -d.exoneration.montantIS); row('Exonération sur cotisations', -d.exoneration.montantCot);
    if (d.exoneration.montantAutres) row('Exonération sur autres impôts', -d.exoneration.montantAutres);
  }
  if (d.majoration > 0) row(`Pénalité de retard (${d.maj_pct} %)`, d.majoration);
  if (d.credit > 0) row('Crédit imputé', -d.credit);
  y -= 4; line(); row(a.snapshot.aRegler?.autres.length ? 'IMPÔT DE LA SEMAINE' : 'TOTAL DÛ', a.amount, true);
  const ar = a.snapshot.aRegler;
  if (ar?.autres.length) {
    y -= 10; ensure(20); text('Autres sommes à régler avec ce bulletin', M, 12, bold); y -= 16; line();
    for (const o of ar.autres) row(o.label, o.amount);
    y -= 4; line(); row('TOTAL À RÉGLER', ar.total, true);
  }

  pages.forEach((p, i) => p.drawText(pdfSafe(`${a.ref} - page ${i + 1}/${pages.length}`), { x: M, y: 30, size: 8, font, color: rgb(0.5, 0.5, 0.55) }));
  return doc.save();
}

export const assessmentPath = (a: Pick<AssessmentForPdf, 'company_id' | 'ref' | 'version'>) =>
  `${a.company_id}/bulletins/${a.ref}-v${a.version}.pdf`;
