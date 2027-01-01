import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { History, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { TextField } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/format';
import { ETATS, INFRACTIONS, avecDuree, dureeText, etat, type Decision, type DureeUnite, type Infraction } from './model';

export interface HistEntry {
  id: string; ref: string; holder_name: string; holder_birth: string | null; permit_number: string | null; infraction: Infraction; facts: string | null;
  retained_at: string; place: string | null; service: string | null; officer: string | null; status: 'en_attente' | 'traitee'; decision: Decision | null;
  suspension_amount: number | null; suspension_unit: DureeUnite | null; suspension_start: string | null; suspension_end: string | null;
  decision_reasons: string | null; decided_at: string | null; lifted_at: string | null; lift_reason: string | null; origin: 'prefecture' | 'boite'; depot_motif: string | null;
}

export interface Person { key: string; name: string; births: string[]; permits: string[]; entries: HistEntry[]; suspensions: number; annulations: number; activeUntil: string | null; activeKind: 'suspension' | 'annulation' | null }

const personKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Regroupe les fiches par personne (nom sans accents ni casse), la plus récente d'abord. */
export function groupByPerson(rows: HistEntry[], now = new Date()): Person[] {
  const map = new Map<string, Person>();
  for (const r of rows) {
    const key = personKey(r.holder_name);
    let p = map.get(key);
    if (!p) { p = { key, name: r.holder_name, births: [], permits: [], entries: [], suspensions: 0, annulations: 0, activeUntil: null, activeKind: null }; map.set(key, p); }
    p.entries.push(r);
    if (r.holder_birth && !p.births.includes(r.holder_birth)) p.births.push(r.holder_birth);
    if (r.permit_number && !p.permits.includes(r.permit_number)) p.permits.push(r.permit_number);
    if (r.decision === 'suspension') p.suspensions++;
    if (r.decision === 'annulation') p.annulations++;
    const e = etat(r, now);
    if ((e === 'suspendu' || e === 'interdit') && r.suspension_end && (!p.activeUntil || r.suspension_end > p.activeUntil)) {
      p.activeUntil = r.suspension_end; p.activeKind = e === 'interdit' ? 'annulation' : 'suspension';
    }
  }
  const list = [...map.values()];
  for (const p of list) p.entries.sort((a, b) => b.retained_at.localeCompare(a.retained_at));
  return list.sort((a, b) => (b.entries[0]?.retained_at ?? '').localeCompare(a.entries[0]?.retained_at ?? ''));
}

const frBirth = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR');

/** Historique par personne des rétentions et suspensions (forces de l'ordre autorisées et Préfecture). */
export function HistoriquePage() {
  const { permisDepot, can } = useAuth();
  const allowed = permisDepot || can({ any: ['permis.read', 'permis.write', 'permis.decide'] });
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const [input, setInput] = useState(query);
  const q = useQuery(async () => (allowed && query.trim().length >= 2 ? unwrap(await supabase.rpc('permis_historique', { p_query: query.trim() })) as HistEntry[] : null), [allowed, query]);
  const people = useMemo(() => groupByPerson(q.data ?? []), [q.data]);
  if (!allowed) return <Alert tone="danger" title="Accès refusé">L’historique des rétentions est réservé aux forces de l’ordre autorisées par la Préfecture.</Alert>;
  const submit = (e: FormEvent) => { e.preventDefault(); const v = input.trim(); setParams(v ? { q: v } : {}, { replace: true }); };
  return (
    <>
      <PageHeader eyebrow="Permis de conduire" title="Historique par personne" subtitle="Toutes les rétentions et suspensions d’une personne, de la plus récente à la plus ancienne." />
      <Card padded>
        <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 sm:max-w-md"><TextField label="Nom ou n° de permis" placeholder="Ex. Jean DUPONT, AB-123-45…" value={input} onChange={(e) => setInput(e.target.value)} /></div>
          <Button type="submit" disabled={input.trim().length < 2}><Search /> Rechercher</Button>
        </form>
        {query.trim().length < 2 ? <p className="text-sm text-muted">Saisissez au moins 2 caractères du nom ou du numéro de permis.</p> : (
          <AsyncView state={q}>{() => people.length === 0 ? <p className="text-sm text-muted">Aucune rétention ni suspension pour « {query} ».</p> : (
            <div className="space-y-4">{people.map((p) => (
              <section key={p.key} className="rounded-xl border border-border">
                <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-4 py-3">
                  <History className="h-4 w-4 text-muted" /><strong>{p.name}</strong>
                  {p.births.length > 0 && <span className="text-xs text-muted">né(e) le {p.births.map(frBirth).join(' / ')}</span>}
                  {p.permits.length > 0 && <span className="font-mono text-xs text-muted">Permis {p.permits.join(', ')}</span>}
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <Badge tone="neutral">{p.entries.length} rétention{p.entries.length > 1 ? 's' : ''}</Badge>
                    <Badge tone={p.suspensions ? 'warning' : 'neutral'}>{p.suspensions} suspension{p.suspensions > 1 ? 's' : ''}</Badge>
                    {p.annulations > 0 && <Badge tone="danger">{p.annulations} annulation{p.annulations > 1 ? 's' : ''}</Badge>}
                    {p.activeUntil && <Badge tone="danger" wrap>{p.activeKind === 'annulation' ? 'Interdiction de conduire' : 'Suspendu'} jusqu’au {formatDateTime(p.activeUntil)}</Badge>}
                  </span>
                </header>
                <ol className="divide-y divide-border">{p.entries.map((r) => { const e = ETATS[etat(r)]; return (
                  <li key={r.id} className="px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{formatDateTime(r.retained_at)}</span>
                      <span>{INFRACTIONS[r.infraction] ?? r.infraction}</span><Badge tone={e.tone} wrap>{e.label}</Badge></div>
                    {avecDuree(r.decision) && r.suspension_start && r.suspension_end && (
                      <p className="mt-1"><span className="text-muted">{r.decision === 'annulation' ? 'Permis annulé, interdiction de conduire :' : 'Suspension :'}</span> {r.suspension_amount && r.suspension_unit ? `${dureeText(r.suspension_amount, r.suspension_unit)}, ` : ''}du {formatDateTime(r.suspension_start)} au {formatDateTime(r.suspension_end)}
                        {r.lifted_at ? ` — levée le ${formatDateTime(r.lifted_at)}${r.lift_reason ? ` (${r.lift_reason})` : ''}` : ''}</p>)}
                    {r.decision_reasons && <p><span className="text-muted">Motif de la décision :</span> {r.decision_reasons}</p>}
                    {r.facts && <p className="text-muted">Faits : {r.facts}</p>}
                    <p className="text-xs text-muted">{[r.ref, r.service, r.officer, r.place].filter(Boolean).join(' · ')}</p>
                  </li>); })}</ol>
              </section>))}</div>)}</AsyncView>)}
      </Card>
    </>
  );
}
