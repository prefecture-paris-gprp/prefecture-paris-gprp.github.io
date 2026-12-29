import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCopy, FilePenLine, Scale } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { TextArea, TextField } from '@/components/ui/Field';
import { Alert, Badge } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { formatEuro, periodDays } from '@/lib/format';
import type { Declaration } from '@/types/db';
import { addDays, applyValues, CLASSES, compare, datePaieProposee, joursDePaie, parseReleve, salairesLeDeNote, type Classe, type Comparaison, type ReleveApply } from './releve';

const storeKey = (company: string) => `releve-classes-${company}`;
function loadClasses(company: string): Record<string, Classe> {
  try { return JSON.parse(localStorage.getItem(storeKey(company)) ?? '{}') as Record<string, Classe>; } catch { return {}; }
}
function saveClasses(company: string, v: Record<string, Classe>) {
  try { localStorage.setItem(storeKey(company), JSON.stringify(v)); } catch { /* stockage indisponible */ }
}

/** Jours couverts par la déclaration (figés à son dépôt ; semaine de l'entreprise). */
function weekOf(d: Pick<Declaration, 'period' | 'period_start' | 'period_end'>) {
  if (d.period_start && d.period_end) return { debut: d.period_start, fin: d.period_end };
  const w = periodDays(d.period)!;
  return { debut: w.start, fin: w.end };
}
const frDay = (iso: string) => iso.split('-').reverse().join('/');

/** Date de versement des salaires : la semaine même ou la semaine suivante. Les jours de paie
 *  trouvés dans le relevé sont proposés ; un seul jour trouvé est repris automatiquement. */
function PaieDate({ week, value, onChange, jours }: {
  week: { debut: string; fin: string }; value: string; onChange: (v: string) => void; jours: { date: string; nombre: number; total: number }[];
}) {
  const fin = addDays(week.fin, 7);
  const hors = value && (value < week.debut || value > fin);
  const touched = useRef(false);
  const auto = datePaieProposee(jours);
  useEffect(() => { if (!touched.current && auto && !value) onChange(auto); }, [auto, value, onChange]);
  const set = (v: string) => { touched.current = true; onChange(v); };
  return (
    <div className="space-y-1.5">
      <TextField label="Salaires de la semaine versés le" type="date" min={week.debut} max={fin} value={value} onChange={(e) => set(e.target.value)}
        error={hors ? `Choisissez une date entre le ${frDay(week.debut)} et le ${frDay(fin)}` : undefined}
        hint={value && !hors
          ? <>Seules les paies du relevé faites le {frDay(value)} comptent comme salaires de la semaine{value > week.fin ? ' (versés la semaine suivante)' : ''}. <button type="button" className="underline" onClick={() => set('')}>Effacer</button></>
          : 'Laissez vide si les salaires ont été versés pendant la semaine. Versés la semaine d’après : indiquez le jour du versement.'} />
      {jours.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">{jours.length > 1 ? 'Jours de paie trouvés dans le relevé, choisissez celui de cette semaine :' : 'Jour de paie trouvé dans le relevé :'}</span>
          {jours.map((j) => (
            <button key={j.date} type="button" onClick={() => set(j.date)}
              className={`rounded-full border px-2 py-0.5 ${value === j.date ? 'border-primary bg-primary-soft font-medium text-primary' : 'border-border hover:bg-surface-2'}`}>
              {frDay(j.date)}{j.date > week.fin ? ' (sem. suivante)' : ''} · {j.nombre} paie{j.nombre > 1 ? 's' : ''} · {formatEuro(Math.round(j.total))}
            </button>))}
        </div>)}
    </div>
  );
}

