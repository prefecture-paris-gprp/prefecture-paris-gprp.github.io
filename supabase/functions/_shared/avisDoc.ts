// Avis d'imposition (image) : dessiné en SVG à partir de l'INSTANTANÉ du bulletin
// (jamais recalculé), converti en PNG (resvg) pour Discord, et affiché tel quel
// dans l'espace entreprise avec le tampon « À PAYER » ou « PAYÉ ».
// La hauteur suit le nombre de lignes (tranches, salariés).
import { frDateTime } from './dates.ts';
import { C, emblem, euro, field, frame, header, longDate, rule, stamp, text, weekLabel, wrapText } from './budgetDocs.ts';

export interface AvisTranche { de: number; a: number | null; base?: number; taux: number; libelle?: string; montant: number }
export interface AvisSnapshot {
  company?: { name?: string; code?: string };
  issuedAt?: string;
  declaration?: {
    period?: string; declarant_name?: string; submitted_at?: string; ca?: number; charges?: number; masse?: number; resultat?: number;
    impot_brut?: number; impot?: number; cotisations_brutes?: number; cotisations?: number; maj_pct?: number | string; majoration?: number; credit?: number;
    period_start?: string | null; period_end?: string | null;
    total?: number; taux_is?: number | string | null; taux_cot?: number | string | null; rectificative?: boolean; version?: number;
    detail?: { is?: AvisTranche[]; cot?: AvisTranche[]; cotBase?: string; salaries?: { nom: string; salaire: number; cotisation: number }[];
      autres?: { id: string; nom: string; assiette?: string; calcul?: string; taux?: number | null; base?: number | null; brut: number; montant: number }[] };
    exoneration?: null | { rang: number; sur: number; tauxIS: number; tauxCot: number; montantIS: number; montantCot: number; montantAutres?: number };
  };
  dispenseRetard?: { montant: number; motif?: string };
  /** Figé à l'émission : impôt de la semaine + autres sommes arrivées à échéance (échéancier, sommes dues, bulletins impayés). */
  aRegler?: AvisARegler;
}
export interface AvisARegler {
  impot: number; autresTotal: number; total: number; avant?: string;
  autres: { type: 'echeance' | 'somme' | 'bulletin'; label: string; amount: number; due_at?: string | null }[];
}
export interface AvisDoc {
  ref: string; version: number; amount: number; status: string; issued_at: string; due_at: string; paid_at: string | null; snapshot: AvisSnapshot;
}

