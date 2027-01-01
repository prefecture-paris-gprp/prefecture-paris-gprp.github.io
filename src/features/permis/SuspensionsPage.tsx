import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { TextField } from '@/components/ui/Field';
import { formatDateTime } from '@/lib/format';
import { INFRACTIONS, permisNorm, type Infraction } from './model';

interface Suspension { id: string; ref: string; holder_name: string; permit_number: string | null; infraction: Infraction; motif: string | null;
  suspension_start: string; suspension_end: string; service: string | null; decision: 'suspension' | 'annulation' }

/** Suspensions de permis en cours, consultables par les forces de l'ordre (les suspensions finies, levées ou annulées ne sont pas listées). */
export function SuspensionsPage() {
  const { permisDepot, can } = useAuth();
  const allowed = permisDepot || can({ any: ['permis.read', 'permis.write', 'permis.decide'] });
  const [search, setSearch] = useState('');
  const q = useQuery(async () => (allowed ? unwrap(await supabase.rpc('permis_suspensions_en_cours')) as Suspension[] : []), [allowed]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase(); const n = permisNorm(search);
    return (q.data ?? []).filter((r) => !s || r.holder_name.toLowerCase().includes(s) || (!!n && (permisNorm(r.permit_number) ?? '').includes(n)) || r.ref.toLowerCase().includes(s));
  }, [q.data, search]);
  if (!allowed) return <Alert tone="danger" title="Accès refusé">La liste des suspensions est réservée aux forces de l’ordre autorisées par la Préfecture.</Alert>;
  return (
    <>
      <PageHeader eyebrow="Permis de conduire" title="Suspensions en cours" subtitle="Permis suspendus et permis annulés avec interdiction de conduire en cours, avec le motif. Ce qui est terminé n’apparaît plus." />
      <Card padded>
        <div className="mb-4 max-w-md"><TextField label="Rechercher" placeholder="Nom, n° de permis…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <AsyncView state={q}>{() => rows.length === 0 ? <p className="text-sm text-muted">{search ? 'Aucune suspension en cours pour cette recherche.' : 'Aucune suspension en cours.'}</p> : (
          <ul className="divide-y divide-border">{rows.map((r) => (
            <li key={r.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><Link to={`/permis/historique?q=${encodeURIComponent(r.holder_name)}`} className="font-semibold hover:underline" title="Voir l’historique">{r.holder_name}</Link>{r.permit_number && <span className="font-mono text-xs text-muted">Permis {r.permit_number}</span>}
                <Badge tone="danger" wrap>{r.decision === 'annulation' ? 'Permis annulé — interdiction de conduire' : 'Suspendu'} jusqu’au {formatDateTime(r.suspension_end)}</Badge></div>
              <p className="mt-1"><span className="text-muted">Motif :</span> {INFRACTIONS[r.infraction] ?? r.infraction}{r.motif ? ` — ${r.motif}` : ''}</p>
              <p className="text-xs text-muted">{r.ref} · depuis le {formatDateTime(r.suspension_start)}{r.service ? ` · ${r.service}` : ''}</p>
            </li>))}</ul>)}</AsyncView>
      </Card>
    </>
  );
}