/** Comparaison d'une déclaration avec le relevé bancaire collé depuis Excel (calcul local, rien n'est envoyé). */
export function ReleveCompareModal({ d, onClose, onApply }: { d: Declaration; onClose: () => void; onApply?: (v: ReleveApply) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [onlyWeek, setOnlyWeek] = useState(true);
  const [paieLe, setPaieLe] = useState(() => salairesLeDeNote(d.note) ?? '');
  const [classes, setClasses] = useState<Record<string, Classe>>(() => loadClasses(d.company_id));
  const week = useMemo(() => weekOf(d), [d]);
  const parsed = useMemo(() => parseReleve(text), [text]);
  const jours = useMemo(() => joursDePaie(parsed.lignes, week, classes), [parsed, week, classes]);
  const cmp = useMemo(() => compare(parsed.lignes, onlyWeek ? week : null, classes, d.salaries, paieLe || null), [parsed, onlyWeek, week, classes, d.salaries, paieLe]);
  const setClasse = (g: string, c: Classe) => setClasses((cur) => { const next = { ...cur, [g]: c }; saveClasses(d.company_id, next); return next; });
  const has = parsed.lignes.length > 0;

  const copy = async () => {
    try { await navigator.clipboard.writeText(summaryText(d, cmp, week)); toast('success', 'Résumé copié'); }
    catch { toast('danger', 'Copie impossible : sélectionnez le texte à la main'); }
  };

  return (
    <Modal open size="lg" title={`Relevé bancaire / déclaration ${d.ref}`} onClose={onClose} footer={<>
      {has && <Button variant="secondary" onClick={() => void copy()}><ClipboardCopy /> Copier le résumé</Button>}
      {has && onApply && <Button onClick={() => onApply(applyValues(cmp, onlyWeek ? week.debut : null, onlyWeek ? week.fin : null, 'rectification', onlyWeek ? paieLe || null : null))}><FilePenLine /> Appliquer (rectificative)</Button>}
      <Button variant={has && onApply ? 'secondary' : 'primary'} onClick={onClose}>Fermer</Button>
    </>}>
      <div className="space-y-4">
        <TextArea label="Relevé bancaire" rows={has ? 4 : 9} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
          placeholder={'Collez ici les lignes du relevé, copiées depuis Excel, Google Sheets ou le tableau de la banque.\nColonnes reconnues : Date, Sens, Catégorie, Libellé, Contrepartie, Montant (ou Débit / Crédit), Pris en compte.'}
          hint="Le calcul se fait sur votre appareil : le relevé n’est ni envoyé ni enregistré." />
        {text.trim() && !has && <Alert tone="warning">Aucune ligne lisible : il faut au moins une colonne de date et une colonne de montant.</Alert>}
        {has && <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>{parsed.lignes.length} ligne{parsed.lignes.length > 1 ? 's' : ''} lue{parsed.lignes.length > 1 ? 's' : ''}</span>
            {onlyWeek && <span>{cmp.dansPeriode.length} dans la semaine</span>}
            {cmp.salairesHorsSemaine.length > 0 && <span>{cmp.salairesHorsSemaine.length} salaire{cmp.salairesHorsSemaine.length > 1 ? 's' : ''} versé{cmp.salairesHorsSemaine.length > 1 ? 's' : ''} le {frDay(cmp.salairesHorsSemaine[0]!.date!)} (compté{cmp.salairesHorsSemaine.length > 1 ? 's' : ''})</span>}
            {cmp.horsPeriode.length > 0 && <span>{cmp.horsPeriode.length} hors semaine</span>}
            {cmp.nonPrises.length > 0 && <span>{cmp.nonPrises.length} non prise{cmp.nonPrises.length > 1 ? 's' : ''} en compte</span>}
            {parsed.ignorees > 0 && <span>{parsed.ignorees} illisible{parsed.ignorees > 1 ? 's' : ''}</span>}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyWeek} onChange={(e) => setOnlyWeek(e.target.checked)} />
            Seulement la semaine déclarée (du {frDay(week.debut)} au {frDay(week.fin)})</label>
          {onlyWeek && <PaieDate week={week} value={paieLe} onChange={setPaieLe} jours={jours} />}
          <Ecarts d={d} cmp={cmp} />
          <section>
            <h3 className="mb-1 text-sm font-semibold">Classement des opérations</h3>
            <p className="mb-2 text-xs text-muted">Chaque type d’opération est classé automatiquement ; corrigez si besoin (le choix est retenu pour cette entreprise).</p>
            <div className="space-y-2">{cmp.groupes.map((g) => (
              <div key={g.groupe} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="w-full min-w-0 break-words sm:w-auto sm:flex-1">{g.groupe} <span className="text-muted">({g.nombre})</span></span>
                <span className="tabular flex-1 font-medium sm:flex-none">{formatEuro(g.total)}</span>
                <select aria-label={`Classement : ${g.groupe}`} className="field-input w-auto py-1 text-sm" value={classes[g.groupe] ?? g.classe}
                  onChange={(e) => setClasse(g.groupe, e.target.value as Classe)}>
                  {CLASSES.map((c) => <option key={c.value} value={c.value} title={c.help}>{c.label}</option>)}
                </select>
              </div>))}
              {cmp.groupes.length === 0 && <p className="text-sm text-muted">Aucune opération dans la semaine déclarée.</p>}
            </div>
          </section>
          {cmp.salaries.length > 0 && <Salaries cmp={cmp} />}
          {cmp.horsPeriode.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer">Lignes hors de la semaine ({cmp.horsPeriode.length})</summary>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">{cmp.horsPeriode.slice(0, 100).map((l) => (
                <li key={l.n}>{frDay(l.date!)} {l.heure} · {l.groupe}{l.contrepartie && ` · ${l.contrepartie}`} · {formatEuro(l.montant)}</li>))}</ul>
            </details>)}
        </>}
      </div>
    </Modal>
  );
}