const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' });
/** « dimanche 06/12/2026 à 23:59 » (heure de Paris). */
const dueLabel = (iso: string) => `${WEEKDAY.format(new Date(iso))} ${frDateTime(iso)}`;
const pct = (n: number) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n)} %`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
function trancheLabel(t: AvisTranche): string {
  if (!t.de) return t.a == null ? `à ${pct(t.taux)}` : `jusqu’à ${euro(t.a)} à ${pct(t.taux)}`;
  return t.a == null ? `au-delà de ${euro(t.de)} à ${pct(t.taux)}` : `de ${euro(t.de)} à ${euro(t.a)} à ${pct(t.taux)}`;
}

export const AVIS_STAMP: Record<string, { label: string; color: string }> = {
  a_payer: { label: 'À PAYER', color: C.red }, payee: { label: 'PAYÉ', color: C.green },
  annulee: { label: 'ANNULÉ', color: C.muted }, remplacee: { label: 'REMPLACÉ', color: C.muted },
};

export function avisSvg(a: AvisDoc): string {
  const W = 1000, M = 64, inner = W - 2 * M;
  const d = a.snapshot.declaration ?? {};
  const det = d.detail ?? {};
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · IMPÔTS ET COTISATIONS' }, 'AVIS D’IMPOSITION', a.ref + (a.version > 1 ? ` v${a.version}` : ''),
    `Émis le ${longDate(a.issued_at)}`, M);
  let y = y0 + 44;
  const half = inner / 2;
  const f1 = field(M, y, 'Entreprise', a.snapshot.company?.name ?? '—', half - 20), f2 = field(M + half, y, 'Période', d.period ? (d.period_start && d.period_end
    ? `Semaine ${Number(d.period.slice(6))} · ${longDate(d.period_start)} – ${longDate(d.period_end)}` : weekLabel(d.period)) : '—', half - 20);
  els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  const f3 = field(M, y, 'Déclarant', d.declarant_name ?? '—', half - 20),
    f4 = field(M + half, y, d.rectificative ? 'Déclaration rectificative du' : 'Déposée le', longDate(d.submitted_at ?? null), half - 20);
  els.push(...f3.els, ...f4.els); y += Math.max(f3.h, f4.h) + 10;

  els.push(rule(M, y, W - M));
  const row = (label: string, value: number, o: { bold?: boolean; color?: string; minus?: boolean } = {}) => {
    y += 36;
    els.push(text(M, y, short(label, 78), { size: 17, weight: o.bold ? 700 : 400, fill: o.bold ? C.ink : C.muted }));
    els.push(text(W - M, y, (o.minus && value > 0 ? '− ' : '') + euro(value), { size: 17, weight: o.bold ? 700 : 400, mono: true, anchor: 'end', fill: o.color ?? C.ink }));
    y += 16; els.push(rule(M, y, W - M));
  };
  row('Chiffre d’affaires', d.ca ?? 0);
  row('Charges hors salaires', d.charges ?? 0);
  row('Masse salariale', d.masse ?? 0);
  row('Résultat imposable', d.resultat ?? 0, { bold: true });
  for (const t of det.is ?? []) row(`Impôt · ${trancheLabel(t)}`, t.montant);
  const tauxIS = Number(d.taux_is ?? 0);
  row(`Impôt sur le bénéfice (${pct(tauxIS)} effectif)`, d.impot_brut ?? 0, { bold: true });
  if (det.cotBase !== 'masse' && det.salaries?.length) {
    for (const s of det.salaries) row(`Cotisations · ${short(s.nom, 34)} (salaire ${euro(s.salaire)})`, s.cotisation);
  } else {
    for (const t of det.cot ?? []) row(`Cotisations · ${trancheLabel(t)}`, t.montant);
  }
  const tauxCot = Number(d.taux_cot ?? 0);
  row(`Cotisations sur les salaires (${pct(tauxCot)} effectif)`, d.cotisations_brutes ?? 0, { bold: true });
  // Catégories d'impôts personnalisées (règles fiscales « autres impôts »).
  for (const o of det.autres ?? []) {
    const how = o.calcul === 'taux' && o.base != null ? ` (${pct(Number(o.taux ?? 0))} de ${euro(o.base)})` : '';
    row(`${short(o.nom, 50)}${how}`, o.brut, { bold: true });
  }
  const ex = d.exoneration;
  if (ex) {
    if (ex.montantIS) row(`Exonération de démarrage sur l’impôt (${ex.rang}/${ex.sur} · ${pct(ex.tauxIS)})`, ex.montantIS, { minus: true, color: C.green });
    if (ex.montantCot) row(`Exonération de démarrage sur les cotisations (${pct(ex.tauxCot)})`, ex.montantCot, { minus: true, color: C.green });
    if (ex.montantAutres) row('Exonération de démarrage sur les autres impôts', ex.montantAutres, { minus: true, color: C.green });
  }
  if ((d.majoration ?? 0) > 0) row(`Majoration de retard (${pct(Number(d.maj_pct ?? 0))})`, d.majoration!, { color: C.red });
  if (a.snapshot.dispenseRetard?.montant) row('Majoration de retard dispensée', a.snapshot.dispenseRetard.montant, { minus: true, color: C.green });
  if ((d.credit ?? 0) > 0) row('Crédit imputé', d.credit!, { minus: true, color: C.green });

  // Autres sommes à régler avec ce bulletin (versements d'échéancier, sommes dues, bulletins impayés).
  const ar = a.snapshot.aRegler;
  const autres = ar?.autres ?? [];
  if (autres.length) {
    row('Impôt de la semaine', a.amount, { bold: true });
    y += 44;
    els.push(text(M, y, 'Autres sommes à régler avec ce bulletin', { size: 18, weight: 700 }));
    y += 12; els.push(rule(M, y, W - M));
    for (const o of autres) row(o.label, o.amount);
    row('Total des autres sommes', ar!.autresTotal, { bold: true });
  }
  const showTotal = autres.length > 0 && a.status === 'a_payer';

  y += 34;
  const boxH = 100;
  const paid = a.status === 'payee';
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${C.ink}" stroke-width="2.5"/>`);
  els.push(text(M + 26, y + boxH / 2 + 7, paid ? 'Montant réglé' : showTotal ? 'Montant total à régler' : 'Montant à régler', { size: 20, weight: 700 }));
  const st = AVIS_STAMP[a.status] ?? AVIS_STAMP.a_payer!;
  els.push(stamp(W / 2 + 10, y + boxH / 2, st.label, st.color, 40));
  els.push(text(W - M - 26, y + boxH / 2 + 14, euro(showTotal ? ar!.total : a.amount), { size: 38, weight: 700, mono: true, anchor: 'end' }));
  y += boxH + 34;

  els.push(rule(M, y, W - M, 2));
  const foot = paid
    ? `Réglé le ${longDate(a.paid_at)} auprès de la Préfecture de police, Direction des impôts et cotisations. Merci, aucun montant n’est plus dû au titre de cette période.`
      + (autres.length ? ' Les autres sommes listées ci-dessus sont suivies séparément dans votre espace entreprise.' : '')
    : a.status === 'a_payer'
      ? `À régler auprès de la Préfecture de police, Direction des impôts et cotisations, au plus tard le ${dueLabel(a.due_at)} (heure de Paris)${showTotal ? ', impôt et autres sommes compris' : ''}. Un retard de paiement peut entraîner une pénalité.`
      : 'Cet avis n’est plus en vigueur : consultez le dernier avis dans votre espace entreprise.';
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, 'Référence à rappeler pour tout paiement', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, a.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

