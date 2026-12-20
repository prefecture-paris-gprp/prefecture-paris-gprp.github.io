import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Calculator, CalendarClock, ChevronDown, ChevronUp, History, Landmark, Layers, Percent, Plus, Scale, Sparkles, Trash2, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatEuro } from '@/lib/format';
import type { DeclarationPreview } from '@/types/db';
import { CalculationBreakdown } from './DeclarationDetail';
import { FiscalResetButton } from './FiscalReset';
import {
  ASSIETTES, CALCULS, CALCUL_HINT, assietteLabel, deadlineLabel, describeAutre, diffParams, exemptionSchedule, paramLabel, slugify, validateAutres, validateParams,
  type AutreImpot, type Assiette, type Calcul, type RuleVersion, type TaxParams, type Tranche,
} from './rules';

const loadVersions = async () => unwrap(await supabase.from('tax_rule_versions').select('*').order('version', { ascending: false })) as RuleVersion[];

/** Représentation visuelle d'un barème : une barre par tranche, hauteur = taux. */
export function BaremeChart({ rows }: { rows: Tranche[] }) {
  let prev = 0;
  const max = Math.max(...rows.map((r) => r.taux), 1);
  return (
    <div className="space-y-3">
      <div className="flex h-28 items-end gap-1.5" aria-hidden>
        {rows.map((r, i) => (
          <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="tabular text-[11px] font-medium text-muted">{r.taux} %</span>
            <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${Math.max(4, (r.taux / max) * 80)}px`, opacity: 0.45 + (0.55 * (i + 1)) / rows.length }} />
          </div>))}
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted"><tr><th className="py-1 text-left font-medium">Tranche de</th><th className="text-left font-medium">à</th><th className="text-right font-medium">Taux</th></tr></thead>
        <tbody>{rows.map((t, i) => { const from = prev; prev = t.jusqua ?? prev; return (
          <tr key={i} className="border-t border-border">
            <td className="tabular py-2">{formatEuro(from)}</td>
            <td><span className="tabular">{t.jusqua == null ? <span className="text-muted">au-delà</span> : formatEuro(t.jusqua)}</span> {t.libelle && <Badge tone="warning">{t.libelle}</Badge>}</td>
            <td className="tabular text-right font-medium">{t.taux} %</td>
          </tr>); })}</tbody>
      </table>
    </div>
  );
}

/** Tableau des paliers : la tranche atteinte s'applique à tout le montant. */
function PaliersTable({ rows, montant }: { rows: Tranche[]; montant: boolean }) {
  let prev = 0;
  return (
    <table className="mt-2 w-full text-sm">
      <thead className="text-xs text-muted"><tr><th className="py-1 text-left font-medium">Si le montant est</th><th className="text-right font-medium">{montant ? 'À payer' : 'Taux sur tout le montant'}</th></tr></thead>
      <tbody>{rows.map((t, i) => { const from = prev; prev = t.jusqua ?? prev; return (
        <tr key={i} className="border-t border-border">
          <td className="py-1.5">{t.jusqua == null ? <>au-delà de <span className="tabular">{formatEuro(from)}</span></> : <>de <span className="tabular">{formatEuro(from)}</span> à <span className="tabular">{formatEuro(t.jusqua)}</span></>} {t.libelle && <Badge tone="warning">{t.libelle}</Badge>}</td>
          <td className="tabular text-right font-medium">{montant ? formatEuro(t.montant ?? 0) : `${t.taux} %`}</td>
        </tr>); })}</tbody>
    </table>
  );
}

/** Liste lisible des autres impôts (vue Préfecture et vue entreprise). */
export function AutresImpotsList({ items, showInactive = false }: { items: AutreImpot[]; showInactive?: boolean }) {
  const list = showInactive ? items : items.filter((a) => a.actif !== false);
  if (list.length === 0) return <p className="text-sm text-muted">Aucun autre impôt ou taxe n’est appliqué.</p>;
  return (
    <ul className="space-y-3">
      {list.map((a) => (
        <li key={a.id} className={`rounded-lg border border-border p-3 ${a.actif === false ? 'opacity-60' : ''}`}>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{a.nom}
            <Badge tone="info">{assietteLabel(a.assiette)}</Badge>{a.actif === false && <Badge>Désactivé</Badge>}</p>
          {a.description && <p className="mt-1 text-sm text-muted">{a.description}</p>}
          <p className="mt-1 text-sm">{describeAutre(a)}</p>
          {a.calcul === 'bareme' && a.bareme && <details className="mt-2 text-sm"><summary className="cursor-pointer text-primary">Voir les tranches</summary><div className="mt-2"><BaremeChart rows={a.bareme} /></div></details>}
          {a.calcul === 'paliers' && a.bareme && <PaliersTable rows={a.bareme} montant={a.paliersType === 'montant'} />}
        </li>))}
    </ul>
  );
}

export function TaxRulesPage() {
  const { can } = useAuth();
  const q = useQuery(loadVersions, []);
  return (
    <>
      <PageHeader eyebrow="Finances publiques" title="Règles fiscales"
        subtitle="Barèmes et paramètres appliqués aux déclarations hebdomadaires. Chaque modification crée une nouvelle version ; les déclarations et bulletins déjà établis ne sont jamais recalculés."
        actions={can({ all: ['finance.rules'] }) && <div className="flex flex-wrap gap-2"><FiscalResetButton onDone={() => void q.reload()} /><Link to="/fiscalite/regles/modifier"><Button><Sparkles /> Modifier les règles</Button></Link></div>} />
      <AsyncView state={q}>{(versions) => {
        const cur = versions[0];
        if (!cur) return <EmptyState title="Aucune règle fiscale">Exécutez la migration 0007 pour charger les règles de la sauvegarde.</EmptyState>;
        const p = cur.params;
        const kv = (label: string, value: React.ReactNode) => (
          <div className="flex items-center justify-between gap-4 border-t border-border py-2.5 first:border-t-0 first:pt-0"><dt className="text-sm text-muted">{label}</dt><dd className="text-right text-sm font-medium">{value}</dd></div>);
        return (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Impôt sur le résultat" description="Barème progressif appliqué au résultat (CA − charges − masse salariale)." icon={<Landmark />}><BaremeChart rows={p.baremeIS} /></Card>
            <Card title="Cotisations sociales" description={p.baremeCotBase === 'masse' ? 'Barème appliqué à la masse salariale.' : 'Barème appliqué au salaire de chaque salarié.'} icon={<Users />}><BaremeChart rows={p.baremeCot} /></Card>
            <Card title="Pénalités et délais" icon={<CalendarClock />}>
              <dl>
                {kv('Échéance de dépôt', deadlineLabel(p.delaiJours))}
                {kv('Majoration de retard', `${p.majoration} %`)}
                {kv('Majoration de taxation d’office', p.majorationOffice != null ? `${p.majorationOffice} %` : '—')}
                {kv('Majoration de paiement tardif', p.majorationImpaye != null ? `${p.majorationImpaye} %` : '—')}
                {kv('Paiement des avis', 'Au plus tard le dimanche 23h59 de la semaine d’émission')}
                {kv('Rappel avant échéance', p.rappelEcheance?.actif !== false ? `${p.rappelEcheance?.heuresAvant ?? 2} h avant l’échéance` : 'désactivé')}
                {kv('Relance après retard', p.relanceRetard?.actif !== false ? `${p.relanceRetard?.joursApres ?? 4} jours après la date limite` : 'désactivée')}
                {kv('Mise en demeure', p.miseEnDemeure?.actif !== false ? `À la date limite suivante, régularisation sous ${p.delaiMiseEnDemeureJours ?? 3} jours` : 'désactivée')}
                {kv('Début du suivi', p.debutSuivi ?? '—')}
                {kv('Plafond des charges déductibles', p.chargesPlafondPct != null ? `${p.chargesPlafondPct} % du CA (levé avec justificatifs)` : 'aucun')}
                {kv('Justificatif de charges', p.justifSeuil != null ? `exigé à partir de ${p.justifSeuil.toLocaleString('fr-FR')} €` : 'jamais exigé')}
              </dl>
            </Card>
            <Card title="Exonération de démarrage" icon={<Percent />}>
              {!p.exoActive ? <Alert tone="info">Aucune exonération de démarrage n’est appliquée.</Alert> : (
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted"><tr><th className="py-1 text-left font-medium">Semaine</th><th className="text-right font-medium">Sur l’impôt</th><th className="text-right font-medium">Sur les cotisations</th></tr></thead>
                  <tbody>{exemptionSchedule(p).map((r) => (
                    <tr key={r.rang} className="tabular border-t border-border"><td className="py-2">{r.rang}<sup>{r.rang === 1 ? 're' : 'e'}</sup> semaine</td><td className="text-right">−{r.is} %</td><td className="text-right">−{r.cot} %</td></tr>))}</tbody>
                </table>)}
            </Card>
            <Card title="Autres impôts et taxes" description="Catégories supplémentaires calculées à chaque déclaration, en plus de l’impôt et des cotisations." icon={<Layers />} className="lg:col-span-2">
              <AutresImpotsList items={p.autresImpots ?? []} showInactive />
            </Card>
            <Card title="Historique des versions" icon={<History />} className="lg:col-span-2">
              <ol className="relative space-y-4 border-l border-border pl-5">
                {versions.map((v, i) => {
                  const prevV = versions[i + 1];
                  const changed = prevV ? diffParams(prevV.params, v.params) : [];
                  return (
                    <li key={v.id} className="relative">
                      <span className={`absolute -left-[26px] top-1 h-3 w-3 rounded-full ring-4 ring-surface ${i === 0 ? 'bg-primary' : 'bg-border'}`} aria-hidden />
                      <p className="text-sm"><strong>Version {v.version}</strong> {i === 0 && <Badge tone="success">En vigueur</Badge>} {v.source === 'import' && <Badge>Sauvegarde</Badge>}</p>
                      <p className="text-sm text-muted">{v.reason} — {formatDateTime(v.created_at)}</p>
                      {changed.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{changed.map((k) => <Badge key={k} tone="info">{paramLabel(k)}</Badge>)}</p>}
                    </li>);
                })}
              </ol>
            </Card>
          </div>
        );
      }}</AsyncView>
    </>
  );
}

// ---------------------------------------------------------------------------
// Éditeur
// ---------------------------------------------------------------------------
/** Champ numérique facultatif : vide = règle désactivée (null). */
function OptionalNumber({ label, value, onChange, suffix, hint }: {
  label: string; value: number | null | undefined; onChange: (v: number | null) => void; suffix: string; hint: string;
}) {
  return (
    <div>
      <label className="field-label">{label}</label>
      <div className="relative">
        <input type="number" min={0} className="field-input tabular pr-20" value={value ?? ''} aria-label={label} placeholder="Désactivé"
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{suffix}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </div>
  );
}

function NumberInput({ label, value, onChange, suffix, step = 1, hint }: {
  label: string; value: number | undefined; onChange: (v: number) => void; suffix?: string; step?: number; hint?: string;
}) {
  return (
    <div>
      <label className="field-label">{label}</label>
      <div className="relative">
        <input type="number" step={step} className="field-input tabular pr-14" value={value ?? ''} aria-label={label}
          onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{suffix}</span>}
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function TrancheEditor({ rows, onChange, kind = 'taux' }: { rows: Tranche[]; onChange: (r: Tranche[]) => void; kind?: 'taux' | 'montant' }) {
  const set = (i: number, patch: Partial<Tranche>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const cols = kind === 'montant' ? 'sm:grid-cols-[0.9fr_1.2fr_1.2fr_1.2fr_auto]' : 'sm:grid-cols-[1fr_1.2fr_0.8fr_1.4fr_auto]';
  let prev = 0;
  return (
    <div className="space-y-2">
      <div className={`hidden gap-2 px-1 text-xs font-medium text-muted sm:grid ${cols}`}>
        <span>De</span><span>Jusqu’à</span><span>{kind === 'montant' ? 'Montant' : 'Taux'}</span><span>Libellé (facultatif)</span><span className="w-8" />
      </div>
      {rows.map((r, i) => {
        const from = prev; prev = r.jusqua ?? prev; const last = i === rows.length - 1;
        return (
          <div key={i} className={`grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-2/50 p-2 ${cols} sm:items-center sm:border-0 sm:bg-transparent sm:p-0`}>
            <span className="tabular self-center px-1 text-sm text-muted">{formatEuro(from)}</span>
            {last ? <span className="self-center px-1 text-sm text-muted">au-delà (illimitée)</span> : (
              <div className="relative"><input type="number" min={1} aria-label={`Seuil de la tranche ${i + 1}`} className="field-input tabular pr-7" value={r.jusqua ?? ''}
                onChange={(e) => set(i, { jusqua: e.target.value === '' ? Number.NaN : Number(e.target.value) })} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">€</span></div>)}
            {kind === 'montant' ? (
              <div className="relative"><input type="number" min={0} step={1} aria-label={`Montant de la tranche ${i + 1}`} className="field-input tabular pr-7" value={r.montant == null || Number.isNaN(r.montant) ? '' : r.montant}
                onChange={(e) => set(i, { montant: e.target.value === '' ? Number.NaN : Number(e.target.value), taux: 0 })} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">€</span></div>
            ) : (
            <div className="relative"><input type="number" min={0} max={100} step={0.1} aria-label={`Taux de la tranche ${i + 1}`} className="field-input tabular pr-7" value={Number.isNaN(r.taux) ? '' : r.taux}
              onChange={(e) => set(i, { taux: e.target.value === '' ? Number.NaN : Number(e.target.value) })} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">%</span></div>)}
            <input aria-label={`Libellé de la tranche ${i + 1}`} className="field-input" placeholder="—" value={r.libelle} onChange={(e) => set(i, { libelle: e.target.value })} />
            <button type="button" aria-label={`Supprimer la tranche ${i + 1}`} disabled={rows.length === 1}
              className="justify-self-end rounded-md p-2 text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-30"
              onClick={() => { const next = rows.filter((_, j) => j !== i); if (next.length) next[next.length - 1] = { ...next[next.length - 1]!, jusqua: null }; onChange(next); }}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>);
      })}
      <Button size="sm" variant="secondary" onClick={() => {
        // Nouvelle tranche insérée avant la tranche illimitée.
        const lastBound = rows.slice(0, -1).reduce((m, r) => Math.max(m, r.jusqua ?? 0), 0);
        const next = [...rows];
        const lastRow = rows[rows.length - 1];
        next.splice(rows.length - 1, 0, { taux: lastRow?.taux ?? 0, jusqua: lastBound + 100000, libelle: '', ...(kind === 'montant' ? { montant: lastRow?.montant ?? 0 } : {}) });
        onChange(next);
      }}><Plus /> Ajouter une tranche</Button>
    </div>
  );
}

const NEW_BAREME: Tranche[] = [{ taux: 0, jusqua: 100000, libelle: '' }, { taux: 5, jusqua: null, libelle: '' }];

function AutreImpotEditor({ a, index, count, taken, onChange, onRemove, onMove }: {
  a: DraftAutre; index: number; count: number; taken: string[]; onChange: (a: AutreImpot) => void; onRemove: () => void; onMove: (d: -1 | 1) => void;
}) {
  const set = (patch: Partial<AutreImpot>) => onChange({ ...a, ...patch });
  const errs = validateAutres([a]);
  const setAssiette = (assiette: Assiette) => set({ assiette, ...(assiette === 'aucune' ? { calcul: 'forfait' as Calcul, montant: a.montant ?? 0 } : {}) });
  const setCalcul = (calcul: Calcul) => set({
    calcul,
    ...(calcul === 'taux' && a.taux == null ? { taux: 1 } : {}),
    ...(calcul === 'forfait' && a.montant == null ? { montant: 0 } : {}),
    ...((calcul === 'bareme' || calcul === 'paliers') && !a.bareme?.length ? { bareme: structuredClone(NEW_BAREME) } : {}),
    ...(calcul === 'paliers' && !a.paliersType ? { paliersType: 'taux' as const } : {}),
  });
  const setPaliersType = (paliersType: 'taux' | 'montant') => set({
    paliersType, bareme: (a.bareme ?? []).map((t) => (paliersType === 'montant' ? { ...t, taux: 0, montant: t.montant ?? 0 } : { taux: t.taux, jusqua: t.jusqua, libelle: t.libelle })),
  });
  return (
    <div className={`rounded-xl border p-4 ${a.actif ? 'border-border' : 'border-dashed border-border opacity-80'}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm font-semibold">{a.nom.trim() || `Catégorie ${index + 1}`}</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={a.actif} onChange={(e) => set({ actif: e.target.checked })} /> Active</label>
        <button type="button" aria-label="Monter" disabled={index === 0} onClick={() => onMove(-1)} className="rounded-md p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button>
        <button type="button" aria-label="Descendre" disabled={index === count - 1} onClick={() => onMove(1)} className="rounded-md p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button>
        <button type="button" aria-label={`Supprimer ${a.nom || 'la catégorie'}`} onClick={onRemove} className="rounded-md p-1.5 text-muted hover:bg-danger/10 hover:text-danger"><Trash2 className="h-4 w-4" /></button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Nom" value={a.nom} maxLength={60} placeholder="Ex. Taxe sur les ventes d’alcool"
          onChange={(e) => { const nom = e.target.value; set(a._new ? { nom, id: slugify(nom, taken) } : { nom }); }} />
        <TextField label="Description (facultatif)" value={a.description ?? ''} maxLength={300} placeholder="Visible par les entreprises"
          onChange={(e) => set({ description: e.target.value || undefined })} />
        <SelectField label="Calculée sur" value={a.assiette} onChange={(e) => setAssiette(e.target.value as Assiette)}
          hint={ASSIETTES.find((x) => x.value === a.assiette)?.hint}>
          {ASSIETTES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </SelectField>
        <SelectField label="Mode de calcul" value={a.calcul} onChange={(e) => setCalcul(e.target.value as Calcul)} hint={CALCUL_HINT[a.calcul]}>
          {CALCULS.filter((x) => a.assiette !== 'aucune' || x.value === 'forfait').map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </SelectField>
        {a.calcul === 'taux' && <NumberInput label="Taux" suffix="%" step={0.1} value={a.taux ?? undefined} onChange={(v) => set({ taux: v })} />}
        {a.calcul === 'forfait' && <NumberInput label={a.assiette === 'salarie' ? 'Montant par salarié' : 'Montant par semaine'} suffix="€" value={a.montant ?? undefined} onChange={(v) => set({ montant: v })} />}
        {a.assiette !== 'aucune' && (
          <OptionalNumber label={a.assiette === 'salarie' ? 'Seulement à partir d’un salaire de' : 'Seulement à partir de'} suffix="€" value={a.seuil}
            onChange={(v) => set({ seuil: v })} hint="En dessous, rien n’est dû. Vide = toujours dû." />)}
      </div>
      {a.calcul === 'bareme' && <div className="mt-4"><p className="field-label">Tranches progressives</p>
        <p className="mb-2 text-xs text-muted">Chaque taux ne s’applique qu’à la part du montant comprise dans sa tranche.</p>
        <TrancheEditor rows={a.bareme ?? []} onChange={(r) => set({ bareme: r })} /></div>}
      {a.calcul === 'paliers' && <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1"><p className="field-label mb-0">Tranches par paliers</p>
          <label className="flex items-center gap-1.5 text-sm"><input type="radio" checked={a.paliersType !== 'montant'} onChange={() => setPaliersType('taux')} /> Pourcentage par tranche</label>
          <label className="flex items-center gap-1.5 text-sm"><input type="radio" checked={a.paliersType === 'montant'} onChange={() => setPaliersType('montant')} /> Montant fixe par tranche</label></div>
        <p className="mb-2 text-xs text-muted">La tranche dans laquelle tombe le montant s’applique à la totalité{a.paliersType === 'montant' ? ' : l’entreprise paie le montant de cette tranche.' : ' : son pourcentage est appliqué à tout le montant.'}</p>
        <TrancheEditor kind={a.paliersType === 'montant' ? 'montant' : 'taux'} rows={a.bareme ?? []} onChange={(r) => set({ bareme: r })} /></div>}
      <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!a.exonerable} onChange={(e) => set({ exonerable: e.target.checked })} /> Réduite par l’exonération de démarrage (même taux que l’impôt)</label>
      <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-sm"><span className="text-muted">En clair : </span>{describeAutre(a)}</p>
      {errs.length > 0 && <p className="mt-2 text-sm text-danger">{errs[0]}</p>}
    </div>
  );
}

type DraftAutre = AutreImpot & { _new?: boolean };

function AutresImpotsEditor({ items, onChange }: { items: DraftAutre[]; onChange: (l: DraftAutre[]) => void }) {
  const ids = items.map((x) => x.id);
  const move = (i: number, d: -1 | 1) => { const n = [...items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); onChange(n); };
  return (
    <div className="space-y-4">
      {items.length === 0 && <p className="text-sm text-muted">Aucune catégorie. Ajoutez par exemple une taxe sur le chiffre d’affaires, une taxe par salarié ou une licence hebdomadaire.</p>}
      {items.map((a, i) => (
        <AutreImpotEditor key={i} a={a} index={i} count={items.length} taken={ids.filter((_, j) => j !== i)}
          onChange={(x) => onChange(items.map((y, j) => (j === i ? x : y)))} onRemove={() => onChange(items.filter((_, j) => j !== i))} onMove={(d) => move(i, d)} />))}
      <Button size="sm" variant="secondary" disabled={items.length >= 20}
        onClick={() => onChange([...items, { id: slugify('nouvel-impot', ids), nom: '', actif: true, assiette: 'ca', calcul: 'taux', taux: 1, exonerable: false, _new: true }])}>
        <Plus /> Ajouter une catégorie d’impôt
      </Button>
    </div>
  );
}

/** Retire les marqueurs d'édition et les champs inutiles au mode de calcul choisi. */
function cleanAutres(list: DraftAutre[] | undefined): AutreImpot[] | undefined {
  if (!list) return list;
  return list.map(({ _new: _n, ...a }) => {
    const out: AutreImpot = { id: a.id, nom: a.nom.trim(), actif: a.actif, assiette: a.assiette, calcul: a.calcul, exonerable: !!a.exonerable };
    if (a.description?.trim()) out.description = a.description.trim();
    if (a.calcul === 'taux') out.taux = a.taux ?? null;
    if (a.calcul === 'forfait') out.montant = a.montant ?? null;
    if (a.calcul === 'bareme') out.bareme = (a.bareme ?? []).map((t) => ({ taux: t.taux, jusqua: t.jusqua, libelle: t.libelle }));
    if (a.calcul === 'paliers') {
      out.paliersType = a.paliersType ?? 'taux';
      out.bareme = (a.bareme ?? []).map((t) => (out.paliersType === 'montant' ? { taux: 0, jusqua: t.jusqua, libelle: t.libelle, montant: t.montant ?? 0 } : { taux: t.taux, jusqua: t.jusqua, libelle: t.libelle }));
    }
    if (a.assiette !== 'aucune' && a.seuil != null) out.seuil = a.seuil;
    return out;
  });
}

interface SimInput { ca: string; charges: string; salaries: string; rank: string; late: boolean }

function Simulator({ current, draft }: { current: TaxParams; draft: TaxParams }) {
  const [s, setS] = useState<SimInput>({ ca: '500000', charges: '100000', salaries: '60000, 45000, 130000', rank: '', late: false });
  const [res, setRes] = useState<{ before: DeclarationPreview | null; after: DeclarationPreview | null; error: string | null }>({ before: null, after: null, error: null });
  const valid = validateParams(draft).length === 0;
  useEffect(() => {
    const salaries = s.salaries.split(/[;,\n]/).map((x) => x.replace(/\s/g, '')).filter(Boolean).map((x, i) => ({ nom: `Salarié ${i + 1}`, salaire: Number(x) }));
    const ca = Number(s.ca.replace(/\s/g, '')), charges = Number(s.charges.replace(/\s/g, ''));
    if (!valid || !Number.isInteger(ca) || !Number.isInteger(charges) || charges < 0 || salaries.some((x) => !Number.isInteger(x.salaire) || x.salaire < 0)) {
      setRes({ before: null, after: null, error: valid ? 'Saisissez des montants entiers positifs.' : 'Corrigez les règles pour lancer la simulation.' }); return;
    }
    const t = window.setTimeout(async () => {
      const call = (params: TaxParams) => supabase.rpc('tax_rules_simulate', { p_params: params, p_ca: ca, p_charges: charges, p_salaries: salaries,
        p_exo_rank: s.rank ? Number(s.rank) : null, p_late: s.late });
      const [a, b] = await Promise.all([call(current), call(draft)]);
      if (a.error || b.error) setRes({ before: null, after: null, error: errorMessage(b.error ?? a.error) });
      else setRes({ before: a.data as DeclarationPreview, after: b.data as DeclarationPreview, error: null });
    }, 350);
    return () => window.clearTimeout(t);
  }, [s, current, draft, valid]);
  const delta = res.before && res.after ? res.after.total - res.before.total : null;
  return (
    <Card title="Simulateur" description="Calcul réel par le serveur, sans enregistrement." icon={<Calculator />}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Chiffre d’affaires (€)" inputMode="text" value={s.ca} onChange={(e) => setS({ ...s, ca: e.target.value })} />
          <TextField label="Charges (€)" inputMode="numeric" value={s.charges} onChange={(e) => setS({ ...s, charges: e.target.value })} />
        </div>
        <TextField label="Salaires de la semaine (€)" value={s.salaries} onChange={(e) => setS({ ...s, salaries: e.target.value })} hint="Séparés par des virgules" />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Exonération" value={s.rank} onChange={(e) => setS({ ...s, rank: e.target.value })}>
            <option value="">Aucune</option>
            {draft.exoActive && Array.from({ length: Math.max(0, Math.min(draft.exoPeriodes || 0, 52)) }, (_, i) => <option key={i} value={i + 1}>{i === 0 ? "1re" : `${i + 1}e`} semaine</option>)}
          </SelectField>
          <label className="mt-7 flex items-center gap-2 text-sm"><input type="checkbox" checked={s.late} onChange={(e) => setS({ ...s, late: e.target.checked })} /> Dépôt en retard</label>
        </div>
      </div>
      {res.error && <div className="mt-4"><Alert tone="warning">{res.error}</Alert></div>}
      {res.after && res.before && (
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-surface-2 p-3"><p className="text-xs text-muted">Règles actuelles</p><p className="tabular text-lg font-semibold">{formatEuro(res.before.total)}</p></div>
            <div className="rounded-lg bg-primary-soft p-3"><p className="text-xs text-primary">Nouvelles règles</p><p className="tabular text-lg font-semibold">{formatEuro(res.after.total)}</p></div>
          </div>
          {delta !== 0 && delta != null && <p className={`text-sm font-medium ${delta > 0 ? 'text-danger' : 'text-success'}`}>{delta > 0 ? '+' : ''}{formatEuro(delta)} pour cette entreprise</p>}
          <details className="rounded-lg border border-border p-3 text-sm"><summary className="cursor-pointer font-medium">Détail du calcul (nouvelles règles)</summary>
            <div className="mt-3"><CalculationBreakdown c={res.after} /></div></details>
        </div>)}
    </Card>
  );
}

export function TaxRulesEditorPage() {
  const q = useQuery(loadVersions, []);
  return <AsyncView state={q}>{(versions) => versions[0]
    ? <RulesEditor current={versions[0]} />
    : <EmptyState title="Aucune règle fiscale">Exécutez la migration 0007 pour charger les règles de la sauvegarde.</EmptyState>}</AsyncView>;
}

function RulesEditor({ current }: { current: RuleVersion }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [draft, setP] = useState<TaxParams>(() => structuredClone(current.params));
  const [confirm, setConfirm] = useState(false);
  const p = useMemo<TaxParams>(() => {
    if (!draft.autresImpots) return draft;
    const { autresImpots, ...rest } = draft;
    // Liste vidée alors qu'elle n'existait pas : aucune modification.
    return autresImpots.length === 0 && !current.params.autresImpots ? rest as TaxParams : { ...rest, autresImpots: cleanAutres(autresImpots) } as TaxParams;
  }, [draft, current.params.autresImpots]);
  const errors = useMemo(() => validateParams(p), [p]);
  const changed = useMemo(() => diffParams(current.params, p), [current.params, p]);
  const up = (patch: Partial<TaxParams>) => setP((x) => ({ ...x, ...patch }));
  const rappel = { actif: p.rappelEcheance?.actif ?? true, heuresAvant: p.rappelEcheance?.heuresAvant ?? 2 };
  const relance = { actif: p.relanceRetard?.actif ?? true, joursApres: p.relanceRetard?.joursApres ?? 4 };
  const demeure = { actif: p.miseEnDemeure?.actif ?? true };
  const delaiMd = p.delaiMiseEnDemeureJours ?? 3;

  return (
    <>
      <PageHeader eyebrow="Finances publiques" title="Modifier les règles fiscales"
        subtitle={<>Basé sur la version {current.version} en vigueur. La nouvelle version s’appliquera aux prochaines déclarations uniquement.</>}
        actions={<>
          <Button variant="secondary" onClick={() => navigate('/fiscalite/regles')}>Annuler</Button>
          <Button disabled={errors.length > 0 || changed.length === 0} onClick={() => setConfirm(true)}><Scale /> Publier la version {current.version + 1}</Button>
        </>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card title="Impôt sur le résultat" description="Barème progressif : chaque taux s’applique à la part du résultat comprise dans sa tranche." icon={<Landmark />}>
            <TrancheEditor rows={p.baremeIS} onChange={(r) => up({ baremeIS: r })} />
          </Card>
          <Card title="Cotisations sociales" icon={<Users />}>
            <div className="mb-4 max-w-xs">
              <SelectField label="Assiette" value={p.baremeCotBase} onChange={(e) => up({ baremeCotBase: e.target.value as TaxParams['baremeCotBase'] })}>
                <option value="individuel">Salaire de chaque salarié</option><option value="masse">Masse salariale totale</option>
              </SelectField>
            </div>
            <TrancheEditor rows={p.baremeCot} onChange={(r) => up({ baremeCot: r })} />
          </Card>
          <Card title="Pénalités et délais" icon={<CalendarClock />}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <NumberInput label="Délai de dépôt" suffix="jours" value={p.delaiJours} onChange={(v) => up({ delaiJours: v })} hint={`Échéance : ${deadlineLabel(p.delaiJours)}`} />
              <NumberInput label="Majoration de retard" suffix="%" step={0.5} value={p.majoration} onChange={(v) => up({ majoration: v })} hint="Appliquée automatiquement après l’échéance" />
              <NumberInput label="Taxation d’office" suffix="%" step={0.5} value={p.majorationOffice} onChange={(v) => up({ majorationOffice: v })} />
              <NumberInput label="Paiement tardif" suffix="%" step={0.5} value={p.majorationImpaye} onChange={(v) => up({ majorationImpaye: v })} />
              <TextField label="Début du suivi" value={p.debutSuivi ?? ''} onChange={(e) => up({ debutSuivi: e.target.value.trim() })} hint="Format AAAA-Snn" />
            </div>
            <p className="mt-3 text-sm text-muted">Paiement des avis d’imposition : au plus tard le <strong>dimanche 23h59</strong> (heure de Paris) de la semaine où l’avis est émis.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-4 py-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={rappel.actif} onChange={(e) => up({ rappelEcheance: { ...rappel, actif: e.target.checked } })} /> Rappel Discord avant l’échéance</label>
              {rappel.actif && (
                <span className="flex items-center gap-2">
                  <input type="number" min={1} max={48} aria-label="Heures avant l’échéance" className="field-input tabular w-20"
                    value={Number.isNaN(rappel.heuresAvant) ? '' : rappel.heuresAvant} onChange={(e) => up({ rappelEcheance: { ...rappel, heuresAvant: e.target.value === '' ? Number.NaN : Number(e.target.value) } })} />
                  h avant l’échéance (envoi à {Number.isInteger(rappel.heuresAvant) && rappel.heuresAvant >= 1 && rappel.heuresAvant <= 24 ? `${String(24 - rappel.heuresAvant).padStart(2, '0')}h00` : '—'}, heure de Paris)</span>)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-4 py-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={relance.actif} onChange={(e) => up({ relanceRetard: { ...relance, actif: e.target.checked } })} /> Relance Discord si toujours rien</label>
              {relance.actif && (
                <span className="flex items-center gap-2">
                  <input type="number" min={1} max={6} aria-label="Jours après la date limite" className="field-input tabular w-20"
                    value={Number.isNaN(relance.joursApres) ? '' : relance.joursApres} onChange={(e) => up({ relanceRetard: { ...relance, joursApres: e.target.value === '' ? Number.NaN : Number(e.target.value) } })} />
                  jours après la date limite</span>)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-4 py-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={demeure.actif} onChange={(e) => up({ miseEnDemeure: { actif: e.target.checked } })} /> Mise en demeure si la semaine n’est toujours pas déposée à la date limite suivante</label>
              {demeure.actif && (
                <span className="flex items-center gap-2">régularisation sous
                  <input type="number" min={1} max={30} aria-label="Délai de régularisation" className="field-input tabular w-20"
                    value={Number.isNaN(delaiMd) ? '' : delaiMd} onChange={(e) => up({ delaiMiseEnDemeureJours: e.target.value === '' ? Number.NaN : Number(e.target.value) })} />
                  jours</span>)}
            </div>
          </Card>
          <Card title="Charges déductibles" description="Limite les charges déduites du résultat et exige des justificatifs pour les montants importants." icon={<Scale />}>
            <div className="grid gap-4 sm:grid-cols-2">
              <OptionalNumber label="Plafond des charges" suffix="% du CA" value={p.chargesPlafondPct} onChange={(v) => up({ chargesPlafondPct: v })}
                hint="Au-delà, le surplus n’est pas déduit, sauf si l’entreprise joint des justificatifs. Vide = pas de plafond." />
              <OptionalNumber label="Justificatif obligatoire dès" suffix="€" value={p.justifSeuil} onChange={(v) => up({ justifSeuil: v })}
                hint="Sans justificatif au-delà de ce montant, une alerte est levée. Vide = jamais." />
            </div>
          </Card>
          <Card title="Autres impôts et taxes" description="Créez vos propres catégories : ce qu’elles taxent, comment elles se calculent et à partir de quel montant. Elles s’ajoutent à chaque déclaration, la majoration de retard s’y applique aussi." icon={<Layers />}>
            <AutresImpotsEditor items={(draft.autresImpots ?? []) as DraftAutre[]} onChange={(l) => up({ autresImpots: l })} />
          </Card>
          <Card title="Exonération de démarrage" description="Réduction appliquée aux premières semaines d’activité d’une entreprise." icon={<Percent />}>
            <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={p.exoActive} onChange={(e) => up({ exoActive: e.target.checked })} /> Exonération active</label>
            {p.exoActive && (
              <div className="grid gap-6 md:grid-cols-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberInput label="Sur l’impôt" suffix="%" step={0.5} value={p.exoIS} onChange={(v) => up({ exoIS: v })} />
                  <NumberInput label="Sur les cotisations" suffix="%" step={0.5} value={p.exoCot} onChange={(v) => up({ exoCot: v })} />
                  <NumberInput label="Durée" suffix="sem." value={p.exoPeriodes} onChange={(v) => up({ exoPeriodes: v })} />
                  <label className="mt-7 flex items-center gap-2 text-sm"><input type="checkbox" checked={p.exoDegressif} onChange={(e) => up({ exoDegressif: e.target.checked })} /> Dégressive</label>
                </div>
                <table className="w-full self-start text-sm">
                  <thead className="text-xs text-muted"><tr><th className="py-1 text-left font-medium">Semaine</th><th className="text-right font-medium">Impôt</th><th className="text-right font-medium">Cotisations</th></tr></thead>
                  <tbody className="tabular">{exemptionSchedule(p).map((r) => <tr key={r.rang} className="border-t border-border"><td className="py-1.5">{r.rang}</td><td className="text-right">−{r.is} %</td><td className="text-right">−{r.cot} %</td></tr>)}</tbody>
                </table>
              </div>)}
          </Card>
        </div>
        <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          {errors.length > 0 && <Alert tone="danger" title="À corriger avant publication"><ul className="list-disc pl-4">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
          <Card title="Modifications" icon={<Sparkles />}>
            {changed.length === 0 ? <p className="text-sm text-muted">Aucune modification par rapport à la version en vigueur.</p>
              : <div className="flex flex-wrap gap-1.5">{changed.map((k) => <Badge key={k} tone="info">{paramLabel(k)}</Badge>)}</div>}
          </Card>
          <Simulator current={current.params} draft={p} />
        </div>
      </div>
      {confirm && <ConfirmDialog open title={`Publier la version ${current.version + 1}`} reason="required" confirmLabel="Publier"
        message={<>Paramètres modifiés : <strong>{changed.map(paramLabel).join(', ')}</strong>. Les déclarations déjà déposées et les bulletins émis ne changent pas. Les agents des Finances publiques seront notifiés.</>}
        onClose={() => setConfirm(false)} onConfirm={async (reason) => {
          unwrap(await supabase.rpc('tax_rules_publish', { p_params: p, p_reason: reason }));
          toast('success', `Version ${current.version + 1} publiée`); navigate('/fiscalite/regles');
        }} />}
    </>
  );
}
