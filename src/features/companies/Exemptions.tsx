import { useMemo, useState } from 'react';
import { BadgePercent } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatPeriod } from '@/lib/format';
import { addWeeks, periodMonday, periodOf } from '@/lib/period';
import type { TaxParams } from '@/features/fiscal/rules';

export interface ExemptionWindow {
  id: string; company_id: string; start_period: string; periods: number; degressive: boolean; rate_is: number; rate_cot: number;
  source: 'auto' | 'accordee' | 'manuelle' | 'import'; reason: string | null; created_at: string;
}

/** « S50 (07/12) » : forme courte lisible sur téléphone. */
function shortWeek(p: string, end = false): string {
  const d = periodMonday(p); if (end) d.setUTCDate(d.getUTCDate() + 6);
  return `S${p.slice(-2)} (${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')})`;
}

const SOURCE: Record<ExemptionWindow['source'], string> = {
  auto: 'Démarrage (automatique)', import: 'Démarrage (ancien outil)', accordee: 'Démarrage (accordée)', manuelle: 'Manuelle',
};

/** Exonérations de l'entreprise ; les agents habilités (finance.declarations)
 *  peuvent en accorder une (démarrage ou manuelle) ou retirer celle accordée par erreur. */
export function ExemptionsCard({ companyId }: { companyId: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const canGrant = can({ any: ['finance.declarations'] });
  const q = useQuery(async () => {
    const r = await supabase.from('company_exemption_windows').select('*').eq('company_id', companyId).order('start_period', { ascending: false });
    return (r.error ? [] : r.data) as ExemptionWindow[];
  }, [companyId]);
  const [granting, setGranting] = useState(false);
  const [revoke, setRevoke] = useState<ExemptionWindow | null>(null);
  const rows = q.data ?? [];
  if (!canGrant && rows.length === 0) return null;
  return (
    <Card title="Exonérations" icon={<BadgePercent />}
      actions={canGrant && <Button size="sm" onClick={() => setGranting(true)}>Accorder une exonération</Button>}>
      {rows.length === 0 ? <p className="text-sm text-muted">Aucune exonération.</p> : (
        <ul className="divide-y divide-border text-sm">
          {rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{SOURCE[w.source]} <Badge tone={w.source === 'manuelle' ? 'info' : 'neutral'}>{w.periods} semaine{w.periods > 1 ? 's' : ''}</Badge></p>
                <p className="text-muted">
                  {shortWeek(w.start_period)} → {shortWeek(addWeeks(w.start_period, w.periods - 1), true)}
                  <br />Impôt −{Number(w.rate_is)} %, cotisations −{Number(w.rate_cot)} %{w.degressive ? ' (dégressive)' : ''}
                </p>
                {w.reason && <p className="text-xs text-muted">Motif : {w.reason}</p>}
              </div>
              {canGrant && (w.source === 'accordee' || w.source === 'manuelle') && (
                <Button size="sm" variant="ghost" onClick={() => setRevoke(w)}>Retirer</Button>)}
            </li>))}
        </ul>)}
      {granting && <GrantModal companyId={companyId} onClose={() => setGranting(false)}
        onDone={async () => { setGranting(false); toast('success', 'Exonération accordée'); await q.reload(); }} />}
      {revoke && <ConfirmDialog open title="Retirer l’exonération" tone="danger" reason="required" confirmLabel="Retirer"
        message={<>{SOURCE[revoke.source]} à partir de la {formatPeriod(revoke.start_period).toLowerCase()}. Possible uniquement si aucune déclaration n’a été déposée sur ses semaines.</>}
        onClose={() => setRevoke(null)}
        onConfirm={async (reason) => {
          unwrap(await supabase.rpc('company_revoke_exemption', { p_window: revoke.id, p_reason: reason }));
          toast('success', 'Exonération retirée'); await q.reload();
        }} />}
    </Card>
  );
}

function GrantModal({ companyId, onClose, onDone }: { companyId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const rules = useQuery(async () => {
    const r = await supabase.from('tax_rule_versions').select('params').order('version', { ascending: false }).limit(1).maybeSingle();
    return (r.data?.params ?? null) as TaxParams | null;
  }, []);
  const now = periodOf(new Date());
  const weeks = useMemo(() => Array.from({ length: 17 }, (_, i) => addWeeks(now, i - 8)), [now]);
  const [v, setV] = useState({ kind: 'demarrage', start: now, periods: '3', is: '', cot: '', degressive: false, reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = rules.data;
  const manual = v.kind === 'manuelle';
  const n = Number(v.periods), ri = Number(v.is || 0), rc = Number(v.cot || 0);
  const manualOk = Number.isInteger(n) && n >= 1 && n <= 52 && ri >= 0 && ri <= 100 && rc >= 0 && rc <= 100 && (ri > 0 || rc > 0);
  const ok = v.reason.trim() !== '' && (!manual || manualOk);
  return (
    <Modal open title="Accorder une exonération" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button loading={busy} disabled={!ok} onClick={async () => {
        setBusy(true); setError(null);
        try {
          unwrap(await supabase.rpc('company_grant_exemption', { p_company: companyId, p_kind: v.kind, p_start: v.start,
            p_periods: manual ? n : null, p_rate_is: manual ? ri : null, p_rate_cot: manual ? rc : null, p_degressive: manual ? v.degressive : null,
            p_reason: v.reason.trim() }));
          await onDone();
        } catch (e) { setError(errorMessage(e)); setBusy(false); }
      }}>Accorder</Button>
    </>}>
      <SelectField label="Type" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
        <option value="demarrage">Démarrage (barème en vigueur)</option>
        <option value="manuelle">Manuelle (durée et taux au choix)</option>
      </SelectField>
      <SelectField label="Première semaine exonérée" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })}>
        {weeks.map((w) => <option key={w} value={w}>{shortWeek(w).slice(0, -1)} → {shortWeek(w, true).slice(5)}{w === now ? ' · en cours' : ''}</option>)}
      </SelectField>
      {!manual ? (
        <Alert tone="info">{p ? <>{p.exoPeriodes} semaine{p.exoPeriodes > 1 ? 's' : ''}, impôt −{p.exoIS} %, cotisations −{p.exoCot} %{p.exoDegressif ? ', dégressive' : ''} (barème en vigueur).</>
          : 'Durée et taux du barème en vigueur.'}</Alert>
      ) : (<>
        <TextField label="Durée (semaines)" type="number" min={1} max={52} inputMode="numeric" value={v.periods} onChange={(e) => setV({ ...v, periods: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Impôt (− %)" type="number" min={0} max={100} inputMode="decimal" value={v.is} onChange={(e) => setV({ ...v, is: e.target.value })} />
          <TextField label="Cotisations (− %)" type="number" min={0} max={100} inputMode="decimal" value={v.cot} onChange={(e) => setV({ ...v, cot: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.degressive} onChange={(e) => setV({ ...v, degressive: e.target.checked })} />
          Dégressive (la réduction diminue chaque semaine)</label>
      </>)}
      <TextArea label="Motif" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="Reprise de l’entreprise par …" />
      <p className="text-xs text-muted">S’applique aux déclarations déposées pour ces semaines ; les déclarations déjà déposées ne sont pas recalculées.</p>
      {error && <Alert tone="danger">{error}</Alert>}
    </Modal>
  );
}