export const avisPath = (companyId: string, ref: string, status: string) => `${companyId}/avis/${ref}-${status}.png`;

export const SAMPLE_AVIS: AvisDoc = {
  ref: 'BI-EXEMPLE', version: 1, amount: 22099, status: 'a_payer', issued_at: '2026-11-24T10:00:00Z', due_at: '2026-11-29T22:59:59Z', paid_at: null,
  snapshot: {
    company: { name: 'Taxi G7' },
    declaration: {
      period: '2026-S47', declarant_name: 'Petrov KUSNETSOVA', submitted_at: '2026-11-23T10:00:00Z', ca: 250023, charges: 0, masse: 143865, resultat: 106158,
      impot_brut: 15140, impot: 15140, cotisations_brutes: 6959, cotisations: 6959, maj_pct: 0, majoration: 0, credit: 0, total: 22099, taux_is: 14.26, taux_cot: 4.84,
      detail: {
        cotBase: 'individuel',
        is: [{ de: 0, a: 20000, taux: 0, montant: 0 }, { de: 20000, a: 100000, taux: 17, montant: 13600 }, { de: 100000, a: 300000, taux: 25, montant: 1540 }],
        salaries: [{ nom: 'John Garcia', salaire: 60908, cotisation: 4136 }, { nom: 'Désiré Césaire', salaire: 45504, cotisation: 2550 },
          { nom: 'Tony Garcia', salaire: 22728, cotisation: 273 }, { nom: 'Moktar Belkassem', salaire: 5303, cotisation: 0 },
          { nom: 'Hakoo Santiago', salaire: 4231, cotisation: 0 }, { nom: 'Antoine Lesieur', salaire: 3032, cotisation: 0 }, { nom: 'Ilyes Tazi', salaire: 2159, cotisation: 0 }],
      },
      exoneration: null,
    },
  },
};

