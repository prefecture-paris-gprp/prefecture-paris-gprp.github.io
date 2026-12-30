import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, RefreshCw, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';

export interface DeclarationAlert { id: string; declaration_id: string; company_id: string; period: string; code: string; level: 1 | 2 | 3; message: string;
  created_at: string; resolved_at: string | null; resolved_by_name: string | null; resolution_note: string | null }

export const LEVELS = {
  1: { label: 'Information', cls: 'bg-sky-100 text-sky-800 border-sky-200', Icon: Info },
  2: { label: 'Attention', cls: 'bg-amber-100 text-amber-900 border-amber-300', Icon: AlertTriangle },
  3: { label: 'Grave', cls: 'bg-red-100 text-red-800 border-red-300', Icon: OctagonAlert },
} as const;

/** Pastille résumant les alertes ouvertes d'une déclaration (niveau le plus élevé + nombre). */
export function AlertsBadge({ alerts }: { alerts: DeclarationAlert[] }) {
  const open = alerts.filter((a) => !a.resolved_at);
  if (alerts.length === 0) return <span className="text-xs text-muted">—</span>;
  if (open.length === 0) return <span className="inline-flex items-center gap-1 text-xs text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Classée(s)</span>;
  const max = Math.max(...open.map((a) => a.level)) as 1 | 2 | 3;
  const L = LEVELS[max];
  return <span title={open.map((a) => a.message).join('\n')} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${L.cls}`}><L.Icon className="h-3.5 w-3.5" />{L.label}{open.length > 1 ? ` · ${open.length}` : ''}</span>;
}

/** Liste des alertes d'une déclaration, avec classement motivé. */
export function AlertsPanel({ declarationId, onChange }: { declarationId: string; onChange?: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<DeclarationAlert[] | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const load = () => supabase.from('declaration_alerts').select('*').eq('declaration_id', declarationId).order('level', { ascending: false })
    .then(({ data }) => setList((data ?? []) as DeclarationAlert[]));
  useEffect(() => { void load(); }, [declarationId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <Spinner label="Contrôle…" />;
  const ia = <AiReviewCard declarationId={declarationId} onDone={() => { void load(); onChange?.(); }} />;
  if (list.length === 0) return <div className="space-y-2"><p className="flex items-center gap-1.5 rounded-lg bg-green-50 p-2 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" /> Aucune incohérence détectée par les contrôles.</p>{ia}</div>;
  return (
    <div className="space-y-2" data-testid="declaration-alerts">
      <p className="field-label">Contrôle automatique</p>
      {list.map((a) => {
        const L = LEVELS[a.level];
        const fromIa = a.code.startsWith('ia_');
        return (
          <div key={a.id} className={`rounded-lg border p-2 text-sm ${a.resolved_at ? 'border-border bg-surface-2 text-muted' : L.cls}`}>
            <div className="flex items-start gap-2">{fromIa ? <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-label="Analyse IA" /> : <L.Icon className="mt-0.5 h-4 w-4 shrink-0" />}
              <div className="min-w-0 flex-1"><b>{L.label}</b> — {fromIa ? a.message.replace(/^IA — /, '') : a.message}{fromIa && <span className="ml-1 rounded bg-white/60 px-1 text-[10px] font-semibold uppercase">IA</span>}
                {a.resolved_at && <p className="mt-1 text-xs">Classée par {a.resolved_by_name} le {formatDateTime(a.resolved_at)} : « {a.resolution_note} »</p>}</div>
              {!a.resolved_at && can({ all: ['finance.declarations'] }) && resolving !== a.id && <Button size="sm" variant="secondary" onClick={() => { setResolving(a.id); setNote(''); }}>Classer</Button>}
            </div>
            {resolving === a.id && <div className="mt-2 flex gap-2"><div className="flex-1"><TextField label="Pourquoi la classer ?" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. fermeture pour travaux vérifiée" /></div>
              <Button className="self-end" size="sm" disabled={!note.trim()} onClick={async () => {
                try { unwrap(await supabase.rpc('declaration_alert_resolve', { p_id: a.id, p_note: note })); setResolving(null); await load(); onChange?.(); }
                catch (e) { toast('danger', errorMessage(e)); }
              }}>Confirmer</Button></div>}
          </div>);
      })}
      {ia}
    </div>
  );
}

export interface AiReview { declaration_id: string; status: 'pending' | 'running' | 'done' | 'error'; resume: string | null; risque: number | null;
  anomalies: { titre: string; explication: string; niveau: number }[]; error: string | null; model: string | null; analysed_at: string | null; requested_by_name: string | null; attempts: number }

const RISQUES = ['Rien à signaler', 'Risque faible', 'Risque moyen', 'Risque élevé'] as const;
const RISQUE_CLS = ['bg-green-50 text-green-800 border-green-200', 'bg-sky-50 text-sky-800 border-sky-200', 'bg-amber-50 text-amber-900 border-amber-300', 'bg-red-50 text-red-800 border-red-300'] as const;

/** Lance l'analyse IA d'une déclaration tout de suite (agents des déclarations). */
export async function runDeclarationAi(declarationId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('declaration-ai', { body: { declaration: declarationId } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const msg = ctx && typeof ctx.json === 'function' ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null;
    throw new Error(msg ?? error.message);
  }
  if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
}

/** Résumé de l'analyse IA (Gemini) d'une déclaration, avec relance manuelle. */
export function AiReviewCard({ declarationId, onDone }: { declarationId: string; onDone?: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [r, setR] = useState<AiReview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const load = () => supabase.from('declaration_ai_reviews').select('*').eq('declaration_id', declarationId).maybeSingle()
    .then(({ data }) => setR((data ?? null) as AiReview | null));
  useEffect(() => { void load(); }, [declarationId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Analyse en attente : on revient voir toutes les 15 secondes.
  useEffect(() => {
    if (!r || (r.status !== 'pending' && r.status !== 'running')) return;
    const t = setInterval(() => { if (!document.hidden) void load().then(() => onDone?.()); }, 15000);
    return () => clearInterval(t);
  }, [r?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (r === undefined) return null;
  const canRun = can({ all: ['finance.declarations'] });
  const run = async () => {
    setBusy(true);
    try { await runDeclarationAi(declarationId); toast('success', 'Analyse IA terminée'); }
    catch (e) { toast('danger', errorMessage(e)); }
    finally { setBusy(false); await load(); onDone?.(); }
  };
  const risque = r?.status === 'done' ? Math.min(3, Math.max(0, r.risque ?? 0)) : null;
  return (
    <div className={`rounded-lg border p-2 text-sm ${risque !== null ? RISQUE_CLS[risque] : 'border-border bg-surface-2'}`} data-testid="declaration-ai">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0" />
        <b className="flex-1">Analyse IA{risque !== null ? ` — ${RISQUES[risque]}` : ''}</b>
        {canRun && <Button size="sm" variant="secondary" loading={busy} onClick={run}>{r ? 'Relancer l’analyse' : 'Analyser avec l’IA'}</Button>}
      </div>
      {!r && <p className="mt-1 text-xs text-muted">Pas encore analysée par l’IA.</p>}
      {r && (r.status === 'pending' || r.status === 'running') && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Spinner label="Analyse en cours (quelques minutes au plus)…" /></p>}
      {r?.status === 'error' && <p className="mt-1 text-xs text-red-700">Échec de l’analyse{r.attempts < 3 ? ' (nouvel essai automatique)' : ''} : {r.error}</p>}
      {r?.status === 'done' && <>
        {r.resume && <p className="mt-1">{r.resume}</p>}
        {r.anomalies.length === 0 && <p className="mt-1 text-xs">Aucune anomalie relevée par l’IA.</p>}
        <p className="mt-1 text-xs opacity-80">Analysée le {formatDateTime(r.analysed_at ?? '')}{r.requested_by_name ? ` à la demande de ${r.requested_by_name}` : ''}. Les anomalies relevées figurent dans les alertes ci-dessus (marquées IA) ; l’IA peut se tromper : vérifiez avant de sanctionner.</p>
      </>}
    </div>
  );
}

type Sensibilite = 'basse' | 'normale' | 'haute';
const SENSIBILITES: { v: Sensibilite; label: string; help: string }[] = [
  { v: 'basse', label: 'Basse (recommandée)', help: 'Alerte seulement pour une anomalie grave d’une déclaration que l’IA juge à risque.' },
  { v: 'normale', label: 'Normale', help: 'Alerte aussi pour les points « à vérifier ».' },
  { v: 'haute', label: 'Haute', help: 'Toutes les remarques de l’IA deviennent des alertes (beaucoup de bruit).' },
];

/** Réglage : analyse IA automatique de chaque déclaration déposée. */
function AiSettingsCard({ edit }: { edit: boolean }) {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('declaration_ai_settings')) as { actif: boolean; sensibilite: Sensibilite; enAttente: number; erreurs: number }, []);
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Analyse par l’IA (Gemini)">
      <AsyncView state={q}>{(v) => (
        <div className="space-y-2 text-sm">
          <p className="text-muted">En plus des contrôles ci-dessous, chaque déclaration déposée est relue par l’IA, qui compare avec l’historique de l’entreprise, ses registres et les entreprises du même secteur. Les anomalies retenues selon la sensibilité s’ajoutent aux alertes (marquées IA).</p>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" disabled={!edit || busy} checked={v.actif} onChange={async (e) => {
              setBusy(true);
              try { unwrap(await supabase.rpc('declaration_ai_settings_save', { p_actif: e.target.checked, p_sensibilite: v.sensibilite })); await q.reload(); toast('success', e.target.checked ? 'Analyse IA activée' : 'Analyse IA désactivée'); }
              catch (err) { toast('danger', errorMessage(err)); } finally { setBusy(false); }
            }} />
            Analyser automatiquement chaque déclaration déposée
          </label>
          <label className="block">
            <span className="font-medium">Sensibilité des alertes</span>
            <select className="field-input mt-1 w-auto" aria-label="Sensibilité des alertes IA" disabled={!edit || busy} value={v.sensibilite} onChange={async (e) => {
              setBusy(true);
              try { unwrap(await supabase.rpc('declaration_ai_settings_save', { p_actif: v.actif, p_sensibilite: e.target.value })); await q.reload(); toast('success', 'Sensibilité enregistrée'); }
              catch (err) { toast('danger', errorMessage(err)); } finally { setBusy(false); }
            }}>
              {SENSIBILITES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
            </select>
            <span className="mt-1 block text-xs text-muted">{SENSIBILITES.find((s) => s.v === v.sensibilite)?.help} Les autres remarques restent lisibles dans l’analyse IA de chaque déclaration. Les notifications ne partent que pour une anomalie grave.</span>
          </label>
          <p className="text-xs text-muted">{v.enAttente} en attente d’analyse{v.erreurs ? ` · ${v.erreurs} en échec` : ''}. Un agent peut aussi lancer ou relancer l’analyse depuis une déclaration.</p>
        </div>)}</AsyncView>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Réglages
// -----------------------------------------------------------------------------
interface Rule { actif: boolean; niveau?: number; info?: number | null; attention?: number | null; grave?: number | null; nombre?: number }
interface Settings { semaines: number; caMin: number; notifier: number; regles: Record<string, Rule> }

export const RULES: { code: string; label: string; help: string; unit?: string; kind: 'seuils' | 'niveau' }[] = [
  { code: 'baisse_ca', label: 'Chiffre d’affaires en forte baisse', help: 'Baisse par rapport à la moyenne des semaines précédentes.', unit: '% de baisse', kind: 'seuils' },
  { code: 'hausse_ca', label: 'Chiffre d’affaires en forte hausse', help: 'Hausse par rapport à la moyenne des semaines précédentes.', unit: '% de hausse', kind: 'seuils' },
  { code: 'masse_sup_ca', label: 'Salaires trop élevés par rapport au CA', help: 'Salaires déclarés en pourcentage du chiffre d’affaires.', unit: '% du CA', kind: 'seuils' },
  { code: 'charges_sup_ca', label: 'Charges trop élevées par rapport au CA', help: 'Charges déclarées en pourcentage du chiffre d’affaires.', unit: '% du CA', kind: 'seuils' },
  { code: 'salaries_manquants', label: 'Salariés non déclarés', help: 'Salariés inscrits dans l’onglet Salariés mais absents de la déclaration.', unit: 'salarié(s)', kind: 'seuils' },
  { code: 'masse_inferieure_registre', label: 'Salaires sous-déclarés', help: 'Écart avec les salaires hebdomadaires inscrits dans l’onglet Salariés.', unit: '% en moins', kind: 'seuils' },
  { code: 'charges_ecart_registre', label: 'Charges différentes du registre', help: 'Écart avec les charges saisies dans « Charges et compte » (si l’entreprise s’en sert).', unit: '% d’écart', kind: 'seuils' },
  { code: 'solde_incoherent', label: 'Solde du compte incohérent', help: 'Le solde a plus augmenté que le chiffre d’affaires : revenus non déclarés ?', unit: '% du CA', kind: 'seuils' },
  { code: 'rectif_baisse', label: 'Rectificative qui baisse le CA', help: 'Baisse du chiffre d’affaires par rapport à la déclaration corrigée.', unit: '% de baisse', kind: 'seuils' },
  { code: 'retards_repetes', label: 'Retards répétés', help: 'Déclarations en retard sur les 8 dernières semaines.', unit: 'retard(s)', kind: 'seuils' },
  { code: 'sans_activite_incoherente', label: '« Sans activité » contredit par le registre', help: 'Déclarée sans activité alors que des charges ou des salaires figurent au registre.', kind: 'niveau' },
  { code: 'ca_nul_salaires', label: 'Aucun CA mais des salaires', help: 'Chiffre d’affaires nul ou négatif alors que des salaires sont versés.', kind: 'niveau' },
  { code: 'charges_non_justifiees', label: 'Charges importantes sans justificatif', help: 'Charges au-delà du seuil fixé dans les règles fiscales, sans justificatif joint.', kind: 'niveau' },
  { code: 'ca_repetitif', label: 'Même chiffre d’affaires plusieurs semaines', help: 'Montant identique d’une semaine à l’autre (chiffres inventés ?).', kind: 'niveau' },
];

function Threshold({ label, value, onChange, disabled }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; disabled?: boolean }) {
  return <input aria-label={label} title={label} type="number" min={0} disabled={disabled} className="field-input w-20 text-right" value={value ?? ''} placeholder="—"
    onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
}

export function DeclarationAlertsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const edit = can({ all: ['finance.rules'] });
  const q = useQuery(async () => unwrap(await supabase.rpc('declaration_alert_settings')) as Settings, []);
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setS(structuredClone(q.data)); }, [q.data]);
  const setRule = (code: string, patch: Partial<Rule>) => s && setS({ ...s, regles: { ...s.regles, [code]: { actif: false, ...s.regles[code], ...patch } as Rule } });
  const open = useQuery(async () => unwrap(await supabase.from('declaration_alerts').select('level').is('resolved_at', null)) as { level: number }[], []);
  return (
    <>
      <PageHeader eyebrow="Finances publiques" title="Alertes des déclarations"
        subtitle="Chaque déclaration déposée est contrôlée automatiquement. Réglez ici les contrôles et, pour chacun, à partir de quand l’alerte est une information, une attention ou une alerte grave."
        actions={<>
          <Button variant="secondary" onClick={async () => { try { const n = unwrap(await supabase.rpc('declaration_alerts_recheck', { p_period: null })) as number; toast('success', `${n} déclaration(s) en attente recontrôlée(s)`); await open.reload(); } catch (e) { toast('danger', errorMessage(e)); } }}><RefreshCw /> Recontrôler les déclarations en attente</Button>
          {edit && <Button loading={busy} disabled={!s} onClick={async () => {
            setBusy(true);
            try { unwrap(await supabase.rpc('declaration_alert_settings_save', { p_value: s })); toast('success', 'Réglages enregistrés'); await q.reload(); }
            catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Enregistrer</Button>}</>} />
      {open.data && <div className="mb-4 flex flex-wrap gap-2 text-sm">{([3, 2, 1] as const).map((l) => {
        const L = LEVELS[l]; const n = open.data!.filter((a) => a.level === l).length;
        return <Link key={l} to="/fiscalite/declarations?alertes=1" className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${L.cls}`}><L.Icon className="h-4 w-4" />{n} {L.label.toLowerCase()}{n > 1 ? 's' : ''} à examiner</Link>;
      })}</div>}
      <AsyncView state={q}>{() => !s ? <Spinner label="Chargement…" /> : (
        <div className="space-y-6">
          {!edit && <Alert tone="info">Lecture seule : la modification demande la permission « Modifier les règles fiscales ».</Alert>}
          <Card title="Général">
            <fieldset disabled={!edit} className="grid gap-3 sm:grid-cols-3">
              <TextField label="Semaines de référence (moyenne)" type="number" min={1} max={26} value={String(s.semaines)} onChange={(e) => setS({ ...s, semaines: Number(e.target.value) })} hint="Pour comparer le chiffre d’affaires" />
              <TextField label="Chiffre d’affaires minimum (€)" type="number" min={0} value={String(s.caMin)} onChange={(e) => setS({ ...s, caMin: Number(e.target.value) })} hint="En dessous, pas d’alerte de variation" />
              <SelectField label="Prévenir les agents à partir de" value={String(s.notifier)} onChange={(e) => setS({ ...s, notifier: Number(e.target.value) })}
                hint="Notification aux agents des déclarations, et Discord si l’événement est configuré">
                <option value="1">Information</option><option value="2">Attention</option><option value="3">Grave</option><option value="4">Jamais</option>
              </SelectField>
            </fieldset>
          </Card>
          <AiSettingsCard edit={edit} />
          <Card title="Contrôles" padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="p-3">Contrôle</th><th className="p-3">Actif</th>
                  <th className="p-3"><span className="text-sky-700">Information</span></th><th className="p-3"><span className="text-amber-700">Attention</span></th><th className="p-3"><span className="text-red-700">Grave</span></th><th className="p-3">Unité</th></tr></thead>
                <tbody className="divide-y divide-border">{RULES.map((r) => {
                  const v = s.regles[r.code] ?? { actif: false };
                  return (
                    <tr key={r.code} className={v.actif ? '' : 'opacity-60'}>
                      <td className="p-3"><p className="font-medium">{r.label}</p><p className="text-xs text-muted">{r.help}</p></td>
                      <td className="p-3"><input type="checkbox" aria-label={`Activer : ${r.label}`} disabled={!edit} checked={v.actif} onChange={(e) => setRule(r.code, { actif: e.target.checked })} /></td>
                      {r.kind === 'seuils' ? (['info', 'attention', 'grave'] as const).map((k) => (
                        <td key={k} className="p-3"><Threshold label={`${r.label} — ${k}`} disabled={!edit || !v.actif} value={v[k]} onChange={(n) => setRule(r.code, { [k]: n })} /></td>))
                        : <td colSpan={3} className="p-3"><div className="flex flex-wrap items-center gap-2">
                          <select aria-label={`Niveau : ${r.label}`} className="field-input w-auto" disabled={!edit || !v.actif} value={String(v.niveau ?? 2)} onChange={(e) => setRule(r.code, { niveau: Number(e.target.value) })}>
                            <option value="1">Information</option><option value="2">Attention</option><option value="3">Grave</option></select>
                          {r.code === 'ca_repetitif' && <label className="flex items-center gap-1 text-xs">à partir de <Threshold label="Nombre de semaines identiques" disabled={!edit || !v.actif} value={v.nombre ?? 3} onChange={(n) => setRule(r.code, { nombre: n ?? 3 })} /> semaines</label>}
                        </div></td>}
                      <td className="p-3 text-xs text-muted">{r.unit ?? ''}</td>
                    </tr>);
                })}</tbody>
              </table>
            </div>
            <p className="p-3 text-xs text-muted">Laissez une case vide pour ne pas utiliser ce niveau. Le niveau retenu est le plus élevé atteint. Les alertes déjà classées ne sont jamais rouvertes.</p>
          </Card>
        </div>)}</AsyncView>
    </>
  );
}
