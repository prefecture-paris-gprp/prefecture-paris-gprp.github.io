import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { AlertsBadge, AlertsPanel, type DeclarationAlert } from './DeclarationAlerts';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { DataTable } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime, formatEuro, formatPeriod } from '@/lib/format';
import type { Company, Declaration } from '@/types/db';
import { DECL_STATUS } from '@/features/companies/api';
import { DeclarationSummary } from './DeclarationDetail';
import { DeclarationForm } from './DeclarationForm';
import type { ReleveApply } from './releve';

/** File de traitement des déclarations (validation → bulletin, ou rejet motivé). */
export function DeclarationsPage() {
  const { can, profile } = useAuth();
  const toast = useToast();
  const { id: paramId } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [onlyAlerts, setOnlyAlerts] = useState<'' | 'open' | 'grave'>(params.get('alertes') ? 'open' : '');
  const [status, setStatus] = useState<Declaration['status'] | ''>(paramId || params.get('alertes') ? '' : 'submitted');
  const [period, setPeriod] = useState('');
  const [open, setOpen] = useState<Declaration | null>(null);
  const [review, setReview] = useState<{ d: Declaration; accept: boolean } | null>(null);
  const [rectif, setRectif] = useState<{ d: Declaration; initial: ReleveApply } | null>(null);
  const q = useQuery(async () => {
    let r = supabase.from('tax_declarations').select('*').order('submitted_at', { ascending: false }).limit(500);
    if (status) r = r.eq('status', status);
    if (period) r = r.eq('period', period);
    const [d, c] = await Promise.all([r, supabase.from('companies').select('id, name, code')]);
    const companies = new Map((unwrap(c) as Pick<Company, 'id' | 'name' | 'code'>[]).map((x) => [x.id, x]));
    const decls = unwrap(d) as Declaration[];
    const ids = decls.map((x) => x.id);
    const al = ids.length && can({ any: ['finance.read', 'finance.declarations', 'finance.controls', 'finance.rules'] })
      ? ((await supabase.from('declaration_alerts').select('*').in('declaration_id', ids.slice(0, 300))).data ?? []) as DeclarationAlert[] : [];
    const extra = paramId && !ids.includes(paramId) ? ((await supabase.from('tax_declarations').select('*').eq('id', paramId)).data ?? []) as Declaration[] : [];
    return [...extra, ...decls].map((x) => ({ ...x, company: companies.get(x.company_id), alerts: al.filter((a) => a.declaration_id === x.id) }));
  }, [status, period]);
  useEffect(() => { if (paramId && q.data && !open) { const d = q.data.find((x) => x.id === paramId); if (d) setOpen(d); } }, [paramId, q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const canReview = can({ all: ['finance.declarations'] });
  type Row = Declaration & { company?: Pick<Company, 'id' | 'name' | 'code'>; alerts: DeclarationAlert[] };
  const close = () => { setOpen(null); if (paramId) navigate('/fiscalite/declarations', { replace: true }); };

  return (
    <>
      <PageHeader title="Déclarations fiscales" subtitle="Déclarations hebdomadaires des entreprises, contrôlées automatiquement à leur dépôt."
        actions={<Link to="/fiscalite/alertes" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-surface-2"><Settings2 className="h-4 w-4" /> Réglages des alertes</Link>} />
      <Card>
        <AsyncView state={q}>{(all) => { const rows = all.filter((d) => !onlyAlerts || d.alerts.some((a) => !a.resolved_at && (onlyAlerts === 'open' || a.level === 3))); return (
          <DataTable<Row> rows={rows} rowKey={(d) => d.id} onRowClick={setOpen} empty="Aucune déclaration"
            toolbar={<>
              <select aria-label="Statut" className="field-input w-auto" value={status} onChange={(e) => setStatus(e.target.value as Declaration['status'] | '')}>
                <option value="">Tous statuts</option>{Object.entries(DECL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <select aria-label="Alertes" className="field-input w-auto" value={onlyAlerts} onChange={(e) => setOnlyAlerts(e.target.value as typeof onlyAlerts)}>
                <option value="">Toutes</option><option value="open">Avec alertes à examiner</option><option value="grave">Alertes graves</option>
              </select>
              <input aria-label="Période" placeholder="Période (AAAA-Snn)" className="field-input w-40" value={period} onChange={(e) => setPeriod(/^\d{4}-S\d{2}$/.test(e.target.value) ? e.target.value : '')} />
            </>}
            columns={[
              { key: 'c', header: 'Entreprise', value: (d) => d.company?.name, render: (d) => <Link className="text-primary underline" onClick={(e) => e.stopPropagation()} to={`/entreprise/${d.company_id}`}>{d.company?.name}</Link> },
              { key: 'p', header: 'Période', value: (d) => d.period, render: (d) => formatPeriod(d.period) },
              { key: 's', header: 'Statut', value: (d) => d.status, render: (d) => <span className="flex flex-wrap gap-1"><Badge tone={DECL_STATUS[d.status].tone}>{DECL_STATUS[d.status].label}</Badge>{d.late && <Badge tone="danger">Retard</Badge>}{d.rectificative && <Badge tone="warning">Rectif.</Badge>}</span> },
              { key: 'al', header: 'Contrôle', value: (d) => Math.max(0, ...d.alerts.filter((a) => !a.resolved_at).map((a) => a.level)), render: (d) => <AlertsBadge alerts={d.alerts} /> },
              { key: 't', header: 'Total', value: (d) => d.total, render: (d) => formatEuro(d.total), className: 'text-right' },
              { key: 'at', header: 'Déposée', value: (d) => d.submitted_at, render: (d) => formatDateTime(d.submitted_at) },
            ]} />
        ); }}</AsyncView>
      </Card>
      {open && (
        <Modal open size="lg" title={`${open.ref} — ${formatPeriod(open.period)}`} onClose={close} footer={<>
          {canReview && open.status === 'submitted' && <>
            <Button variant="danger" onClick={() => setReview({ d: open, accept: false })}>Rejeter</Button>
            <Button onClick={() => setReview({ d: open, accept: true })}>Valider et émettre le bulletin</Button></>}
          <Button variant="secondary" onClick={close}>Fermer</Button></>}>
          <div className="space-y-4"><AlertsPanel declarationId={open.id} onChange={() => void q.reload()} /><DeclarationSummary d={open} onChanged={async () => { close(); await q.reload(); }}
            onApplyReleve={canReview ? (v) => { setRectif({ d: open, initial: v }); setOpen(null); } : undefined} /></div>
        </Modal>)}
      {rectif && <DeclarationForm companyId={rectif.d.company_id} employees={[]} rectifies={rectif.d} initial={rectif.initial}
        declarantDefault={profile?.rp_name ?? ''} onClose={() => { setRectif(null); if (paramId) navigate('/fiscalite/declarations', { replace: true }); }} onDone={async () => { await q.reload(); }} />}
      {review && <ConfirmDialog open title={review.accept ? 'Valider la déclaration' : 'Rejeter la déclaration'} tone={review.accept ? 'primary' : 'danger'}
        reason={review.accept ? 'optional' : 'required'} confirmLabel={review.accept ? 'Valider' : 'Rejeter'}
        message={review.accept ? <>Un bulletin d’imposition de <strong>{formatEuro(review.d.total)}</strong> sera émis et notifié au dirigeant actuel.</> : 'Le dirigeant sera invité à déposer une nouvelle déclaration.'}
        onClose={() => setReview(null)} onConfirm={async (note) => {
          unwrap(await supabase.rpc('declaration_review', { p_declaration: review.d.id, p_accept: review.accept, p_note: note || null }));
          toast('success', review.accept ? 'Bulletin émis' : 'Déclaration rejetée'); close(); await q.reload();
        }} />}
    </>
  );
}