// ---------------------------------------------------------------------------
// Rappel de déclaration (2 h avant l'échéance) et avis de retard, même présentation que l'avis.
// ---------------------------------------------------------------------------
export interface RappelDoc {
  ref: string; company: string; period: string; deadline: string; issuedAt: string; majorationPct: number;
  lastPeriod: string | null; delaiJours: number | null;
  /** 'retard' : déclaration non déposée à l'échéance, la majoration automatique s'applique.
   *  'relance' : toujours rien quelques jours après ; 'mise_en_demeure' : toujours rien à l'échéance suivante. */
  kind?: 'rappel' | 'retard' | 'relance' | 'mise_en_demeure';
  /** Mise en demeure : délai et date limite de régularisation, majoration de taxation d'office. */
  regularisationJours?: number; regularisationAt?: string | null; officePct?: number | null;
  /** Semaines encore non déposées (la semaine en cause et, le cas échéant, la suivante). */
  missing?: string[];
}

const dateTime = (iso: string) => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')} à ${g('hour')}h${g('minute')}`;
};

export function rappelSvg(r: RappelDoc): string {
  if (r.kind === 'retard') return retardSvg(r);
  if (r.kind === 'relance' || r.kind === 'mise_en_demeure') return overdueSvg(r);
  const W = 1000, M = 64, inner = W - 2 * M;
  const end = new Date(new Date(r.deadline).getTime() - 60_000).toISOString();
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · IMPÔTS ET COTISATIONS' }, 'RAPPEL DE DÉCLARATION', r.ref,
    `Émis le ${longDate(r.issuedAt)}`, M);
  let y = y0 + 44;
  const half = inner / 2;
  const f1 = field(M, y, 'Entreprise', r.company, half - 20), f2 = field(M + half, y, 'Période à déclarer', weekLabel(r.period), half - 20);
  els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  const f3 = field(M, y, 'Échéance', `${dateTime(end)} (heure de Paris)`, half - 20), f4 = field(M + half, y, 'Statut', 'Aucune déclaration reçue', half - 20);
  els.push(...f3.els, ...f4.els); y += Math.max(f3.h, f4.h) + 10;

  els.push(rule(M, y, W - M));
  const row = (label: string, value: string, color: string = C.ink, bold = false) => {
    y += 36;
    els.push(text(M, y, label, { size: 17, weight: bold ? 700 : 400, fill: bold ? C.ink : C.muted }));
    els.push(text(W - M, y, value, { size: 17, weight: bold ? 700 : 400, anchor: 'end', fill: color }));
    y += 16; els.push(rule(M, y, W - M));
  };
  row('Dernière déclaration déposée', r.lastPeriod ? weekLabel(r.lastPeriod) : 'Aucune');
  if (r.delaiJours != null) row('Délai de dépôt', `${r.delaiJours} jour${r.delaiJours > 1 ? 's' : ''} après la fin de la semaine`);
  row('Majoration en cas de retard', r.majorationPct ? pct(r.majorationPct) : 'Aucune', r.majorationPct ? C.red : C.ink);
  row('Semaine sans activité', 'À déclarer aussi (« Aucune activité sur la période »)');

  y += 34;
  const boxH = 100;
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${C.ink}" stroke-width="2.5"/>`);
  els.push(text(M + 26, y + boxH / 2 - 6, 'À déposer avant le', { size: 20, weight: 700 }));
  els.push(text(M + 26, y + boxH / 2 + 22, 'heure de Paris', { size: 14, fill: C.muted }));
  els.push(stamp(M + inner * 0.43, y + boxH / 2, 'À DÉCLARER', C.orange, 24));
  els.push(text(W - M - 26, y + boxH / 2 + 12, dateTime(end).replace(' à ', ' · '), { size: 26, weight: 700, mono: true, anchor: 'end' }));
  y += boxH + 34;

  els.push(rule(M, y, W - M, 2));
  const foot = `Déposez votre déclaration dans votre espace entreprise, onglet « Déclarations », avant le ${dateTime(end)}. `
    + (r.majorationPct ? `Passé ce délai, une majoration de retard de ${pct(r.majorationPct)} s’applique au montant dû.` : 'Passé ce délai, la déclaration est signalée comme manquante.')
    + ' Si la déclaration a été déposée entre-temps, ne tenez pas compte de ce rappel.';
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, 'Référence du rappel', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, r.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

