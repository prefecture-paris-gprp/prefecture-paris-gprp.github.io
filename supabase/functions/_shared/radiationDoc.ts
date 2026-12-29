// Fiche de radiation validée en image (même présentation que les autres bulletins) :
// jointe au message Discord « Radiation TYPE NOM Prénom », produite par l'Edge Function
// budget-docs à partir d'un instantané de la demande.
import { C, emblem, field, frame, header, longDate, rule, stamp, text, wrapText } from './budgetDocs.ts';

export type RadiationType = 'totale' | 'fpe' | 'secours' | 'force_ordre';
export interface RadiationDoc {
  ref: string; service: string | null; name: string; discordId: string; type: RadiationType; typeLabel?: string; allCharacters: boolean;
  reasons: string; note: string | null; requestedAt: string; requestedBy: string | null; decidedAt: string; decidedBy: string | null;
}

export const RADIATION_SHORT: Record<RadiationType, string> = { totale: 'TOTALE', fpe: 'FPE', secours: 'SECOURS', force_ordre: 'FORCES DE L’ORDRE' };
const LABEL: Record<RadiationType, string> = { totale: 'Radiation totale', fpe: 'Fonction publique d’État (FPE)', secours: 'Services de secours', force_ordre: 'Forces de l’ordre' };

export function radiationSvg(d: RadiationDoc): string {
  const W = 1000, M = 64, inner = W - 2 * M, half = inner / 2;
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · CABINET DU PRÉFET' }, 'FICHE DE RADIATION', d.ref,
    `Validée le ${longDate(d.decidedAt)}`, M);
  let y = y0 + 44;
  const pair = (a: [string, string], b: [string, string]) => {
    const f1 = field(M, y, a[0], a[1], half - 20), f2 = field(M + half, y, b[0], b[1], half - 20);
    els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  };
  pair(['Personne radiée', d.name], ['Identifiant Discord', d.discordId]);
  pair(['Service demandeur', d.service ?? '—'], ['Demandée par', d.requestedBy ?? '—']);
  y -= 4;
  els.push(rule(M, y, W - M));
  const row = (label: string, value: string, color: string = C.ink, bold = false) => {
    const lines = wrapText(value || '—', 17, half + 60);
    y += 36;
    els.push(text(M, y, label, { size: 17, weight: bold ? 700 : 400, fill: bold ? C.ink : C.muted }));
    lines.forEach((l, i) => els.push(text(W - M, y + i * 24, l, { size: 17, weight: bold ? 700 : 400, anchor: 'end', fill: color })));
    y += 16 + (lines.length - 1) * 24; els.push(rule(M, y, W - M));
  };
  row('Type de radiation', LABEL[d.type] ?? d.typeLabel ?? d.type, C.red, true);
  row('Portée', d.allCharacters ? 'Tous les personnages de la personne' : 'Personnage concerné uniquement', C.ink, true);
  row('Demande déposée le', longDate(d.requestedAt));
  row('Validée par', d.decidedBy ?? 'Préfecture de police');

  y += 34;
  const boxH = 100;
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${C.red}" stroke-width="2.5"/>`);
  els.push(text(M + 26, y + boxH / 2 - 6, 'Décision', { size: 20, weight: 700 }));
  els.push(text(M + 26, y + boxH / 2 + 22, 'Préfecture de police', { size: 14, fill: C.muted }));
  els.push(stamp(M + inner * 0.47, y + boxH / 2, 'RADIÉ', C.red, 24));
  els.push(text(W - M - 26, y + boxH / 2 + 10, RADIATION_SHORT[d.type] ?? d.type.toUpperCase(), { size: 24, weight: 700, mono: true, anchor: 'end', fill: C.red }));
  y += boxH + 34;

  els.push(text(M, y, 'Motifs', { size: 14.5, weight: 700 }));
  for (const l of wrapText(d.reasons, 15.5, inner).slice(0, 16)) { y += 24; els.push(text(M, y, l, { size: 15.5 })); }
  y += 30;
  if (d.note) {
    els.push(text(M, y, 'Observation de la Préfecture', { size: 14.5, weight: 700 }));
    for (const l of wrapText(d.note, 15.5, inner).slice(0, 6)) { y += 24; els.push(text(M, y, l, { size: 15.5 })); }
    y += 30;
  }
  els.push(rule(M, y, W - M, 2));
  const foot = `La radiation de ${d.name} est validée par la Préfecture de police. Elle s’applique ${d.allCharacters ? 'à tous ses personnages' : 'au personnage concerné'}`
    + ' et doit être prise en compte par les services concernés.';
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, 'Référence à rappeler', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, d.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

export const radiationPath = (requestId: string, ref: string) => `fiches/${ref}-${requestId.slice(0, 8)}.png`;

export const SAMPLE_RADIATION: RadiationDoc = {
  ref: 'RAD-EXEMPLE', service: 'Police nationale', name: 'DUPONT Jean', discordId: '123456789012345678', type: 'fpe', allCharacters: false,
  reasons: 'Manquements répétés au règlement du service et abandon de poste constaté à trois reprises.', note: null,
  requestedAt: '2026-12-20T18:00:00Z', requestedBy: 'Commandant MARTIN', decidedAt: '2026-12-21T10:00:00Z', decidedBy: 'Préfet de police',
};
