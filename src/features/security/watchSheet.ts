// Fiche de signalement (format A4) dessinée en SVG à partir du signalement :
// bandeau d'état (« SIGNALEMENT ACTIF »…), photo, identité, signalement physique,
// motif, consignes et conduite à tenir, informations complémentaires.
// Exportée en PNG (resvg, polices du site) et en PDF (image pleine page).
import { C, emblem, esc, rule, text, wrapText } from '@shared/budgetDocs.ts';
import { frDate, frDateTime } from '@shared/dates.ts';

export interface WatchDetails {
  sexe?: string; taille?: string; corpulence?: string; cheveux?: string; yeux?: string; nationalite?: string;
  signes?: string; tenue?: string; vehicule?: string; secteurs?: string; telephone?: string; antecedents?: string;
  conduite?: string; contact?: string; arme?: boolean; dangereux?: boolean; fuite?: boolean;
}
export interface SheetEntry {
  ref: string; last_name: string; first_name: string | null; birth_date: string | null; discord_id: string | null; aliases: string[];
  level: string; level_label: string; severity: number; reason: string; instructions: string | null;
  status: 'a_valider' | 'actif' | 'leve' | 'expire' | 'rejete'; valid_until: string | null; created_at: string; validated_at?: string | null;
  details: WatchDetails;
}
export interface SheetOptions { photo?: string | null; issuedAt?: string; issuedBy?: string | null }

export const DETAIL_FIELDS: { key: keyof WatchDetails; label: string; long?: boolean; placeholder?: string }[] = [
  { key: 'sexe', label: 'Sexe', placeholder: 'Homme, femme…' },
  { key: 'nationalite', label: 'Nationalité' },
  { key: 'taille', label: 'Taille', placeholder: '1 m 80' },
  { key: 'corpulence', label: 'Corpulence', placeholder: 'Mince, athlétique…' },
  { key: 'cheveux', label: 'Cheveux', placeholder: 'Bruns, courts' },
  { key: 'yeux', label: 'Yeux', placeholder: 'Marron' },
  { key: 'signes', label: 'Signes distinctifs', long: true, placeholder: 'Tatouages, cicatrices, piercings, démarche…' },
  { key: 'tenue', label: 'Tenue habituelle', long: true },
  { key: 'vehicule', label: 'Véhicule', placeholder: 'Modèle, couleur, plaque' },
  { key: 'telephone', label: 'Téléphone' },
  { key: 'secteurs', label: 'Secteurs fréquentés', long: true },
  { key: 'antecedents', label: 'Antécédents / faits connus', long: true },
  { key: 'conduite', label: 'Conduite à tenir', long: true, placeholder: 'Ne pas intervenir seul, prévenir…' },
  { key: 'contact', label: 'Service à prévenir', placeholder: 'Poste de sécurité, chef de poste…' },
];
export const DANGER_FLAGS: { key: 'arme' | 'dangereux' | 'fuite'; label: string }[] = [
  { key: 'arme', label: 'Susceptible d’être armé' }, { key: 'dangereux', label: 'Dangereux' }, { key: 'fuite', label: 'Risque de fuite' },
];

/** Bandeau de la fiche selon l'état et le niveau. */
export function sheetBanner(e: Pick<SheetEntry, 'status' | 'level' | 'level_label' | 'severity'>): { label: string; color: string; sub: string } {
  if (e.status === 'a_valider') return { label: 'NON VALIDÉ', color: C.orange, sub: 'En attente de validation — ne pas diffuser' };
  if (e.status === 'leve') return { label: 'SIGNALEMENT LEVÉ', color: C.muted, sub: 'Plus aucune consigne ne s’applique' };
  if (e.status === 'expire') return { label: 'SIGNALEMENT EXPIRÉ', color: C.muted, sub: 'Validité dépassée' };
  if (e.status === 'rejete') return { label: 'SIGNALEMENT REJETÉ', color: C.muted, sub: 'Sans effet' };
  const sub = `Niveau : ${e.level_label} · vérifier l’identité avant toute intervention`;
  if (e.severity >= 4) return { label: 'ALERTE PRIORITAIRE', color: '#7f1d1d', sub };
  if (e.severity >= 3) return { label: 'SIGNALEMENT ACTIF', color: C.red, sub };
  if (e.severity >= 2) return { label: 'VIGILANCE', color: C.orange, sub };
  return { label: 'INFORMATION', color: C.blue, sub };
}