// Déclaration non déposée dans le délai : la majoration automatique s'applique.
function retardSvg(r: RappelDoc): string {
  const W = 1000, M = 64, inner = W - 2 * M;
  const end = new Date(new Date(r.deadline).getTime() - 60_000).toISOString();
  const maj = r.majorationPct ? `+ ${pct(r.majorationPct)}` : 'Aucune';
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · IMPÔTS ET COTISATIONS' }, 'DÉCLARATION EN RETARD', r.ref,
    `Émis le ${longDate(r.issuedAt)}`, M);
  let y = y0 + 44;
  const half = inner / 2;
  const f1 = field(M, y, 'Entreprise', r.company, half - 20), f2 = field(M + half, y, 'Période non déclarée', weekLabel(r.period), half - 20);
  els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  const f3 = field(M, y, 'Date limite dépassée', `${dateTime(end)} (heure de Paris)`, half - 20), f4 = field(M + half, y, 'Statut', 'Non déposée dans le délai', half - 20);
  els.push(...f3.els, ...f4.els); y += Math.max(f3.h, f4.h) + 10;

  els.push(rule(M, y, W - M));
  const row = (label: string, value: string, color: string = C.ink, bold = false) => {
    y += 36;
    els.push(text(M, y, label, { size: 17, weight: bold ? 700 : 400, fill: bold ? C.ink : C.muted }));
    els.push(text(W - M, y, value, { size: 17, weight: bold ? 700 : 400, anchor: 'end', fill: color }));
    y += 16; els.push(rule(M, y, W - M));
  };
  row('Dernière déclaration déposée', r.lastPeriod ? weekLabel(r.lastPeriod) : 'Aucune');
  if (r.delaiJours != null) row('Délai de dépôt', `${r.delaiJours} jour${r.delaiJours > 1 ? 's' : ''} après la fin de la semaine`);
  row('Majoration automatique', r.majorationPct ? `${pct(r.majorationPct)} du montant dû` : 'Aucune', r.majorationPct ? C.red : C.ink, true);
  row('Dépôt', 'À faire sans attendre, onglet « Déclarations »');

  y += 34;
  const boxH = 100;
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${C.red}" stroke-width="2.5"/>`);
  els.push(text(M + 26, y + boxH / 2 - 6, 'Majoration appliquée', { size: 20, weight: 700 }));
  els.push(text(M + 26, y + boxH / 2 + 22, 'dépôt après la date limite', { size: 14, fill: C.muted }));
  els.push(stamp(M + inner * 0.47, y + boxH / 2, 'MAJORATION', C.red, 24));
  els.push(text(W - M - 26, y + boxH / 2 + 12, maj, { size: 30, weight: 700, mono: true, anchor: 'end', fill: r.majorationPct ? C.red : C.ink }));
  y += boxH + 34;

  els.push(rule(M, y, W - M, 2));
  const foot = `Votre déclaration ${weekLabel(r.period)} n’a pas été déposée avant la date limite du ${dateTime(end)}. `
    + (r.majorationPct
      ? `La majoration automatique de ${pct(r.majorationPct)} s’applique donc au montant dû pour cette période, quel que soit le jour du dépôt. `
      : 'La déclaration est signalée comme manquante. ')
    + 'Déposez-la dès que possible depuis votre espace entreprise, onglet « Déclarations ». En l’absence de dépôt, les Finances publiques peuvent procéder à une taxation d’office.';
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, 'Référence de l’avis de retard', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, r.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

