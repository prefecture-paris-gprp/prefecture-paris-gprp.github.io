import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { SelectField } from '@/components/ui/Field';
import { formatDateTime, formatEuro, formatPeriod } from '@/lib/format';
import { addWeeks, periodOf } from '@/lib/period';

type Statut = 'deposee' | 'a_deposer' | 'en_retard' | 'dispensee' | 'fermee' | 'non_concernee';
interface Row {
  id: string; code: string; nom: string; dirigeant: string | null; statut: Statut; manquantes: string[];
  declaration: { id: string; ref: string; statut: 'submitted' | 'validated'; retard: boolean; total: number; deposeeLe: string } | null;
}
interface Tracking { period: string; deadline: string; open: boolean; current: string; rows: Row[] }

const STATUT: Record<Statut, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  en_retard: { label: 'En retard', tone: 'danger' }, a_deposer: { label: 'À déposer', tone: 'warning' }, deposee: { label: 'Déclarée', tone: 'success' },
  dispensee: { label: 'Dispensée', tone: 'info' }, fermee: { label: 'Fermeture administrative', tone: 'neutral' }, non_concernee: { label: 'Pas encore concernée', tone: 'neutral' },
};
const FILTRES: { v: 'tous' | Statut; label: string }[] = [
  { v: 'tous', label: 'Toutes' }, { v: 'en_retard', label: 'En retard' }, { v: 'a_deposer', label: 'À déposer' }, { v: 'deposee', label: 'Déclarées' }, { v: 'dispensee', label: 'Dispensées' },
];
const PLURIEL = { deposee: 'Déclarées', a_deposer: 'À déposer', en_retard: 'En retard', dispensee: 'Dispensées' } as const;
const short = (p: string) => `S${p.slice(-2)}`;

/** Finances publiques : qui a déclaré la semaine, qui doit encore le faire, qui est en retard. */
export function DeclarationTrackingPage() {
  const current = useMemo(() => addWeeks(periodOf(new Date()), -1), []);
  const weeks = useMemo(() => Array.from({ length: 9 }, (_, i) => addWeeks(current, -i)), [current]);
  const [period, setPeriod] = useState(current);
  const [filtre, setFiltre] = useState<'tous' | Statut>('tous');
  const q = useQuery(async () => unwrap(await supabase.rpc('declaration_tracking', { p_period: period })) as Tracking, [period]);
  return (
    <>
      <PageHeader eyebrow="Finances publiques" title="Suivi des déclarations"
        subtitle="Pour chaque entreprise active : déclaration déposée, à déposer avant l’échéance, ou en retard." />
      <div className="mb-4 sm:max-w-md">
        <SelectField label="Semaine" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {weeks.map((w) => <option key={w} value={w}>{formatPeriod(w)}{w === current ? ' · à déclarer' : ''}</option>)}
        </SelectField>
      </div>
      <AsyncView state={q}>{(t) => {
        const count = (s: Statut) => t.rows.filter((r) => r.statut === s).length;
        const rows = t.rows.filter((r) => filtre === 'tous' ? r.statut !== 'non_concernee' : r.statut === filtre);
        const late = t.rows.filter((r) => r.manquantes.length > 0).length;
        return (
          <div className="space-y-4">
            <Alert tone={t.open ? 'info' : 'warning'}>
              {t.open ? <>Échéance de la {formatPeriod(t.period).toLowerCase()} : <strong>{formatDateTime(t.deadline)}</strong>. Les entreprises qui n’auront pas déclaré passeront en retard.</>
                : <>Échéance passée depuis le {formatDateTime(t.deadline)} : les déclarations manquantes sont en retard.</>}
            </Alert>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['deposee', 'a_deposer', 'en_retard', 'dispensee'] as const).map((s) => (
                <button key={s} onClick={() => setFiltre(filtre === s ? 'tous' : s)}
                  className={`rounded-xl border p-3 text-left ${filtre === s ? 'border-primary ring-1 ring-primary' : 'border-border'} bg-surface`}>
                  <p className="text-xs text-muted">{PLURIEL[s]}</p><p className="text-2xl font-bold">{count(s)}</p>
                </button>))}
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtre">
              {FILTRES.map((f) => (
                <button key={f.v} role="tab" aria-selected={filtre === f.v} onClick={() => setFiltre(f.v)}
                  className={`rounded-full border px-3 py-1 text-sm ${filtre === f.v ? 'border-primary bg-primary text-white' : 'border-border text-muted hover:text-ink'}`}>{f.label}</button>))}
            </div>
            {late > 0 && filtre === 'tous' && <p className="text-sm text-muted">{late} entreprise{late > 1 ? 's ont' : ' a'} aussi des semaines précédentes non déclarées (8 dernières semaines).</p>}
            <Card padded={false}>
              {rows.length === 0 ? <p className="p-4 text-sm text-muted">Aucune entreprise.</p> : (
                <ul className="divide-y divide-border">
                  {rows.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 p-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <Link to={`/entreprise/${r.id}?onglet=declarations`} className="font-semibold text-primary hover:underline">{r.nom}</Link>
                        <span className="ml-2 whitespace-nowrap font-mono text-xs text-muted">{r.code}</span>
                        {r.dirigeant && <p className="text-xs text-muted">{r.dirigeant}</p>}
                        {r.declaration && <p className="text-xs text-muted">
                          <Link to={`/fiscalite/declarations/${r.declaration.id}`} className="hover:underline">{r.declaration.ref}</Link>
                          {' · '}déposée le {formatDateTime(r.declaration.deposeeLe)} · {formatEuro(r.declaration.total)}
                          {r.declaration.statut === 'submitted' ? ' · à valider' : ''}</p>}
                        {r.manquantes.length > 0 && <p className="text-xs font-medium text-red-700">Aussi non déclarées : {r.manquantes.map(short).join(', ')}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={STATUT[r.statut].tone}>{STATUT[r.statut].label}</Badge>
                        {r.declaration?.retard && <Badge tone="warning">Déposée en retard</Badge>}
                      </div>
                    </li>))}
                </ul>)}
            </Card>
          </div>
        );
      }}</AsyncView>
    </>
  );
}
