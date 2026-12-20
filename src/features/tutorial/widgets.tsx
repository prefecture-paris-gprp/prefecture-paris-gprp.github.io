import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatEuro } from '@/lib/format';
import { frDate } from '@shared/dates.ts';
import { CalculationBreakdown } from '@/features/fiscal/DeclarationDetail';
import type { DeclarationPreview } from '@/types/db';
import type { PeriodInfo, TaxRules, Tranche0 } from './types';

/** « mardi 22 décembre à 23 h 59 » : la date limite est exclusive (minuit), on affiche la dernière minute utile. */
export function lastMinute(deadline: string): string {
  const d = new Date(new Date(deadline).getTime() - 60_000);
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).format(d);
  const hm = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(d).replace(':', ' h ');
  return `${day} à ${hm}`;
}

export const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-ink">{children}</strong>;
export const Muted = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted">{children}</p>;

/** Fait apparaître ses enfants l'un après l'autre. */
export function Stagger({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`tour-stagger ${className}`}>{children}</div>;
}

/** Calendrier de la semaine à déclarer, avec les vraies dates quand elles sont connues. */
export function Calendar({ info }: { info: PeriodInfo | null }) {
  if (!info) return <Muted>Les dates exactes de la semaine en cours s’affichent dans l’onglet « Imposition ».</Muted>;
  return (
    <Stagger className="grid grid-cols-3 gap-1.5 text-center text-xs">
      <div className="rounded-lg bg-surface-2 p-2"><p className="text-muted">Semaine</p><p className="font-semibold">n° {Number(info.period.split('-S')[1])}</p><p className="text-muted">du {frDate(info.start)} au {frDate(info.end)}</p></div>
      <div className="rounded-lg bg-primary-soft p-2"><p className="text-muted">Déclarable</p><p className="font-semibold">dès le lundi</p><p className="text-muted">qui suit la semaine</p></div>
      <div className={`rounded-lg p-2 ${info.open ? 'bg-warning/15' : 'bg-danger/15'}`}><p className="text-muted">Date limite</p><p className="font-semibold first-letter:uppercase">{lastMinute(info.deadline)}</p><p className="text-muted">{info.open ? 'à respecter' : 'dépassée'}</p></div>
    </Stagger>
  );
}

/** Frise du cycle d'une semaine, les étapes s'allument l'une après l'autre. */
export function Timeline({ items }: { items: { t: string; d: string }[] }) {
  return (
    <ol className="tour-timeline relative ml-2 space-y-2 border-l-2 border-border pl-4">
      {items.map((it, i) => (
        <li key={it.t} className="relative" style={{ animationDelay: `${i * 0.28}s` }}>
          <span className="tour-dot absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-surface bg-primary" style={{ animationDelay: `${i * 0.28}s` }} />
          <p className="text-sm font-semibold leading-tight">{it.t}</p><p className="text-xs text-muted">{it.d}</p>
        </li>))}
    </ol>
  );
}

/** Enchaînement de statuts sous forme de pastilles reliées par des flèches. */
export function Flow({ steps }: { steps: { l: string; tone?: 'info' | 'success' | 'warning' | 'danger' | 'neutral' }[] }) {
  const cls = { info: 'bg-primary-soft text-primary', success: 'bg-success/15 text-success', warning: 'bg-warning/15 text-warning', danger: 'bg-danger/15 text-danger', neutral: 'bg-surface-2 text-muted' };
  return (
    <Stagger className="flex flex-wrap items-center gap-1 text-xs">
      {steps.map((s, i) => (
        <span key={s.l} className="inline-flex items-center gap-1">
          {i > 0 && <ArrowRight className="h-3 w-3 text-muted" />}
          <span className={`rounded-full px-2 py-0.5 font-medium ${cls[s.tone ?? 'neutral']}`}>{s.l}</span>
        </span>))}
    </Stagger>
  );
}

/** Le bénéfice imposé, barre par barre : CA − charges − salaires. */
export function ProfitBars({ ca, charges, salaires }: { ca: number; charges: number; salaires: number }) {
  const net = ca - charges - salaires;
  const row = (label: string, v: number, color: string, i: number) => (
    <div className="grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-2 text-xs">
      <span className="text-muted">{label}</span>
      <span className="h-3 overflow-hidden rounded-full bg-surface-2"><span className={`tour-bar block h-full rounded-full ${color}`} style={{ width: `${Math.max(2, (Math.abs(v) / ca) * 100)}%`, animationDelay: `${i * 0.25}s` }} /></span>
      <span className="text-right font-medium tabular-nums">{formatEuro(v)}</span>
    </div>);
  return (
    <div className="space-y-1.5 rounded-lg border border-border p-2.5">
      {row('Chiffre d’affaires', ca, 'bg-primary', 0)}
      {row('− Charges', -charges, 'bg-warning', 1)}
      {row('− Salaires', -salaires, 'bg-warning', 2)}
      <div className="border-t border-border pt-1.5">{row('= Bénéfice imposé', net, 'bg-success', 3)}</div>
    </div>
  );
}

