import { useState } from 'react';
import { CalendarClock, Download, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { DataTable } from '@/components/ui/DataTable';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatDateTime, formatEuro, formatSiren } from '@/lib/format';
import { periodRange } from '@/lib/period';
import { Kpi } from '@/features/mgmt/ui';
import { currentToBulletin, downloadCsv, KIND_LIST, KINDS, type Association, type Bulletin, type WeekData } from './api';

const weekNo = (p: string) => `Semaine ${Number(p.slice(6))} · ${p.slice(0, 4)}`;
const csvCell = (v: string | number) => (typeof v === 'number' ? String(v) : `"${v.replace(/"/g, '""')}"`);

/** Fonctionnement à la semaine : semaine en cours + bulletins financiers hebdomadaires (émis automatiquement chaque semaine écoulée). */
export function Bulletins({ a, version }: { a: Association; version: number }) {
  const [open, setOpen] = useState<Bulletin | null>(null);
  const q = useQuery(async () => {
    await supabase.rpc('association_bulletins_sync', { p_assoc: a.id });
    const [b, c] = await Promise.all([
      supabase.from('association_bulletins').select('*').eq('association_id', a.id).order('period_start', { ascending: false }),
      supabase.rpc('association_week_current', { p_assoc: a.id }),
    ]);
    return { list: unwrap(b) as Bulletin[], current: currentToBulletin(unwrap(c) as WeekData & Omit<Bulletin, 'data'>) };
  }, [a.id, version]);
  return (
    <AsyncView state={q}>{({ list, current }) => (
      <div className="space-y-6">
        <Card title={`Semaine en cours — ${weekNo(current.period)}`} icon={<CalendarClock />}
          actions={<Button size="sm" variant="secondary" onClick={() => setOpen(current)}>Voir le détail</Button>}>
          <p className="mb-3 text-sm text-muted">{periodRange(current.period)}. Le bulletin de cette semaine sera arrêté automatiquement lundi à 00 h ;
            une opération se saisit dans la semaine où elle a lieu.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Solde d’ouverture" value={formatEuro(current.solde_debut)} />
            <Kpi label="Entrées" value={formatEuro(current.entrees)} tone="success" hint={`${current.data.operations.filter((o) => !o.cancelled).length} opération(s)`} />
            <Kpi label="Dépenses" value={formatEuro(current.depenses)} hint={current.regularisations ? `régularisations : ${formatEuro(current.regularisations)}` : undefined} />
            <Kpi label="Solde actuel" value={formatEuro(current.solde_fin)} tone={current.solde_fin < 0 ? 'danger' : 'default'} />
          </div>
        </Card>
        {list.length === 0 && <Alert tone="info" title="Aucun bulletin pour l’instant">Le premier bulletin financier sera émis à la fin de la première semaine de l’association.</Alert>}
        {list.length > 0 && (
          <DataTable rows={list} rowKey={(b) => b.id ?? b.period} onRowClick={setOpen} empty="Aucun bulletin"
            toolbar={<Button size="sm" variant="secondary" onClick={() => downloadCsv(`${a.code}-bulletins.csv`, [
              ['Semaine', 'Du', 'Au', 'Référence', 'Solde d’ouverture', 'Entrées', 'Dépenses', 'Régularisations', 'Solde de clôture', 'Émis le'],
              ...list.map((b) => [b.period, b.period_start.slice(0, 10), b.period_end.slice(0, 10), b.ref ?? '', b.solde_debut, b.entrees, b.depenses, b.regularisations, b.solde_fin, b.generated_at ?? '']),
            ].map((r) => r.map(csvCell).join(';')).join('\n'))}><Download /> Exporter</Button>}
            columns={[
              { key: 'p', header: 'Semaine', value: (b) => b.period, render: (b) => <><span className="font-medium">{weekNo(b.period)}</span><span className="block text-xs text-muted">{periodRange(b.period)}</span></> },
              { key: 'f', header: 'Solde de clôture', value: (b) => b.solde_fin, className: 'text-right',
                render: (b) => <span className={`tabular font-medium ${b.solde_fin < 0 ? 'text-danger' : ''}`}>{formatEuro(b.solde_fin)}</span> },
              { key: 'e', header: 'Entrées', value: (b) => b.entrees, className: 'text-right', render: (b) => <span className="tabular">{formatEuro(b.entrees)}</span> },
              { key: 'd', header: 'Dépenses', value: (b) => b.depenses, className: 'text-right', render: (b) => <span className="tabular">{formatEuro(b.depenses)}</span> },
              { key: 'r', header: 'Réf.', value: (b) => b.ref ?? '', render: (b) => <span className="font-mono text-xs">{b.ref}</span> },
            ]} />)}
        {open && <BulletinModal a={a} b={open} onClose={() => setOpen(null)} />}
      </div>
    )}</AsyncView>
  );
}