// Relance (quelques jours après la date limite) et mise en demeure (à la date limite suivante).
function overdueSvg(r: RappelDoc): string {
  const demeure = r.kind === 'mise_en_demeure';
  const W = 1000, M = 64, inner = W - 2 * M;
  const end = new Date(new Date(r.deadline).getTime() - 60_000).toISOString();
  const color = demeure ? C.red : C.orange;
  const { els, y: y0 } = header(W, { embleme: 'GRAND PARIS', entete: 'PRÉFECTURE DE POLICE · IMPÔTS ET COTISATIONS' },
    demeure ? 'MISE EN DEMEURE DE DÉCLARER' : 'RELANCE · DÉCLARATION EN RETARD', r.ref, `Émis le ${longDate(r.issuedAt)}`, M);
  let y = y0 + 44;
  const half = inner / 2;
  const f1 = field(M, y, 'Entreprise', r.company, half - 20), f2 = field(M + half, y, 'Période non déclarée', weekLabel(r.period), half - 20);
  els.push(...f1.els, ...f2.els); y += Math.max(f1.h, f2.h) + 14;
  const f3 = field(M, y, 'Date limite dépassée', `${dateTime(end)} (heure de Paris)`, half - 20),
    f4 = field(M + half, y, 'Statut', demeure ? 'Toujours non déposée · mise en demeure' : 'Toujours non déposée · relance', half - 20);
  els.push(...f3.els, ...f4.els); y += Math.max(f3.h, f4.h) + 10;

  els.push(rule(M, y, W - M));
  const row = (label: string, value: string, c: string = C.ink, bold = false) => {
    y += 36;
    els.push(text(M, y, label, { size: 17, weight: bold ? 700 : 400, fill: bold ? C.ink : C.muted }));
    els.push(text(W - M, y, value, { size: 17, weight: bold ? 700 : 400, anchor: 'end', fill: c }));
    y += 16; els.push(rule(M, y, W - M));
  };
  const missing = (r.missing ?? []).length ? r.missing! : [r.period];
  row('Dernière déclaration déposée', r.lastPeriod ? weekLabel(r.lastPeriod) : 'Aucune');
  row(missing.length > 1 ? 'Semaines non déposées' : 'Semaine non déposée', missing.map((m) => `Semaine ${Number(m.split('-S')[1] ?? 0)}`).join(', '), C.red);
  row('Majoration de retard', r.majorationPct ? `${pct(r.majorationPct)} du montant dû` : 'Aucune', r.majorationPct ? C.red : C.ink);
  if (demeure) row('Taxation d’office', r.officePct != null ? `Majoration de ${pct(r.officePct)}` : 'Possible', C.red, true);
  else row('Prochaine étape', 'Mise en demeure à la date limite suivante', C.ink, true);

  y += 34;
  const boxH = 100;
  els.push(`<rect x="${M}" y="${y}" width="${inner}" height="${boxH}" fill="none" stroke="${color}" stroke-width="2.5"/>`);
  if (demeure) {
    const days = r.regularisationJours ?? 3;
    els.push(text(M + 26, y + boxH / 2 - 6, 'Régularisation', { size: 20, weight: 700 }));
    els.push(text(M + 26, y + boxH / 2 + 22, `sous ${days} jour${days > 1 ? 's' : ''}`, { size: 14, fill: C.muted }));
    els.push(stamp(M + inner * 0.45, y + boxH / 2, 'MISE EN DEMEURE', C.red, 22));
    els.push(text(W - M - 26, y + boxH / 2 + 12, r.regularisationAt ? dateTime(new Date(new Date(r.regularisationAt).getTime() - 60_000).toISOString()).replace(' à ', ' · ') : `${days} jours`,
      { size: 24, weight: 700, mono: true, anchor: 'end', fill: C.red }));
  } else {
    els.push(text(M + 26, y + boxH / 2 - 6, 'Déclaration attendue', { size: 20, weight: 700 }));
    els.push(text(M + 26, y + boxH / 2 + 22, 'à déposer sans attendre', { size: 14, fill: C.muted }));
    els.push(stamp(M + inner * 0.47, y + boxH / 2, 'RELANCE', C.orange, 24));
    els.push(text(W - M - 26, y + boxH / 2 + 12, `Semaine ${Number(r.period.split('-S')[1] ?? 0)}`, { size: 26, weight: 700, mono: true, anchor: 'end', fill: C.orange }));
  }
  y += boxH + 34;

  els.push(rule(M, y, W - M, 2));
  const foot = demeure
    ? `Malgré l’avis de retard et la relance, votre déclaration ${weekLabel(r.period)} n’a toujours pas été déposée et la date limite de la déclaration suivante est passée. `
      + `Vous êtes mis en demeure de la déposer depuis votre espace entreprise, onglet « Déclarations », ${r.regularisationAt ? `avant le ${dateTime(new Date(new Date(r.regularisationAt).getTime() - 60_000).toISOString())}` : 'sans délai'}. `
      + `À défaut, les Finances publiques peuvent procéder à une taxation d’office${r.officePct != null ? ` assortie d’une majoration de ${pct(r.officePct)}` : ''}. `
      + 'Si la déclaration a été déposée entre-temps, ne tenez pas compte de ce courrier.'
    : `Votre déclaration ${weekLabel(r.period)} n’a toujours pas été déposée alors que la date limite du ${dateTime(end)} est dépassée. `
      + (r.majorationPct ? `La majoration de retard de ${pct(r.majorationPct)} s’applique au montant dû. ` : '')
      + 'Déposez-la dès que possible depuis votre espace entreprise, onglet « Déclarations ». Sans dépôt avant la date limite de la déclaration suivante, une mise en demeure vous sera adressée.';
  for (const l of wrapText(foot, 14.5, inner)) { y += 24; els.push(text(M, y, l, { size: 14.5, fill: C.muted })); }
  y += 34;
  els.push(text(M, y, demeure ? 'Référence de la mise en demeure' : 'Référence de la relance', { size: 14.5, weight: 700 }));
  y += 26; els.push(text(M, y, r.ref, { size: 18, weight: 700, mono: true }));
  els.push(emblem(W - M - 34, y - 18, 30));
  return frame(W, y + 66, els);
}

export const SAMPLE_RAPPEL: RappelDoc = {
  ref: 'RD-2026S48-EXEMPLE', company: 'Taxi G7', period: '2026-S48', deadline: '2026-12-02T23:00:00Z', issuedAt: '2026-12-01T17:00:00Z',
  majorationPct: 10, lastPeriod: '2026-S47', delaiJours: 2,
};

export const SAMPLE_RETARD: RappelDoc = { ...SAMPLE_RAPPEL, kind: 'retard', ref: 'DR-2026S48-EXEMPLE', issuedAt: '2026-12-02T23:05:00Z' };
export const SAMPLE_RELANCE: RappelDoc = { ...SAMPLE_RAPPEL, kind: 'relance', ref: 'RR-2026S48-EXEMPLE', issuedAt: '2026-12-05T23:00:00Z', missing: ['2026-S48'] };
export const SAMPLE_DEMEURE: RappelDoc = {
  ...SAMPLE_RAPPEL, kind: 'mise_en_demeure', ref: 'MD-2026S48-EXEMPLE', issuedAt: '2026-12-08T23:00:00Z', missing: ['2026-S48', '2026-S49'],
  regularisationJours: 3, regularisationAt: '2026-12-12T23:00:00Z', officePct: 40,
};