export function ageOn(birth: string, at = new Date()): number {
  const b = new Date(`${birth}T12:00:00Z`);
  let a = at.getUTCFullYear() - b.getUTCFullYear();
  if (at.getUTCMonth() < b.getUTCMonth() || (at.getUTCMonth() === b.getUTCMonth() && at.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

const W = 1000, M = 56, INNER = W - 2 * M;

export function watchSheetSvg(e: SheetEntry, o: SheetOptions = {}): string {
  const els: string[] = [];
  const d = e.details ?? {};
  const issued = o.issuedAt ?? new Date().toISOString();
  const banner = sheetBanner(e);

  // En-tête
  els.push(emblem(M + 36, 92, 36));
  els.push(text(M + 90, 76, 'PRÉFECTURE DE POLICE · SÉCURITÉ DES SITES', { size: 12.5, weight: 600, fill: C.muted, spacing: 2 }));
  els.push(text(M + 88, 118, 'FICHE DE SIGNALEMENT', { size: 34, weight: 800 }));
  els.push(text(W - M, 76, `N° ${e.ref}`, { size: 17, weight: 700, mono: true, anchor: 'end' }));
  els.push(text(W - M, 100, `Éditée le ${frDateTime(issued)}`, { size: 12.5, fill: C.muted, anchor: 'end' }));
  els.push(text(W - M, 120, 'DIFFUSION RESTREINTE', { size: 12, weight: 800, fill: C.red, anchor: 'end', spacing: 1.5 }));
  let y = 150;

  // Bandeau d'état
  els.push(`<rect x="${M}" y="${y}" width="${INNER}" height="76" fill="${banner.color}"/>`);
  els.push(text(W / 2, y + 46, banner.label, { size: 38, weight: 800, fill: '#fff', anchor: 'middle', spacing: 6 }));
  els.push(text(W / 2, y + 66, banner.sub.toUpperCase(), { size: 12, weight: 600, fill: '#fff', anchor: 'middle', spacing: 2 }));
  y += 76;
  const flags = DANGER_FLAGS.filter((f) => d[f.key]);
  if (flags.length) {
    els.push(`<rect x="${M}" y="${y}" width="${INNER}" height="36" fill="#fde8e6" stroke="${C.red}" stroke-width="1.5"/>`);
    els.push(text(W / 2, y + 24, `${flags.map((f) => f.label.toUpperCase()).join('  ·  ')}`, { size: 15, weight: 800, fill: C.red, anchor: 'middle', spacing: 1 }));
    y += 36;
  }
  y += 28;

  // Photo
  const PW = 300, PH = 400, py = y;
  els.push(`<clipPath id="ph"><rect x="${M}" y="${py}" width="${PW}" height="${PH}"/></clipPath>`);
  if (o.photo) {
    els.push(`<image href="${esc(o.photo)}" x="${M}" y="${py}" width="${PW}" height="${PH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#ph)"/>`);
  } else {
    els.push(`<rect x="${M}" y="${py}" width="${PW}" height="${PH}" fill="#e7eaee"/>`);
    els.push(`<circle cx="${M + PW / 2}" cy="${py + 150}" r="62" fill="#c3c9d0"/>`);
    els.push(`<path d="M ${M + 40} ${py + PH - 40} q ${PW / 2 - 40} -170 ${PW - 80} 0 z" fill="#c3c9d0"/>`);
    els.push(text(M + PW / 2, py + PH - 14, 'PAS DE PHOTO', { size: 12, weight: 700, fill: C.muted, anchor: 'middle', spacing: 2 }));
  }
  els.push(`<rect x="${M}" y="${py}" width="${PW}" height="${PH}" fill="none" stroke="${C.ink}" stroke-width="2.5"/>`);

  // Identité (à droite de la photo)
  const X = M + PW + 36, RW = W - M - X;
  let ry = py + 6;
  const label = (x: number, yy: number, s: string) => els.push(text(x, yy, s.toUpperCase(), { size: 11, weight: 700, fill: C.muted, spacing: 1.6 }));
  label(X, ry + 6, 'Nom');
  const nameLines = wrapText(e.last_name.toUpperCase(), 34, RW, 0.62);
  nameLines.slice(0, 2).forEach((l, i) => els.push(text(X, ry + 44 + i * 38, l, { size: 34, weight: 800 })));
  ry += 44 + (Math.min(nameLines.length, 2) - 1) * 38 + 20;
  const idRow = (l: string, v: string | null | undefined, big = false) => {
    if (!v) return;
    label(X, ry + 12, l);
    const lines = wrapText(v, big ? 22 : 17, RW);
    lines.slice(0, 3).forEach((s, i) => els.push(text(X, ry + 36 + i * (big ? 26 : 22), s, { size: big ? 22 : 17, weight: big ? 700 : 400 })));
    ry += 36 + (Math.min(lines.length, 3) - 1) * (big ? 26 : 22) + 14;
  };
  idRow('Prénom', e.first_name, true);
  idRow('Date de naissance', e.birth_date ? `${frDate(e.birth_date)} (${ageOn(e.birth_date, new Date(issued))} ans)` : null);
  idRow('Alias', e.aliases.length ? e.aliases.join(', ') : null);
  idRow('Sexe · nationalité', [d.sexe, d.nationalite].filter(Boolean).join(' · ') || null);
  idRow('Identifiant Discord', e.discord_id);
  y = Math.max(py + PH, ry) + 30;

  // Sections pleine largeur
  const section = (title: string, color = C.ink) => {
    y += 14;
    els.push(text(M, y, title.toUpperCase(), { size: 14, weight: 800, fill: color, spacing: 2 }));
    y += 10; els.push(rule(M, y, W - M, 2, color)); y += 6;
  };
  const para = (s: string, size = 16) => {
    for (const l of wrapText(s, size, INNER)) { y += size + 7; els.push(text(M, y, l, { size })); }
    y += 12;
  };

  const phys: [string, string | undefined][] = [['Taille', d.taille], ['Corpulence', d.corpulence], ['Cheveux', d.cheveux], ['Yeux', d.yeux]];
  if (phys.some(([, v]) => v) || d.signes || d.tenue) {
    section('Signalement physique');
    const filled = phys.filter(([, v]) => v);
    if (filled.length) {
      const cw = INNER / 4;
      filled.forEach(([l, v], i) => {
        label(M + i * cw, y + 18, l);
        wrapText(v!, 17, cw - 14).slice(0, 2).forEach((s, j) => els.push(text(M + i * cw, y + 42 + j * 21, s, { size: 17, weight: 600 })));
      });
      y += 42 + 21 + 14;
    }
    if (d.signes) { label(M, y + 12, 'Signes distinctifs'); y += 14; para(d.signes); }
    if (d.tenue) { label(M, y + 12, 'Tenue habituelle'); y += 14; para(d.tenue); }
    y += 10;
  }

  section('Motif du signalement');
  para(e.reason);
  y += 10;

  // Consignes : encadré rouge
  const consignes = [e.instructions, d.conduite].filter(Boolean) as string[];
  if (consignes.length) {
    const lines = consignes.flatMap((c, i) => [...(i ? [''] : []), ...wrapText(c, 17, INNER - 48)]);
    const h = 54 + lines.length * 25 + 18;
    els.push(`<rect x="${M}" y="${y}" width="${INNER}" height="${h}" fill="#fff5f4" stroke="${C.red}" stroke-width="3"/>`);
    els.push(`<rect x="${M}" y="${y}" width="10" height="${h}" fill="${C.red}"/>`);
    els.push(text(M + 30, y + 34, 'CONSIGNES · CONDUITE À TENIR', { size: 16, weight: 800, fill: C.red, spacing: 2 }));
    lines.forEach((l, i) => els.push(text(M + 30, y + 64 + i * 25, l, { size: 17, weight: 600 })));
    y += h + 30;
  }

  const extra: [string, string | undefined][] = [['Véhicule', d.vehicule], ['Téléphone', d.telephone], ['Secteurs fréquentés', d.secteurs], ['Antécédents / faits connus', d.antecedents]];
  if (extra.some(([, v]) => v)) {
    section('Informations complémentaires');
    for (const [l, v] of extra) if (v) { label(M, y + 14, l); y += 16; para(v); }
    y += 4;
  }

  // Pied : service à prévenir, validité, mentions
  y += 6;
  els.push(rule(M, y, W - M, 3, C.ink));
  y += 30;
  const half = INNER / 2;
  label(M, y, 'Service à prévenir');
  label(M + half, y, 'Validité');
  wrapText(d.contact || 'Poste de sécurité de la Préfecture', 17, half - 20).slice(0, 2).forEach((s, i) => els.push(text(M, y + 26 + i * 21, s, { size: 17, weight: 700 })));
  els.push(text(M + half, y + 26, e.valid_until ? `Jusqu’au ${frDate(e.valid_until)}` : 'Jusqu’à levée du signalement', { size: 17, weight: 700 }));
  els.push(text(M + half, y + 48, `Créé le ${frDate(e.created_at)}${e.validated_at ? ` · validé le ${frDate(e.validated_at)}` : ''}`, { size: 13, fill: C.muted }));
  y += 84;
  const foot = 'Document à diffusion restreinte, réservé aux personnels habilités. Ne pas afficher ni communiquer au public. '
    + 'Toute correspondance doit être vérifiée (identité, date de naissance) avant intervention. À détruire après levée du signalement.'
    + (o.issuedBy ? ` Éditée par ${o.issuedBy}.` : '');
  for (const l of wrapText(foot, 12.5, INNER)) { els.push(text(M, y, l, { size: 12.5, fill: C.muted })); y += 19; }
  y += 30;

  const H = Math.max(Math.round(W * 1.414), y);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.paper}"/>
  <rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="${banner.color}" stroke-width="4"/>
  ${els.join('\n')}
</svg>`;
}

export const sheetFileName = (e: Pick<SheetEntry, 'ref' | 'last_name' | 'first_name'>, ext: 'png' | 'pdf') =>
  `Fiche-${e.ref}-${`${e.last_name}-${e.first_name ?? ''}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}.${ext}`;