function BulletinModal({ a, b, onClose }: { a: Association; b: Bulletin; onClose: () => void }) {
  const live = !b.ref;
  const kinds = KIND_LIST.filter((k) => b.data.par_type[k]);
  return (
    <Modal open size="lg" title={live ? 'Semaine en cours (aperçu)' : 'Bulletin financier hebdomadaire'} onClose={onClose}
      footer={<Button onClick={() => window.print()}><Printer /> Imprimer / PDF</Button>}>
      <div className="print-area space-y-4 rounded-lg border border-border bg-white p-4 text-sm text-ink sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted">Bulletin financier hebdomadaire</p>
            <p className="text-lg font-semibold">{a.name}</p>
            {a.rna && <p className="font-mono text-xs">RNA {a.rna} · SIRET {formatSiren(a.siret)}</p>}
          </div>
          <div className="text-right">
            <p className="font-semibold">{weekNo(b.period)}</p>
            <p className="text-xs text-muted">{periodRange(b.period)}</p>
            {live ? <Badge tone="warning">Non arrêté</Badge> : <p className="font-mono text-xs">{b.ref}</p>}
          </div>
        </div>
        <table className="w-full"><tbody className="divide-y divide-border">
          <Row l="Solde d’ouverture" v={b.solde_debut} />
          <Row l="Entrées de la semaine" v={b.entrees} />
          <Row l="Dépenses de la semaine" v={-b.depenses} />
          {b.regularisations !== 0 && <Row l="Régularisations (annulations d’opérations de semaines closes)" v={b.regularisations} />}
          <Row l={live ? 'Solde actuel' : 'Solde de clôture'} v={b.solde_fin} strong />
        </tbody></table>
        {kinds.length > 0 && (
          <div><p className="mb-1 font-semibold">Par type</p>
            <ul className="grid gap-x-6 sm:grid-cols-2">{kinds.map((k) => (
              <li key={k} className="flex justify-between py-0.5"><span>{KINDS[k].l} ({b.data.par_type[k]!.n})</span>
                <span className="tabular">{KINDS[k].entree ? '' : '−'}{formatEuro(b.data.par_type[k]!.total)}</span></li>))}</ul></div>)}
        <div><p className="mb-1 font-semibold">Opérations ({b.data.operations.length})</p>
          {b.data.operations.length === 0 ? <p className="text-muted">Aucune opération cette semaine.</p> : (
            <ul className="divide-y divide-border">{b.data.operations.map((o) => (
              <li key={o.ref} className={`flex items-start justify-between gap-3 py-1 ${o.cancelled ? 'opacity-60' : ''}`}>
                <span className="min-w-0"><span className={o.cancelled ? 'line-through' : ''}>{o.label}</span>
                  <span className="block text-xs text-muted">{formatDateTime(o.occurred_at)} · {KINDS[o.kind].l}{o.counterparty ? ` · ${o.counterparty}` : ''} · {o.ref}
                    {o.cancelled ? ` · annulée${o.cancel_reason ? ` (${o.cancel_reason})` : ''}` : ''}</span></span>
                <span className={`tabular shrink-0 ${o.cancelled ? 'line-through' : KINDS[o.kind].entree ? '' : 'text-danger'}`}>{KINDS[o.kind].entree ? '' : '−'}{formatEuro(o.amount)}</span>
              </li>))}</ul>)}
        </div>
        {b.data.regularisations_detail.length > 0 && (
          <div><p className="mb-1 font-semibold">Régularisations</p>
            <ul className="divide-y divide-border">{b.data.regularisations_detail.map((o) => (
              <li key={o.ref} className="flex items-start justify-between gap-3 py-1">
                <span className="min-w-0">{o.label}<span className="block text-xs text-muted">Opération {o.ref} du {formatDateTime(o.occurred_at)}, annulée le {o.cancelled_at ? formatDateTime(o.cancelled_at) : '—'}
                  {o.cancel_reason ? ` (${o.cancel_reason})` : ''}</span></span>
                <span className="tabular shrink-0">{KINDS[o.kind].entree ? '−' : '+'}{formatEuro(o.amount)}</span>
              </li>))}</ul></div>)}
        <p className="text-xs text-muted">Membres actifs en fin de semaine : {b.data.membres.actifs} · adhésions : {b.data.membres.adhesions} · sorties : {b.data.membres.sorties}</p>
        <p className="border-t border-border pt-2 text-xs text-muted">
          {live ? 'Aperçu : les montants évoluent jusqu’à la fin de la semaine.' : `Bulletin arrêté à la fin de la semaine et émis le ${formatDateTime(b.generated_at ?? '')} ; il ne peut plus être modifié.`}
        </p>
      </div>
    </Modal>
  );
}

function Row({ l, v, strong }: { l: string; v: number; strong?: boolean }) {
  return <tr className={strong ? 'font-semibold' : ''}><td className="py-1.5 pr-3">{l}</td>
    <td className={`tabular py-1.5 text-right ${v < 0 ? 'text-danger' : ''}`}>{formatEuro(v)}</td></tr>;
}
