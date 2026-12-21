import { useState } from 'react';
import { BadgeX, Paperclip, Scale } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime, formatDeclPeriod, formatEuro } from '@/lib/format';
import type { AutreLigne, AutresDetail, ChargesCap, Declaration, DeclarationPreview, Tranche } from '@/types/db';
import { DECL_STATUS } from '@/features/companies/api';
import { ReleveCompareModal } from './ReleveCompare';
import type { ReleveApply } from './releve';

function Tranches({ title, rows }: { title: string; rows: Tranche[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      {title && <h4 className="mb-1 text-sm font-semibold">{title}</h4>}
      <table className="w-full text-xs">
        <thead className="text-muted"><tr><th className="text-left">Tranche</th><th className="text-right">Base</th><th className="text-right">Taux</th><th className="text-right">Montant</th></tr></thead>
        <tbody>{rows.map((t, i) => (
          <tr key={i} className="border-t border-border">
            <td>{formatEuro(t.de)} → {t.a == null ? '∞' : formatEuro(t.a)} {t.libelle && <em className="text-muted">({t.libelle})</em>}</td>
            <td className="text-right">{formatEuro(t.base)}</td><td className="text-right">{t.taux} %</td><td className="text-right">{formatEuro(t.montant)}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

type Calc = Pick<DeclarationPreview, 'ca' | 'charges' | 'masse' | 'resultat' | 'impotBrut' | 'impot' | 'cotisationsBrutes' | 'cotisations' | 'majPct' | 'majoration' | 'total' | 'exoneration'> & { detail: { is: Tranche[]; cot: Tranche[]; cotBase: string } & ChargesCap & AutresDetail };

const ASSIETTE_TXT: Record<string, string> = { ca: 'du chiffre d’affaires', benefice: 'du bénéfice', charges: 'des charges', masse: 'de la masse salariale' };
/** « 2 % du chiffre d’affaires (100 000 €) », « 100 € × 3 salariés »… */
function autreExplication(a: AutreLigne): string {
  if (a.calcul === 'forfait') {
    if (a.assiette === 'salarie') return `${formatEuro(a.montantForfait ?? 0)} × ${a.nbSalaries ?? 0} salarié${(a.nbSalaries ?? 0) > 1 ? 's' : ''}`;
    if (a.assiette === 'aucune') return a.brut > 0 ? 'forfait hebdomadaire' : 'aucune activité cette semaine';
    return a.brut > 0 ? 'forfait' : 'seuil non atteint';
  }
  const base = a.assiette === 'salarie' ? 'sur chaque salaire' : `${ASSIETTE_TXT[a.assiette] ?? ''} (${formatEuro(a.base ?? 0)})`;
  if (a.brut === 0 && a.seuil != null && a.seuil > 0) return `seuil de ${formatEuro(a.seuil)} non atteint`;
  if (a.calcul === 'paliers') {
    const t = a.tranches[0];
    if (!t) return `paliers ${base}`;
    const tr = t.a == null ? `au-delà de ${formatEuro(t.de)}` : `${formatEuro(t.de)} → ${formatEuro(t.a)}`;
    return `palier ${tr}${t.libelle ? ` (${t.libelle})` : ''} : ${t.taux == null ? 'montant fixe' : `${t.taux} % ${base}`}`;
  }
  return a.calcul === 'taux' ? `${a.taux ?? 0} % ${base}` : `tranches progressives ${base}`;
}

/** Détail du calcul, identique pour l'aperçu et la déclaration enregistrée. */
export function CalculationBreakdown({ c }: { c: Calc }) {
  const line = (label: string, v: number, strong = false) => (
    <div className={`flex justify-between ${strong ? 'border-t border-border pt-1 font-bold' : ''}`}><span>{label}</span><span>{formatEuro(v)}</span></div>);
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        {line('Chiffre d’affaires déclaré', c.ca)}
        {line('− Charges', -c.charges)}
        {(c.detail.chargesNonDeductibles ?? 0) > 0 && (<>
          {line(`+ Charges non déductibles (au-delà de ${c.detail.plafondPct} % du CA, sans justificatif)`, c.detail.chargesNonDeductibles ?? 0)}
        </>)}
        {c.detail.plafondPct != null && c.detail.justifie && (c.charges > (c.detail.plafondCharges ?? 0)) && (
          <p className="text-xs text-muted">Plafond de {c.detail.plafondPct} % du CA levé : justificatifs joints.</p>)}
        {line('− Salaires', -c.masse)}
        {line(c.resultat < 0 ? '= Déficit (aucun impôt sur le bénéfice)' : '= Bénéfice net imposé', c.resultat, true)}
      </div>
      <Tranches title="Impôt — barème progressif" rows={c.detail.is} />
      <Tranches title={`Cotisations — barème ${c.detail.cotBase === 'masse' ? 'sur la masse salariale' : 'par salarié'}`} rows={c.detail.cot} />
      {(c.detail.autres?.length ?? 0) > 0 && (
        <div>
          <h4 className="mb-1 text-sm font-semibold">Autres impôts et taxes</h4>
          <ul className="space-y-1.5">{c.detail.autres!.map((a) => (
            <li key={a.id}>
              <div className="flex justify-between gap-3"><span>{a.nom} <span className="text-xs text-muted">— {autreExplication(a)}</span></span><span className="tabular">{formatEuro(a.brut)}</span></div>
              {a.calcul !== 'paliers' && a.tranches.length > 0 && <div className="mt-1 pl-3"><Tranches title="" rows={a.tranches} /></div>}
              {a.assiette === 'salarie' && a.calcul !== 'forfait' && a.salaries.some((s) => s.montant > 0) && (
                <p className="pl-3 text-xs text-muted">{a.salaries.filter((s) => s.montant > 0).map((s) => `${s.nom} : ${formatEuro(s.montant)}`).join(' · ')}</p>)}
            </li>))}
          </ul>
        </div>)}
      <div className="space-y-1">
        {line('Impôt brut', c.impotBrut)}
        {line('Cotisations brutes', c.cotisationsBrutes)}
        {(c.detail.autres?.length ?? 0) > 0 && line('Autres impôts bruts', c.detail.autres!.reduce((s, a) => s + a.brut, 0))}
        {c.exoneration && (<>
          <p className="text-xs text-muted">Exonération de démarrage — période {c.exoneration.rang}/{c.exoneration.sur} (jusqu’à {c.exoneration.fin}) :
            {' '}{c.exoneration.tauxIS} % sur l’impôt, {c.exoneration.tauxCot} % sur les cotisations</p>
          {line('Exonération impôt', -c.exoneration.montantIS)}
          {line('Exonération cotisations', -c.exoneration.montantCot)}
          {(c.exoneration.montantAutres ?? 0) > 0 && line('Exonération autres impôts', -(c.exoneration.montantAutres ?? 0))}
        </>)}
        {line('Impôt dû', c.impot)}
        {line('Cotisations dues', c.cotisations)}
        {(c.detail.autres?.length ?? 0) > 0 && line('Autres impôts dus', c.detail.autres!.reduce((s, a) => s + a.montant, 0))}
        {c.majoration > 0 && line(`Majoration de retard (${c.majPct} %)`, c.majoration)}
        {line('Total dû', c.total, true)}
      </div>
    </div>
  );
}

/** Justificatifs de charges joints au dépôt (bucket privé, liens temporaires). */
function Justificatifs({ files }: { files: NonNullable<Declaration['justificatifs']> }) {
  const toast = useToast();
  const open = async (path: string) => {
    const w = window.open('', '_blank');
    const { data, error } = await supabase.storage.from('justificatifs').createSignedUrl(path, 300);
    if (error || !data) { w?.close(); toast('danger', 'Justificatif inaccessible'); return; }
    if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };
  return (
    <ul className="space-y-0.5">{files.map((f) => (
      <li key={f.path}><button type="button" className="inline-flex items-center gap-1 text-primary underline" onClick={() => void open(f.path)}>
        <Paperclip className="size-3.5" />{f.name}</button>{f.size != null && <span className="text-xs text-muted"> ({Math.max(1, Math.round(f.size / 1024))} Ko)</span>}</li>))}
    </ul>
  );
}

/** Détail d'une déclaration ; avec onChanged, les Finances publiques peuvent dispenser la majoration de retard. */
export function DeclarationSummary({ d, onChanged, onApplyReleve }: { d: Declaration; onChanged?: () => Promise<void> | void;
  /** Ouvre une déclaration rectificative pré-remplie avec les montants du relevé. */ onApplyReleve?: (v: ReleveApply) => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [waive, setWaive] = useState(false);
  const [releve, setReleve] = useState(false);
  const canWaive = !!onChanged && can({ all: ['finance.declarations'] }) && d.majoration > 0 && (d.status === 'submitted' || d.status === 'validated');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-mono">{d.ref}</span>
        <Badge tone={DECL_STATUS[d.status].tone}>{DECL_STATUS[d.status].label}</Badge>
        {d.rectificative && <Badge tone="warning">Rectificative v{d.version}</Badge>}
        {d.late && <Badge tone="danger">Déposée en retard</Badge>}
        {d.late_waived_at && <Badge tone="success">Majoration dispensée</Badge>}
        {d.no_activity && <Badge>Sans activité</Badge>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Période</dt><dd>{formatDeclPeriod(d)}</dd>
        <dt className="text-muted">Déclarant</dt><dd>{d.declarant_name}</dd>
        <dt className="text-muted">Déposée le</dt><dd>{formatDateTime(d.submitted_at)} (échéance {formatDateTime(d.deadline)})</dd>
        {d.account_balance != null && <><dt className="text-muted">Solde du compte</dt><dd>{formatEuro(d.account_balance)}</dd></>}
        {d.note && <><dt className="text-muted">Note</dt><dd className="whitespace-pre-wrap">{d.note}</dd></>}
        {d.review_note && <><dt className="text-muted">Décision</dt><dd>{d.review_note}</dd></>}
        {(d.justificatifs?.length ?? 0) > 0 && <><dt className="text-muted">Justificatifs</dt><dd><Justificatifs files={d.justificatifs ?? []} /></dd></>}
      </dl>
      {d.late_waived_at && <Alert tone="success" title={`Majoration de retard dispensée : ${formatEuro(d.late_waived_amount ?? 0)}`}>
        Le {formatDateTime(d.late_waived_at)}{d.late_waived_by_name && ` par ${d.late_waived_by_name}`}{d.late_waived_reason && ` — ${d.late_waived_reason}`}</Alert>}
      {canWaive && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
        <span>Majoration de retard : <strong>{formatEuro(d.majoration)}</strong> ({d.maj_pct} %)</span>
        <Button size="sm" variant="secondary" onClick={() => setWaive(true)}><BadgeX /> Dispenser de la majoration</Button></div>}
      <CalculationBreakdown c={{ ...d, impotBrut: d.impot_brut, cotisationsBrutes: d.cotisations_brutes, majPct: d.maj_pct }} />
      {d.salaries.length > 0 && (
        <details className="text-sm"><summary className="cursor-pointer">Salariés déclarés ({d.salaries.length})</summary>
          <ul className="mt-1 columns-2">{d.salaries.map((s, i) => <li key={i}>{s.nom} — {formatEuro(s.salaire)}</li>)}</ul>
        </details>)}
      {!d.no_activity && <div><Button size="sm" variant="secondary" onClick={() => setReleve(true)}><Scale /> Comparer avec un relevé bancaire</Button></div>}
      {releve && <ReleveCompareModal d={d} onClose={() => setReleve(false)}
        onApply={onApplyReleve && (d.status === 'submitted' || d.status === 'validated') ? (v) => { setReleve(false); onApplyReleve(v); } : undefined} />}
      {waive && <ConfirmDialog open title="Dispenser de la majoration de retard" reason="required" confirmLabel="Dispenser"
        message={<>La majoration de <strong>{formatEuro(d.majoration)}</strong> est retirée : le total dû passe à <strong>{formatEuro(d.total - d.majoration)}</strong>.
          {d.status === 'validated' ? ' Un nouveau bulletin est émis (même échéance, paiements déjà reçus conservés).' : ' Le bulletin sera émis sans majoration.'} L’entreprise est notifiée.</>}
        onClose={() => setWaive(false)} onConfirm={async (r) => {
          unwrap(await supabase.rpc('declaration_waive_late', { p_declaration: d.id, p_reason: r.trim() }));
          toast('success', 'Majoration de retard dispensée'); await onChanged?.();
        }} />}
    </div>
  );
}