/** Barème par tranches, chaque tranche se remplit selon son taux. */
export function Bareme({ rows, unit = 'bénéfice' }: { rows: Tranche0[]; unit?: string }) {
  let from = 0;
  return (
    <div className="space-y-1">
      {rows.map((r, i) => {
        const label = `${formatEuro(from)} → ${r.jusqua == null ? '∞' : formatEuro(r.jusqua)}`;
        from = r.jusqua ?? from;
        return (
          <div key={i} className="grid grid-cols-[1fr_5rem_2.5rem] items-center gap-2 text-xs">
            <span className="truncate text-muted" title={`Part du ${unit} ${label}`}>{label}{r.libelle && <em> ({r.libelle})</em>}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-surface-2"><span className="tour-bar block h-full rounded-full bg-primary" style={{ width: `${Math.max(3, r.taux)}%`, animationDelay: `${i * 0.12}s` }} /></span>
            <span className="text-right font-semibold tabular-nums">{r.taux} %</span>
          </div>);
      })}
    </div>
  );
}

const DEMO = [
  { l: 'Semaine déclarée', v: 'Semaine en attente (proposée automatiquement)' },
  { l: 'Chiffre d’affaires (€)', v: '60 000' },
  { l: 'Charges (€)', v: '15 000' },
  { l: 'Salarié 1 · salaire (€)', v: 'Alex MARTIN · 6 000' },
  { l: 'Salarié 2 · salaire (€)', v: 'Sam DUBOIS · 6 000' },
  { l: 'Solde du compte (facultatif)', v: '42 500' },
  { l: 'Nom du déclarant', v: 'Votre nom RP' },
];

/** Formulaire de déclaration qui se remplit tout seul, champ après champ. */
export function FormDemo() {
  const [field, setField] = useState(0);
  const [chars, setChars] = useState(0);
  useEffect(() => {
    const cur = DEMO[field];
    if (!cur) return;
    const t = window.setTimeout(() => {
      if (chars < cur.v.length) setChars((c) => c + 1);
      else if (field < DEMO.length - 1) { setField((f) => f + 1); setChars(0); }
    }, chars < cur.v.length ? 28 : 260);
    return () => window.clearTimeout(t);
  }, [field, chars]);
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-surface-2/50 p-2.5">
      {DEMO.map((f, i) => (
        <div key={f.l} className={`transition-opacity duration-300 ${i > field ? 'opacity-30' : ''}`}>
          <p className="text-[11px] text-muted">{f.l}</p>
          <p className={`min-h-[1.6rem] rounded-md border bg-surface px-2 py-0.5 text-xs leading-5 ${i === field ? 'border-primary ring-2 ring-primary/20' : 'border-border'}`}>
            {i < field ? f.v : i === field ? <>{f.v.slice(0, chars)}<span className="tour-caret" /></> : ''}
          </p>
        </div>))}
    </div>
  );
}

/** Exemple chiffré calculé par le serveur avec les règles en vigueur (rien n'est enregistré). */
export function LiveExample({ companyId, period }: { companyId: string; period: string | null }) {
  const [res, setRes] = useState<{ p: DeclarationPreview | null; err: boolean } | null>(null);
  useEffect(() => {
    if (!period) { setRes({ p: null, err: true }); return; }
    let live = true;
    void supabase.rpc('declaration_preview', { p_company: companyId, p_period: period, p_ca: 60000, p_charges: 15000,
      p_salaries: [{ nom: 'Alex MARTIN', salaire: 6000, employee_id: null }, { nom: 'Sam DUBOIS', salaire: 6000, employee_id: null }] })
      .then(({ data, error }) => { if (live) setRes({ p: (data as DeclarationPreview | null) ?? null, err: !!error || !data }); });
    return () => { live = false; };
  }, [companyId, period]);
  if (!res) return <div className="h-24 animate-pulse rounded-lg bg-surface-2" />;
  if (res.err || !res.p) return <ProfitBars ca={60000} charges={15000} salaires={12000} />;
  return (
    <div className="tour-stagger-deep rounded-lg border border-border p-2.5 text-xs">
      <CalculationBreakdown c={res.p} />
      {res.p.late && <Muted>Cet exemple porte sur une semaine dont la date limite est passée : la majoration de retard y figure.</Muted>}
    </div>
  );
}

export function RulesFacts({ rules }: { rules: TaxRules | null }) {
  if (!rules) return null;
  return (
    <Stagger className="grid grid-cols-2 gap-1.5 text-center text-xs">
      <div className="rounded-lg bg-surface-2 p-2"><p className="text-muted">Délai de dépôt</p><p className="font-semibold">{rules.delaiJours} jour{rules.delaiJours > 1 ? 's' : ''} après la semaine</p></div>
      <div className="rounded-lg bg-danger/10 p-2"><p className="text-muted">Majoration de retard</p><p className="font-semibold">+ {rules.majoration} %</p></div>
    </Stagger>
  );
}
