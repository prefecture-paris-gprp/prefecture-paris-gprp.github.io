// Bilan d'opération (format A4) en SVG, exporté en PNG / PDF.
import { C, emblem, text, wrapText } from '@shared/budgetDocs.ts';
import { frDateTime } from '@shared/dates.ts';
import { formatQty, OP_KINDS, type OpBilan } from './model';

const W = 1000, M = 56, INNER = W - 2 * M;

export interface BilanDocInput { ref: string; name: string; zone: string | null; status: string; activated_at: string | null; closed_at: string | null; authority: string | null }

export function bilanSvg(d: BilanDocInput, b: OpBilan, issuedAt = new Date().toISOString()): string {
  const els: string[] = [];
  els.push(emblem(M + 36, 92, 36));
  els.push(text(M + 90, 76, 'PRÉFECTURE DE POLICE · GESTION DES OPÉRATIONS', { size: 12.5, weight: 600, fill: C.muted, spacing: 2 }));
  els.push(text(M + 88, 118, 'BILAN D’OPÉRATION', { size: 34, weight: 800 }));
  els.push(text(W - M, 76, `N° ${d.ref}`, { size: 17, weight: 700, mono: true, anchor: 'end' }));
  els.push(text(W - M, 100, `Édité le ${frDateTime(issuedAt)}`, { size: 12.5, fill: C.muted, anchor: 'end' }));
  let y = 150;
  const banner = d.status === 'cloture' ? { label: 'OPÉRATION TERMINÉE', color: C.ink } : d.status === 'actif' ? { label: 'OPÉRATION EN COURS', color: C.red } : { label: 'EN PRÉPARATION', color: C.blue };
  els.push(`<rect x="${M}" y="${y}" width="${INNER}" height="64" fill="${banner.color}"/>`);
  els.push(text(W / 2, y + 42, banner.label, { size: 30, weight: 800, fill: '#fff', anchor: 'middle', spacing: 5 }));
  y += 100;
  for (const l of wrapText(d.name.toUpperCase(), 28, INNER, 0.62).slice(0, 2)) { els.push(text(M, y, l, { size: 28, weight: 800 })); y += 34; }
  const meta = [d.zone && `Secteur : ${d.zone}`, d.activated_at && `Déclenchée le ${frDateTime(d.activated_at)}`, d.closed_at && `terminée le ${frDateTime(d.closed_at)}`,
    d.authority && `Autorité : ${d.authority}`].filter(Boolean).join(' · ');
  for (const l of wrapText(meta, 15, INNER)) { els.push(text(M, y, l, { size: 15, fill: C.muted })); y += 22; }
  y += 18;

  // Chiffres clés (4 par ligne)
  const shown = OP_KINDS.filter((k) => (b.totaux[k.kind] ?? 0) > 0);
  const cols = 4, gap = 14, cw = (INNER - gap * (cols - 1)) / cols, ch = 104;
  shown.forEach((k, i) => {
    const x = M + (i % cols) * (cw + gap), yy = y + Math.floor(i / cols) * (ch + gap);
    els.push(`<rect x="${x}" y="${yy}" width="${cw}" height="${ch}" fill="#fff" stroke="${C.border}" stroke-width="1.5"/>`);
    els.push(`<rect x="${x}" y="${yy}" width="6" height="${ch}" fill="${k.group === 'Saisies' ? C.red : k.group === 'Personnes' ? C.blue : k.group === 'Mesures' ? C.orange : C.green}"/>`);
    els.push(text(x + 20, yy + 50, formatQty(k.kind, Number(b.totaux[k.kind])), { size: 26, weight: 800 }));
    wrapText(k.label.toUpperCase(), 11.5, cw - 34, 0.78).slice(0, 2).forEach((l, j) => els.push(text(x + 20, yy + 76 + j * 15, l, { size: 11.5, weight: 700, fill: C.muted, spacing: 1 })));
  });
  if (!shown.length) { els.push(text(M, y + 30, 'Aucun résultat saisi.', { size: 17, fill: C.muted })); y += 50; }
  else y += Math.ceil(shown.length / cols) * (ch + gap) + 16;

  // Cibles
  const traitees = b.cibles_total - (b.cibles.a_traiter ?? 0) - (b.cibles.en_cours ?? 0);
  els.push(text(M, y, 'CIBLES', { size: 13, weight: 800, fill: C.muted, spacing: 2 })); y += 28;
  els.push(text(M, y, `${traitees} traitée(s) sur ${b.cibles_total}` + ((b.cibles.interpellee ?? 0) ? ` · ${b.cibles.interpellee} interpellée(s)` : '') + ((b.cibles.fermee ?? 0) ? ` · ${b.cibles.fermee} fermée(s)` : ''), { size: 17, weight: 600 }));
  y += 40;

  // Par service
  if (b.services.length) {
    els.push(text(M, y, 'RÉSULTATS PAR SERVICE', { size: 13, weight: 800, fill: C.muted, spacing: 2 })); y += 26;
    for (const s of b.services) {
      const parts = OP_KINDS.filter((k) => (s.totaux[k.kind] ?? 0) > 0).map((k) => `${k.label.toLowerCase()} : ${formatQty(k.kind, Number(s.totaux[k.kind]))}`).join(' · ');
      els.push(text(M, y, s.name, { size: 16, weight: 700 })); y += 22;
      for (const l of wrapText(parts, 14, INNER)) { els.push(text(M + 14, y, l, { size: 14, fill: C.ink })); y += 20; }
      y += 8;
    }
  }
  y += 20;
  for (const l of wrapText(`Bilan établi à partir des résultats saisis en direct par les services engagés (${b.services_engages}). Document interne à diffusion restreinte.`, 12.5, INNER)) {
    els.push(text(M, y, l, { size: 12.5, fill: C.muted })); y += 19;
  }
  y += 30;
  const H = Math.max(Math.round(W * 1.414), y);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.paper}"/>
  <rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="${banner.color}" stroke-width="4"/>
  ${els.join('\n')}
</svg>`;
}

export const bilanFileName = (ref: string, ext: 'png' | 'pdf') => `Bilan-operation-${ref.replace(/[^A-Za-z0-9-]+/g, '-')}.${ext}`;
