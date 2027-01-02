// Fermeture administrative en image (même présentation que l'avis de contrôle), jointe au
// message Discord de l'entreprise. Produite par l'Edge Function budget-docs à partir d'un instantané.
import { frDateTime } from './dates.ts';
import { C, emblem, euro, field, frame, header, longDate, rule, stamp, text, wrapText } from './budgetDocs.ts';

export interface FermetureDoc {
  kind: 'fermeture'; ref: string; company: string; issuedAt: string; reason: string | null; authority: string | null;
  decidedOn: string | null; startsAt: string | null; endsAt: string | null; amount: number | null;
}

export function fermetureSvg(d: FermetureDoc): string {
  const W = 1000, M = 64, inner = W - 2 * M, half = inner / 2;
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · IMPÔTS ET COTISATIONS' }, 'FERMETURE ADMINISTRATIVE', d.ref,
    `Émis le ${longDate(d.issuedAt)}`, M);
  let y = y0 + 44;
  const pair = (a: [string, string], b: [string, string]) => {
    const f1 = field(M, y, a[0], a[1], half - 20), f2 = field(M + half, y, b[0], b[1], half - 20);
    els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  };
  pair(['Établissement', d.company], ['Autorité', d.authority || 'Préfecture de police']);
  pair(['Décidée le', d.decidedOn ? longDate(d.decidedOn) : longDate(d.issuedAt)], ['Prise d’effet', d.startsAt ? frDateTime(d.startsAt) : 'Immédiate']);
  y -= 4;
  els.push(rule(M, y, W - M));
  const row = (label: string, value: string, color: string = C.ink, bold = false) => {
    const lines = wrapText(value || '—', 17, half + 60);
    y += 36;
    els.push(text(M, y, label, { size: 17, weight: bold ? 700 : 400, fill: bold ? C.ink : C.muted }));
    lines.forEach((l, i) => els.push(text(W - M, y + i * 24, l, { size: 17, weight: bold ? 700 : 400, anchor: 'end', fill: color })));
    y += 16 + (lines.length - 1) * 24; els.push(rule(M, y, W - M));
  };
  row('Motif', d.reason || 'Manquements constatés par les Finances publiques');
  if ((d.amount ?? 0) > 0) row('Amende', euro(d.amount!), C.red, true);

  y += 34;
  const boxH = 100;
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${C.red}" stroke-width="2.5"/>`);
  els.push(text(M + 26, y + boxH / 2 - 6, 'Établissement fermé', { size: 20, weight: 700 }));
  els.push(text(M + 26, y + boxH / 2 + 22, d.endsAt ? 'jusqu’au (heure de Paris)' : 'jusqu’à nouvel ordre', { size: 14, fill: C.muted }));
  els.push(stamp(M + inner * 0.47, y + boxH / 2, 'FERMETURE', C.red, 24));
  els.push(text(W - M - 26, y + boxH / 2 + 10, d.endsAt ? frDateTime(d.endsAt).replace(' à ', ' · ') : 'SANS TERME', { size: 24, weight: 700, mono: true, anchor: 'end', fill: C.red }));
  y += boxH + 34;

  const foot = `Par décision de ${d.authority || 'la Préfecture de police'}, l’établissement ${d.company} fait l’objet d’une fermeture administrative`
    + `${d.endsAt ? ` jusqu’au ${longDate(d.endsAt)}` : ' jusqu’à nouvel ordre'}. Toute activité commerciale est interdite pendant cette période ; `
    + 'sa poursuite expose à des sanctions supplémentaires. La décision figure dans votre espace entreprise, onglet « Sanctions ». '
    + 'Vous pouvez la contester auprès des Finances publiques.';
  els.push(rule(M, y, W - M, 2));
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, 'Référence à rappeler', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, d.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

export const fermeturePath = (companyId: string, d: Pick<FermetureDoc, 'ref'>, id: string) => `${companyId}/sanctions/${d.ref}-fermeture-${id.slice(0, 8)}.png`;

export const SAMPLE_FERMETURE: FermetureDoc = {
  kind: 'fermeture', ref: 'SE-EXEMPLE', company: 'Taxi G7', issuedAt: '2026-12-09T20:00:00Z', reason: 'Absence de déclaration sur trois semaines et dissimulation de recettes.',
  authority: 'Finances publiques', decidedOn: '2026-12-09', startsAt: '2026-12-09T20:00:00Z', endsAt: '2026-12-12T22:59:00Z', amount: null,
};