type Tone = 'success' | 'warning' | 'danger' | 'neutral';
function verdict(kind: 'ca' | 'charges' | 'salaires', declare: number, releve: number): { tone: Tone; text: string } {
  const ecart = releve - declare;
  const tol = Math.max(1, Math.abs(declare) * 0.005);
  if (Math.abs(ecart) <= tol) return { tone: 'success', text: 'Conforme' };
  if (kind === 'ca') return ecart > 0 ? { tone: 'danger', text: 'CA sous-déclaré' } : { tone: 'warning', text: 'CA déclaré supérieur au relevé' };
  if (kind === 'charges') return ecart < 0 ? { tone: 'danger', text: 'Charges non justifiées par le relevé' } : { tone: 'neutral', text: 'Charges sous-déclarées' };
  return ecart < 0 ? { tone: 'warning', text: 'Salaires déclarés non versés' } : { tone: 'warning', text: 'Salaires versés non déclarés' };
}

function Ecarts({ d, cmp }: { d: Declaration; cmp: Comparaison }) {
  const rows: { kind: 'ca' | 'charges' | 'salaires'; label: string; declare: number; releve: number }[] = [
    { kind: 'ca', label: 'Chiffre d’affaires', declare: d.ca, releve: cmp.totaux.ca },
    { kind: 'charges', label: 'Charges', declare: d.charges, releve: cmp.totaux.charges },
    { kind: 'salaires', label: 'Salaires', declare: d.masse, releve: cmp.totaux.salaires },
  ];
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Scale className="h-4 w-4" /> Déclaré / relevé</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted"><tr><th className="text-left font-medium"></th><th className="text-right font-medium">Déclaré</th><th className="text-right font-medium">Relevé</th><th className="text-right font-medium">Écart</th></tr></thead>
          <tbody>{rows.map((r) => {
            const v = verdict(r.kind, r.declare, r.releve);
            return (
              <tr key={r.kind} className="border-t border-border">
                <td className="min-w-[7.5rem] py-1.5 pr-2"><div className="font-medium">{r.label}</div><Badge wrap tone={v.tone}>{v.text}</Badge></td>
                <td className="tabular whitespace-nowrap pl-2 text-right">{formatEuro(r.declare)}</td>
                <td className="tabular whitespace-nowrap pl-2 text-right">{formatEuro(r.releve)}</td>
                <td className={`tabular whitespace-nowrap pl-2 text-right font-semibold ${v.tone === 'danger' ? 'text-danger' : v.tone === 'warning' ? 'text-warning' : ''}`}>{r.releve - r.declare > 0 ? '+' : ''}{formatEuro(r.releve - r.declare)}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Hors comparaison : retraits {formatEuro(cmp.totaux.retrait)} · impôts payés {formatEuro(cmp.totaux.impots)}
        {cmp.totaux.ignore ? ` · ignoré ${formatEuro(cmp.totaux.ignore)}` : ''}. Classez les retraits en « Charges » s’ils correspondent à des achats.
      </p>
    </section>
  );
}

function Salaries({ cmp }: { cmp: Comparaison }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Salariés</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted"><tr><th className="text-left font-medium">Nom</th><th className="text-right font-medium">Déclaré</th><th className="text-right font-medium">Versé (relevé)</th><th className="text-right font-medium">Écart</th></tr></thead>
          <tbody>{cmp.salaries.map((s, i) => {
            const ecart = s.verse - (s.declare ?? 0);
            return (
              <tr key={i} className="border-t border-border">
                <td className="py-1.5">{s.nom}{s.declare == null && <> <Badge tone="warning">non déclaré</Badge></>}</td>
                <td className="tabular text-right">{s.declare == null ? '—' : formatEuro(s.declare)}</td>
                <td className="tabular text-right">{formatEuro(s.verse)}{s.lignes > 1 && <span className="text-xs text-muted"> ({s.lignes} paies)</span>}</td>
                <td className={`tabular text-right ${Math.abs(ecart) >= 1 ? 'font-semibold text-warning' : 'text-muted'}`}>{Math.abs(ecart) < 1 ? '—' : `${ecart > 0 ? '+' : ''}${formatEuro(ecart)}`}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
    </section>
  );
}

function summaryText(d: Declaration, cmp: Comparaison, week: { debut: string; fin: string }): string {
  const e = (n: number) => formatEuro(n).replace(/\u202f|\u00a0/g, ' ');
  const line = (kind: 'ca' | 'charges' | 'salaires', label: string, dec: number, rel: number) =>
    `- ${label} : déclaré ${e(dec)}, relevé ${e(rel)}, écart ${rel - dec > 0 ? '+' : ''}${e(rel - dec)} (${verdict(kind, dec, rel).text})`;
  const sal = cmp.salaries.filter((s) => Math.abs(s.verse - (s.declare ?? 0)) >= 1)
    .map((s) => `  · ${s.nom} : déclaré ${s.declare == null ? 'non déclaré' : e(s.declare)}, versé ${e(s.verse)}`);
  return [
    `Contrôle de la déclaration ${d.ref}, semaine du ${frDay(week.debut)} au ${frDay(week.fin)}, d’après le relevé bancaire :`,
    line('ca', 'Chiffre d’affaires', d.ca, cmp.totaux.ca),
    line('charges', 'Charges', d.charges, cmp.totaux.charges),
    line('salaires', 'Salaires', d.masse, cmp.totaux.salaires),
    ...(sal.length ? ['- Écarts par salarié :', ...sal] : []),
    `- Hors comparaison : retraits ${e(cmp.totaux.retrait)}, impôts payés ${e(cmp.totaux.impots)}.`,
  ].join('\n');
}

/** Déclaration remplie à partir du relevé bancaire collé (calcul local, rien n'est envoyé) :
 *  opérations de la semaine déclarée classées en chiffre d'affaires, charges et salaires. */
export function ReleveFillModal({ companyId, week, onClose, onApply }: {
  companyId: string; week: { debut: string; fin: string }; onClose: () => void; onApply: (v: ReleveApply) => void;
}) {
  const [text, setText] = useState('');
  const [classes, setClasses] = useState<Record<string, Classe>>(() => loadClasses(companyId));
  const [paieLe, setPaieLe] = useState('');
  const parsed = useMemo(() => parseReleve(text), [text]);
  const jours = useMemo(() => joursDePaie(parsed.lignes, week, classes), [parsed, week, classes]);
  const cmp = useMemo(() => compare(parsed.lignes, week, classes, [], paieLe || null), [parsed, week, classes, paieLe]);
  const setClasse = (g: string, c: Classe) => setClasses((cur) => { const next = { ...cur, [g]: c }; saveClasses(companyId, next); return next; });
  const has = parsed.lignes.length > 0;
  const t = cmp.totaux;
  return (
    <Modal open size="lg" title="Remplir avec le relevé bancaire" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!has || cmp.dansPeriode.length === 0} onClick={() => onApply(applyValues(cmp, week.debut, week.fin, 'declaration', paieLe || null))}><FilePenLine /> Remplir la déclaration</Button>
    </>}>
      <div className="space-y-4">
        <Alert tone="info">Collez votre relevé : seules les opérations du {frDay(week.debut)} au {frDay(week.fin)} (semaine déclarée) sont retenues.
          Salaires versés la semaine d’après : indiquez la date du versement.
          Vérifiez le classement puis « Remplir la déclaration » ; vous pourrez encore tout corriger avant le dépôt.</Alert>
        <TextArea label="Relevé bancaire" rows={has ? 4 : 9} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoFocus
          placeholder={'Collez ici les lignes du relevé, copiées depuis Excel, Google Sheets ou le tableau de la banque.\nColonnes reconnues : Date, Sens, Catégorie, Libellé, Contrepartie, Montant (ou Débit / Crédit), Pris en compte.'}
          hint="Le calcul se fait sur votre appareil : le relevé n’est ni envoyé ni enregistré." />
        {text.trim() && !has && <Alert tone="warning">Aucune ligne lisible : il faut au moins une colonne de date et une colonne de montant.</Alert>}
        {has && <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>{parsed.lignes.length} ligne{parsed.lignes.length > 1 ? 's' : ''} lue{parsed.lignes.length > 1 ? 's' : ''}</span>
            <span className="font-medium text-ink">{cmp.dansPeriode.length} dans la semaine</span>
            {cmp.salairesHorsSemaine.length > 0 && <span>{cmp.salairesHorsSemaine.length} salaire{cmp.salairesHorsSemaine.length > 1 ? 's' : ''} versé{cmp.salairesHorsSemaine.length > 1 ? 's' : ''} le {frDay(cmp.salairesHorsSemaine[0]!.date!)} (compté{cmp.salairesHorsSemaine.length > 1 ? 's' : ''})</span>}
            {cmp.horsPeriode.length > 0 && <span>{cmp.horsPeriode.length} hors semaine (ignorée{cmp.horsPeriode.length > 1 ? 's' : ''})</span>}
            {cmp.nonPrises.length > 0 && <span>{cmp.nonPrises.length} non prise{cmp.nonPrises.length > 1 ? 's' : ''} en compte</span>}
          </div>
          <PaieDate week={week} value={paieLe} onChange={setPaieLe} jours={jours} />
          {cmp.dansPeriode.length === 0 && <Alert tone="warning">Aucune opération du relevé ne tombe dans la semaine déclarée. Vérifiez la semaine choisie dans le formulaire.</Alert>}
          {cmp.dansPeriode.length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              {([['Chiffre d’affaires', t.ca], ['Charges', Math.max(0, t.charges)], ['Salaires', t.salaires]] as const).map(([l, v]) => (
                <div key={l} className="rounded-lg border border-border p-2"><div className="text-xs text-muted">{l}</div><div className="tabular font-semibold">{formatEuro(Math.round(v))}</div></div>))}
            </div>)}
          <section>
            <h3 className="mb-1 text-sm font-semibold">Classement des opérations</h3>
            <p className="mb-2 text-xs text-muted">Classement automatique ; corrigez si besoin (le choix est retenu pour votre entreprise).</p>
            <div className="space-y-2">{cmp.groupes.map((g) => (
              <div key={g.groupe} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="w-full min-w-0 break-words sm:w-auto sm:flex-1">{g.groupe} <span className="text-muted">({g.nombre})</span></span>
                <span className="tabular flex-1 font-medium sm:flex-none">{formatEuro(g.total)}</span>
                <select aria-label={`Classement : ${g.groupe}`} className="field-input w-auto py-1 text-sm" value={classes[g.groupe] ?? g.classe}
                  onChange={(e) => setClasse(g.groupe, e.target.value as Classe)}>
                  {CLASSES.map((c) => <option key={c.value} value={c.value} title={c.help}>{c.label}</option>)}
                </select>
              </div>))}</div>
          </section>
          {cmp.salaries.length > 0 && (
            <section>
              <h3 className="mb-1 text-sm font-semibold">Salariés payés dans la semaine</h3>
              <ul className="divide-y divide-border text-sm">{cmp.salaries.filter((s) => s.verse > 0).map((s) => (
                <li key={s.nom} className="flex justify-between py-1"><span>{s.nom}</span><span className="tabular">{formatEuro(Math.round(s.verse))}</span></li>))}</ul>
            </section>)}
          <p className="text-xs text-muted">Hors déclaration : retraits {formatEuro(t.retrait)} · impôts payés {formatEuro(t.impots)}. Classez les retraits en « Charges » s’ils correspondent à des achats.</p>
        </>}
      </div>
    </Modal>
  );
}
