import { useMemo, useState } from 'react';
import { ClipboardCopy, FilePenLine, Scale } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/Field';
import { Alert, Badge } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { formatEuro, periodDays } from '@/lib/format';
import type { Declaration } from '@/types/db';
import { applyValues, CLASSES, compare, lineKey, parseReleve, type Classe, type Comparaison, type ReleveApply } from './releve';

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

/** Comparaison d'une déclaration avec le relevé bancaire collé depuis Excel (calcul local, rien n'est envoyé). */
export function ReleveCompareModal({ d, onClose, onApply }: { d: Declaration; onClose: () => void; onApply?: (v: ReleveApply) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [onlyWeek, setOnlyWeek] = useState(true);
  const [classes, setClasses] = useState<Record<string, Classe>>(() => loadClasses(d.company_id));
  const week = useMemo(() => weekOf(d), [d]);
  const parsed = useMemo(() => parseReleve(text), [text]);
  const cmp = useMemo(() => compare(parsed.lignes, onlyWeek ? week : null, classes, d.salaries), [parsed, onlyWeek, week, classes, d.salaries]);
  const setClasse = (g: string, c: Classe | null) => setClasses((cur) => { const next = { ...cur }; if (c) next[g] = c; else delete next[g]; saveClasses(d.company_id, next); return next; });
  const has = parsed.lignes.length > 0;

  const copy = async () => {
    try { await navigator.clipboard.writeText(summaryText(d, cmp, week)); toast('success', 'Résumé copié'); }
    catch { toast('danger', 'Copie impossible : sélectionnez le texte à la main'); }
  };

  return (
    <Modal open size="lg" title={`Relevé bancaire / déclaration ${d.ref}`} onClose={onClose} footer={<>
      {has && <Button variant="secondary" onClick={() => void copy()}><ClipboardCopy /> Copier le résumé</Button>}
      {has && onApply && <Button onClick={() => onApply(applyValues(cmp, onlyWeek ? week.debut : null, onlyWeek ? week.fin : null))}><FilePenLine /> Appliquer (rectificative)</Button>}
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
            {cmp.horsPeriode.length > 0 && <span>{cmp.horsPeriode.length} hors semaine</span>}
            {cmp.nonPrises.length > 0 && <span>{cmp.nonPrises.length} non prise{cmp.nonPrises.length > 1 ? 's' : ''} en compte</span>}
            {parsed.ignorees > 0 && <span>{parsed.ignorees} illisible{parsed.ignorees > 1 ? 's' : ''}</span>}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyWeek} onChange={(e) => setOnlyWeek(e.target.checked)} />
            Seulement la semaine déclarée (du {frDay(week.debut)} au {frDay(week.fin)})</label>
          <Ecarts d={d} cmp={cmp} />
          <section>
            <h3 className="mb-1 text-sm font-semibold">Classement des opérations</h3>
            <p className="mb-2 text-xs text-muted">Chaque type d’opération est classé automatiquement ; corrigez si besoin (le choix est retenu pour cette entreprise).</p>
            <div className="space-y-2"><Groupes cmp={cmp} classes={classes} setClasse={setClasse} />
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

/** Types d'opérations et leur classement ; chaque ligne peut aussi être classée à part (ex. un don). */
function Groupes({ cmp, classes, setClasse }: { cmp: Comparaison; classes: Record<string, Classe>; setClasse: (k: string, c: Classe | null) => void }) {
  return <>{cmp.groupes.map((g) => {
    const gc = classes[g.groupe] ?? g.classe;
    const apart = g.lignes.filter((l) => classes[lineKey(l)]).length;
    return (
      <div key={g.groupe} className="rounded-lg border border-border px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-full min-w-0 break-words sm:w-auto sm:flex-1">{g.groupe} <span className="text-muted">({g.nombre})</span></span>
          <span className="tabular flex-1 font-medium sm:flex-none">{formatEuro(g.total)}</span>
          <select aria-label={`Classement : ${g.groupe}`} className="field-input w-auto py-1 text-sm" value={gc} onChange={(e) => setClasse(g.groupe, e.target.value as Classe)}>
            {CLASSES.map((c) => <option key={c.value} value={c.value} title={c.help}>{c.label}</option>)}
          </select>
        </div>
        <details className="mt-1" open={apart > 0}>
          <summary className="cursor-pointer text-xs text-muted">Classer une ligne à part{apart ? ` (${apart} classée${apart > 1 ? 's' : ''} à part)` : ''}</summary>
          <ul className="mt-1 space-y-1">{g.lignes.map((l) => {
            const k = lineKey(l);
            return (
              <li key={l.n} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex-1">{frDay(l.date!)} {l.heure}{l.contrepartie && ` · ${l.contrepartie}`}</span>
                <span className="tabular font-medium">{formatEuro(l.montant)}</span>
                <select aria-label={`Classement de la ligne du ${frDay(l.date!)} ${l.heure}`} className="field-input w-auto py-0.5 text-xs" value={classes[k] ?? ''}
                  onChange={(e) => setClasse(k, (e.target.value || null) as Classe | null)}>
                  <option value="">Comme le groupe</option>
                  {CLASSES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </li>);
          })}</ul>
        </details>
      </div>);
  })}</>;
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
        Hors comparaison : retraits {formatEuro(cmp.totaux.retrait)} · impôts payés {formatEuro(cmp.totaux.impots)}{cmp.totaux.don ? ` · dons ${formatEuro(cmp.totaux.don)}` : ''}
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
    `- Hors comparaison : retraits ${e(cmp.totaux.retrait)}, impôts payés ${e(cmp.totaux.impots)}${cmp.totaux.don ? `, dons ${e(cmp.totaux.don)}` : ''}.`,
  ].join('\n');
}

/** Déclaration remplie à partir du relevé bancaire collé (calcul local, rien n'est envoyé) :
 *  opérations de la semaine déclarée classées en chiffre d'affaires, charges et salaires. */
export function ReleveFillModal({ companyId, week, onClose, onApply }: {
  companyId: string; week: { debut: string; fin: string }; onClose: () => void; onApply: (v: ReleveApply) => void;
}) {
  const [text, setText] = useState('');
  const [classes, setClasses] = useState<Record<string, Classe>>(() => loadClasses(companyId));
  const parsed = useMemo(() => parseReleve(text), [text]);
  const cmp = useMemo(() => compare(parsed.lignes, week, classes, []), [parsed, week, classes]);
  const setClasse = (g: string, c: Classe | null) => setClasses((cur) => { const next = { ...cur }; if (c) next[g] = c; else delete next[g]; saveClasses(companyId, next); return next; });
  const has = parsed.lignes.length > 0;
  const t = cmp.totaux;
  return (
    <Modal open size="lg" title="Remplir avec le relevé bancaire" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!has || cmp.dansPeriode.length === 0} onClick={() => onApply(applyValues(cmp, week.debut, week.fin, 'declaration'))}><FilePenLine /> Remplir la déclaration</Button>
    </>}>
      <div className="space-y-4">
        <Alert tone="info">Collez votre relevé : seules les opérations du {frDay(week.debut)} au {frDay(week.fin)} (semaine déclarée) sont retenues.
          Vérifiez le classement puis « Remplir la déclaration » ; vous pourrez encore tout corriger avant le dépôt.</Alert>
        <TextArea label="Relevé bancaire" rows={has ? 4 : 9} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoFocus
          placeholder={'Collez ici les lignes du relevé, copiées depuis Excel, Google Sheets ou le tableau de la banque.\nColonnes reconnues : Date, Sens, Catégorie, Libellé, Contrepartie, Montant (ou Débit / Crédit), Pris en compte.'}
          hint="Le calcul se fait sur votre appareil : le relevé n’est ni envoyé ni enregistré." />
        {text.trim() && !has && <Alert tone="warning">Aucune ligne lisible : il faut au moins une colonne de date et une colonne de montant.</Alert>}
        {has && <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>{parsed.lignes.length} ligne{parsed.lignes.length > 1 ? 's' : ''} lue{parsed.lignes.length > 1 ? 's' : ''}</span>
            <span className="font-medium text-ink">{cmp.dansPeriode.length} dans la semaine</span>
            {cmp.horsPeriode.length > 0 && <span>{cmp.horsPeriode.length} hors semaine (ignorée{cmp.horsPeriode.length > 1 ? 's' : ''})</span>}
            {cmp.nonPrises.length > 0 && <span>{cmp.nonPrises.length} non prise{cmp.nonPrises.length > 1 ? 's' : ''} en compte</span>}
          </div>
          {cmp.dansPeriode.length === 0 && <Alert tone="warning">Aucune opération du relevé ne tombe dans la semaine déclarée. Vérifiez la semaine choisie dans le formulaire.</Alert>}
          {cmp.dansPeriode.length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              {([['Chiffre d’affaires', t.ca], ['Charges', Math.max(0, t.charges)], ['Salaires', t.salaires]] as const).map(([l, v]) => (
                <div key={l} className="rounded-lg border border-border p-2"><div className="text-xs text-muted">{l}</div><div className="tabular font-semibold">{formatEuro(Math.round(v))}</div></div>))}
            </div>)}
          <section>
            <h3 className="mb-1 text-sm font-semibold">Classement des opérations</h3>
            <p className="mb-2 text-xs text-muted">Classement automatique ; corrigez si besoin (le choix est retenu pour votre entreprise).</p>
            <div className="space-y-2"><Groupes cmp={cmp} classes={classes} setClasse={setClasse} /></div>
          </section>
          {cmp.salaries.length > 0 && (
            <section>
              <h3 className="mb-1 text-sm font-semibold">Salariés payés dans la semaine</h3>
              <ul className="divide-y divide-border text-sm">{cmp.salaries.filter((s) => s.verse > 0).map((s) => (
                <li key={s.nom} className="flex justify-between py-1"><span>{s.nom}</span><span className="tabular">{formatEuro(Math.round(s.verse))}</span></li>))}</ul>
            </section>)}
          <p className="text-xs text-muted">Hors déclaration : retraits {formatEuro(t.retrait)} · impôts payés {formatEuro(t.impots)}{t.don ? ` · dons ${formatEuro(t.don)}` : ''}. Classez les retraits en « Charges » s’ils correspondent à des achats.</p>
        </>}
      </div>
    </Modal>
  );
}
