import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { Alert, EmptyState } from '@/components/ui/Feedback';
import { Spinner } from '@/components/ui/Spinner';
import { supabase } from '@/lib/supabase';
import { unwrap, useQuery } from '@/lib/useQuery';
import { formatPeriod } from '@/lib/format';

interface Row { rang: number; name: string; hours: number; weeks: number; grade: string | null; photo_path: string | null; avatar_url: string | null }
interface Ranking { week: { period: string; rows: Row[] }; month: { month: string; periods: string[]; rows: Row[] }; all: { rows: Row[] } }
type Tab = 'week' | 'month' | 'all';

const hours = (h: number) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(h)} h`;
const MEDAL = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-800', 'bg-orange-400 text-orange-950'];
const STEP = ['h-24', 'h-16', 'h-12'];
const monthLabel = (m: string) => {
  const s = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Classement des agents les plus présents (heures de service saisies en paie). */
export function PresenceRanking() {
  const [tab, setTab] = useState<Tab>('week');
  const q = useQuery(async () => unwrap(await supabase.rpc('presence_ranking', { p_limit: 10 })) as Ranking, []);
  const d = q.data;
  const tabs: [Tab, string][] = [['week', 'Semaine passée'], ['month', 'Ce mois'], ['all', 'Général']];
  const rows = d ? d[tab].rows : [];
  const sub = !d ? '' : tab === 'week' ? formatPeriod(d.week.period) : tab === 'month' ? `${monthLabel(d.month.month)} · ${d.month.periods.length} semaines` : 'Depuis le début';

  return (
    <Card title="Agents les plus présents" icon={<Trophy />} description="Heures de service saisies en paie.">
      <div role="tablist" aria-label="Période" className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-surface-2 p-1">
        {tabs.map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded-md px-2 py-1.5 text-sm ${tab === t ? 'bg-surface font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{label}</button>
        ))}
      </div>
      {q.error && <Alert tone="danger">{q.error}</Alert>}
      {q.loading && !d ? <Spinner /> : rows.length === 0 ? <EmptyState title="Aucune heure saisie pour cette période" /> : (
        <>
          <p className="mb-3 text-xs text-muted">{sub}</p>
          {tab === 'week' && <Podium rows={rows.slice(0, 3)} />}
          <ol className="divide-y divide-border">
            {rows.slice(tab === 'week' ? 3 : 0).map((r) => (
              <li key={`${r.rang}-${r.name}`} className="flex items-center gap-3 py-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${r.rang <= 3 ? MEDAL[r.rang - 1] : 'bg-surface-2 text-muted'}`}>{r.rang}</span>
                <Avatar name={r.name} photoPath={r.photo_path} fallbackUrl={r.avatar_url} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  {r.grade && <span className="block truncate text-xs text-muted">{r.grade}</span>}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-semibold tabular-nums">{hours(r.hours)}</span>
                  {tab !== 'week' && <span className="block text-[11px] text-muted">{r.weeks} sem.</span>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}

function Podium({ rows }: { rows: Row[] }) {
  // Ordre d'affichage : 2e, 1er, 3e.
  const order = [rows[1], rows[0], rows[2]];
  return (
    <div className="mb-4 grid grid-cols-3 items-end gap-2">
      {order.map((r, i) => r ? (
        <div key={r.name} className="flex min-w-0 flex-col items-center text-center">
          <Avatar name={r.name} photoPath={r.photo_path} fallbackUrl={r.avatar_url} size={r.rang === 1 ? 'lg' : 'md'} />
          <span className="mt-1.5 line-clamp-2 w-full break-words text-xs font-semibold sm:text-sm">{r.name}</span>
          <span className="text-xs tabular-nums text-muted">{hours(r.hours)}</span>
          <div className={`mt-1.5 flex w-full items-start justify-center rounded-t-lg pt-2 ${STEP[Math.min(r.rang, 3) - 1]} ${MEDAL[Math.min(r.rang, 3) - 1]}`}>
            <span className="text-lg font-bold">{r.rang}</span>
          </div>
        </div>
      ) : <div key={`vide-${i}`} />)}
    </div>
  );
}
