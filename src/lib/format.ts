import { frDate, frDateTime } from '@shared/dates.ts';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export const formatEuro = (n: number | null | undefined) => (n == null ? '—' : eur.format(n));
export const formatDateTime = (s: string | null | undefined) => (s ? frDateTime(s) : '—');
/** Toutes les dates du site : jj/mm/aaaa. */
export const formatDate = (s: string | null | undefined) => (s ? frDate(s) : '—');

/** « 2026-S47 » → « Semaine 47 de 2026 » */
export function formatPeriod(p: string): string {
  const m = /^(\d{4})-S(\d{2})$/.exec(p);
  if (!m) return p;
  // Lundi de la semaine ISO (même calcul que le serveur).
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
  const mon = new Date(jan4); mon.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (Number(m[2]) - 1) * 7);
  const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
  return `Semaine ${Number(m[2])} de ${m[1]} (${frDate(mon.toISOString().slice(0, 10))} – ${frDate(sun.toISOString().slice(0, 10))})`;
}

/** Clé d'idempotence pour éviter les doubles soumissions. */
export function idempotencyKey(): string {
  return crypto.randomUUID();
}

/** SIREN « 732 829 320 », SIRET « 732 829 320 00074 ». */
export const formatSiren = (v?: string | null) => (v ? v.replace(/^(\d{3})(\d{3})(\d{3})(\d*)$/, (_m, a: string, b: string, c: string, d: string) => `${a} ${b} ${c}${d ? ` ${d}` : ''}`) : '—');
