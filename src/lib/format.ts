import { frDate, frDateTime } from '@shared/dates.ts';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export const formatEuro = (n: number | null | undefined) => (n == null ? '—' : eur.format(n));
export const formatDateTime = (s: string | null | undefined) => (s ? frDateTime(s) : '—');
/** Toutes les dates du site : jj/mm/aaaa. */
export const formatDate = (s: string | null | undefined) => (s ? frDate(s) : '—');

/** Jours couverts par la période « AAAA-Snn » pour une semaine commençant le jour `ws`
 *  (1 = lundi … 7 = dimanche) : la semaine se termine au plus tard le dimanche de la semaine ISO. */
export function periodDays(p: string, ws = 1): { start: string; end: string } | null {
  const m = /^(\d{4})-S(\d{2})$/.exec(p);
  if (!m) return null;
  // Lundi de la semaine ISO (même calcul que le serveur).
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
  const mon = new Date(jan4); mon.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (Number(m[2]) - 1) * 7);
  const end = new Date(mon); end.setUTCDate(mon.getUTCDate() + ((ws + 5) % 7));
  const start = new Date(end); start.setUTCDate(end.getUTCDate() - 6);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
/** « 2026-S47 » → « Semaine 47 de 2026 (16/11/2026 – 22/11/2026) » (dates selon la semaine de l'entreprise). */
export function formatPeriod(p: string, ws = 1): string {
  const d = periodDays(p, ws);
  if (!d) return p;
  return `Semaine ${Number(p.slice(6))} de ${p.slice(0, 4)} (${frDate(d.start)} – ${frDate(d.end)})`;
}
/** Période d'une déclaration : dates figées dans la déclaration quand elles existent. */
export function formatDeclPeriod(d: { period: string; period_start?: string | null; period_end?: string | null }): string {
  if (!d.period_start || !d.period_end) return formatPeriod(d.period);
  return `Semaine ${Number(d.period.slice(6))} de ${d.period.slice(0, 4)} (${frDate(d.period_start)} – ${frDate(d.period_end)})`;
}
export const WEEK_STARTS = [
  { v: 1, label: 'du lundi au dimanche' }, { v: 2, label: 'du mardi au lundi' }, { v: 3, label: 'du mercredi au mardi' }, { v: 4, label: 'du jeudi au mercredi' },
  { v: 5, label: 'du vendredi au jeudi' }, { v: 6, label: 'du samedi au vendredi' }, { v: 7, label: 'du dimanche au samedi' },
];

/** Clé d'idempotence pour éviter les doubles soumissions. */
export function idempotencyKey(): string {
  return crypto.randomUUID();
}

/** SIREN « 732 829 320 », SIRET « 732 829 320 00074 ». */
export const formatSiren = (v?: string | null) => (v ? v.replace(/^(\d{3})(\d{3})(\d{3})(\d*)$/, (_m, a: string, b: string, c: string, d: string) => `${a} ${b} ${c}${d ? ` ${d}` : ''}`) : '—');
