import { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap, useQuery } from '@/lib/useQuery';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { addWeeks } from '@/lib/period';
import { Alert } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatDeclPeriod, formatPeriod, periodDays } from '@/lib/format';
import { ReleveFillModal } from './ReleveCompare';
import type { CompanyEmployee, Declaration, DeclarationPreview } from '@/types/db';
import { CalculationBreakdown } from './DeclarationDetail';
import { nameKey, type ReleveApply } from './releve';

interface Line { nom: string; salaire: string; employee_id?: string }
const JUSTIF_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const JUSTIF_MAX = 10 * 1024 * 1024;
const extOf = (f: File) => ({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[f.type] ?? 'pdf';
const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/[\s\u202f]/g, '')));

/** Formulaire de déclaration hebdomadaire. Le calcul affiché provient du
 *  serveur (declaration_preview) — exactement la fonction utilisée au dépôt. */
export function DeclarationForm({ companyId, weekStart = 1, employees, rectifies, initial, declarantDefault, declaredPeriods = [], waivedPeriods = [], onClose, onDone }: {
  companyId: string; weekStart?: number; employees: CompanyEmployee[]; rectifies?: Declaration; initial?: ReleveApply; declarantDefault: string; declaredPeriods?: string[]; waivedPeriods?: string[];
  onClose: () => void; onDone: () => Promise<void>;
}) {
  const toast = useToast();
  const info = useQuery(async () => unwrap(await supabase.rpc('declaration_period_info')) as { period: string; deadline: string; open: boolean; firstPeriod: string }, []);
  const [period, setPeriod] = useState(rectifies?.period ?? '');
  const [ca, setCa] = useState(initial ? String(initial.ca) : rectifies ? String(rectifies.ca) : '');
  const [charges, setCharges] = useState(initial ? String(initial.charges) : rectifies ? String(rectifies.charges) : '');
  const [chargesTouched, setChargesTouched] = useState(!!rectifies);
  const [chargesFromBooks, setChargesFromBooks] = useState<number | null>(null);
  const [balance, setBalance] = useState(rectifies?.account_balance != null ? String(rectifies.account_balance) : '');
  const [noActivity, setNoActivity] = useState(false);
  const [declarant, setDeclarant] = useState(declarantDefault);
  const [note, setNote] = useState(initial?.note ?? '');
  const [lines, setLines] = useState<Line[]>(() => initial ? initial.salaries.map((s) => ({ nom: s.nom, salaire: String(s.salaire) })) : rectifies
    ? rectifies.salaries.map((s) => ({ nom: s.nom, salaire: String(s.salaire) }))
    : employees.filter((e) => !e.left_at).map((e) => ({ nom: e.full_name, salaire: e.weekly_salary == null ? '' : String(e.weekly_salary), employee_id: e.id })));
  const [preview, setPreview] = useState<DeclarationPreview | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [releve, setReleve] = useState(false);
  const week = useMemo(() => {
    if (rectifies?.period_start && rectifies.period_end) return { debut: rectifies.period_start, fin: rectifies.period_end };
    const w = periodDays(period, weekStart);
    return w ? { debut: w.start, fin: w.end } : null;
  }, [rectifies, period, weekStart]);
  const [files, setFiles] = useState<File[]>([]);
  const justified = files.length > 0;

  // Semaines proposées : la semaine qui vient de se terminer (lundi → dimanche)
  // et les semaines précédentes non déclarées ; la semaine en cours est affichée
  // mais ne peut être déclarée qu'à partir du lundi suivant.
  const choices = useMemo(() => {
    if (!info.data) return [] as { p: string; disabled: boolean; note: string }[];
    const open = info.data.period;
    const out: { p: string; disabled: boolean; note: string }[] = [{ p: addWeeks(open, 1), disabled: true, note: 'semaine en cours : déclarable à partir de lundi' }];
    for (let i = 0; i < 8; i++) {
      const p = addWeeks(open, -i);
      if (info.data.firstPeriod && p < info.data.firstPeriod) break;
      const done = declaredPeriods.includes(p);
      const waived = waivedPeriods.includes(p);
      out.push({ p, disabled: done || waived, note: done ? 'déjà déclarée' : waived ? 'dispensée' : i === 0 ? (info.data.open ? 'à déclarer' : 'en retard') : 'en retard' });
    }
    return out;
  }, [info.data, declaredPeriods, waivedPeriods]);
  useEffect(() => {
    if (period || rectifies || !info.data) return;
    setPeriod(choices.find((c) => !c.disabled)?.p ?? info.data.period);
  }, [info.data, period, rectifies, choices]);
  // Charges saisies dans « Charges et compte » pour la semaine : pré-remplissage.
  useEffect(() => {
    if (!/^\d{4}-S\d{2}$/.test(period)) return;
    let off = false;
    supabase.rpc('company_charges_total', { p_company: companyId, p_period: period }).then(({ data }) => {
      if (off) return;
      const total = Number(data ?? 0);
      setChargesFromBooks(total);
      if (!chargesTouched) setCharges(String(total));
    });
    return () => { off = true; };
  }, [companyId, period, chargesTouched]);

  const payload = useMemo(() => {
    const salaries = noActivity ? [] : lines.filter((l) => l.nom.trim() || l.salaire.trim()).map((l) => ({ nom: l.nom.trim(), salaire: toInt(l.salaire), employee_id: l.employee_id ?? null }));
    return { ca: noActivity ? 0 : toInt(ca), charges: noActivity ? 0 : toInt(charges), salaries };
  }, [ca, charges, lines, noActivity]);

  const errors = useMemo(() => {
    const e: string[] = [];
    if (!/^\d{4}-S\d{2}$/.test(period)) e.push('Période invalide (AAAA-Snn).');
    if (!Number.isInteger(payload.ca)) e.push('Chiffre d’affaires : nombre entier requis (négatif possible en cas de perte).');
    if (!Number.isInteger(payload.charges) || payload.charges < 0) e.push('Charges : entier positif requis.');
    payload.salaries.forEach((s, i) => {
      if (!s.nom) e.push(`Salarié ${i + 1} : nom requis.`);
      if (!Number.isInteger(s.salaire) || s.salaire < 0) e.push(`Salarié ${i + 1} : salaire entier positif requis.`);
    });
    if (!declarant.trim()) e.push('Nom du déclarant requis.');
    if (balance.trim() && !Number.isInteger(toInt(balance))) e.push('Solde du compte : nombre entier attendu.');
    return e;
  }, [payload, period, declarant, balance]);

  // Aperçu serveur (anti-rebond 400 ms)
  useEffect(() => {
    setPreview(null);
    if (errors.length > 0) return;
    const t = window.setTimeout(async () => {
      const r = await supabase.rpc('declaration_preview', { p_company: companyId, p_period: period, p_ca: payload.ca, p_charges: payload.charges, p_salaries: payload.salaries, p_justified: justified });
      if (r.error) { setPreviewErr(errorMessage(r.error)); setPreview(null); } else { setPreviewErr(null); setPreview(r.data as DeclarationPreview); }
    }, 400);
    return () => window.clearTimeout(t);
  }, [companyId, period, payload, errors.length, justified]);

  return (
    <Modal open title={rectifies ? `Déclaration rectificative — ${formatDeclPeriod(rectifies)}` : 'Déclaration hebdomadaire'} onClose={() => !busy && onClose()}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
        <Button loading={busy} disabled={errors.length > 0 || !preview} onClick={async () => {
          setBusy(true);
          try {
            const uploaded: { path: string; name: string }[] = [];
            for (const f of noActivity ? [] : files) {
              const path = `${companyId}/${crypto.randomUUID()}.${extOf(f)}`;
              const up = await supabase.storage.from('justificatifs').upload(path, f, { contentType: f.type });
              if (up.error) throw new Error(`Envoi de « ${f.name} » impossible : ${up.error.message}`);
              uploaded.push({ path, name: f.name });
            }
            unwrap(await supabase.rpc('declaration_submit', { p_company: companyId, p_period: period, p_ca: payload.ca, p_charges: payload.charges,
              p_salaries: payload.salaries, p_declarant: declarant.trim(), p_note: note.trim() || null, p_no_activity: noActivity,
              p_rectifies: rectifies?.id ?? null, p_balance: balance.trim() ? toInt(balance) : null,
              ...(uploaded.length > 0 ? { p_justificatifs: uploaded } : {}) }));
            toast('success', 'Déclaration déposée'); await onDone(); onClose();
          } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
        }}>Déposer la déclaration</Button>
      </>}>
      {info.data && !rectifies && (
        <Alert tone={info.data.open ? 'info' : 'warning'}>
          Période ouverte : <strong>{formatPeriod(info.data.period, weekStart)}</strong>, à déposer avant le {formatDateTime(info.data.deadline)} (heure de Paris).
          {' '}Après l’échéance, la majoration de retard configurée s’applique automatiquement.
        </Alert>)}
      {rectifies ? <TextField label="Semaine" value={rectifies ? formatDeclPeriod(rectifies) : formatPeriod(period, weekStart)} disabled /> : (
        <SelectField label="Semaine déclarée" required value={period} onChange={(e) => setPeriod(e.target.value)}
          hint="Une semaine va du lundi au dimanche ; elle se déclare à partir du lundi suivant.">
          {choices.map((c) => <option key={c.p} value={c.p} disabled={c.disabled}>{formatPeriod(c.p, weekStart)} — {c.note}</option>)}
        </SelectField>)}
      {week && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary-soft/40 p-3 text-sm">
        <span className="flex-1">Gagnez du temps : collez votre relevé bancaire, le chiffre d’affaires, les charges et les salaires de la semaine sont remplis automatiquement.</span>
        <Button size="sm" variant="secondary" onClick={() => setReleve(true)}><ClipboardPaste /> Remplir avec le relevé</Button>
      </div>}
      {releve && week && <ReleveFillModal companyId={companyId} week={week} onClose={() => setReleve(false)} onApply={(v) => {
        setNoActivity(false); setCa(String(v.ca)); setCharges(String(v.charges)); setChargesTouched(true);
        setLines(v.salaries.map((s) => ({ nom: s.nom, salaire: String(s.salaire), employee_id: employees.find((e) => nameKey(e.full_name) === nameKey(s.nom))?.id })));
        setNote((n) => (n.trim() ? n : v.note)); setReleve(false);
        toast('success', 'Déclaration remplie d’après le relevé : vérifiez avant de déposer');
      }} />}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={noActivity} onChange={(e) => setNoActivity(e.target.checked)} /> Aucune activité sur la période</label>
      {!noActivity && (<>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Chiffre d’affaires (€)" required inputMode="text" value={ca} onChange={(e) => setCa(e.target.value)} hint="Négatif possible en cas de perte (ex. -15000)." />
          <TextField label="Charges (€)" required inputMode="numeric" value={charges} onChange={(e) => { setCharges(e.target.value); setChargesTouched(true); }}
            hint={chargesFromBooks != null ? <>Charges enregistrées pour cette semaine : {chargesFromBooks.toLocaleString('fr-FR')} €
              {chargesTouched && String(chargesFromBooks) !== charges && <> — <button type="button" className="underline" onClick={() => { setCharges(String(chargesFromBooks)); setChargesTouched(false); }}>reprendre ce total</button></>}</> : undefined} />
        </div>
        <p className="text-xs text-muted">Bénéfice net imposé = chiffre d’affaires − charges − salaires (le chiffre d’affaires seul n’est pas imposé).</p>
        <div>
          <label className="field-label" htmlFor="justifs">Justificatifs de charges (factures, reçus)</label>
          <input id="justifs" type="file" multiple accept=".pdf,image/jpeg,image/png,image/webp" className="block w-full text-sm"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = '';
              const bad = picked.find((f) => !JUSTIF_TYPES.includes(f.type) || f.size > JUSTIF_MAX);
              if (bad) { toast('danger', `« ${bad.name} » : PDF ou image de 10 Mo maximum.`); return; }
              setFiles((cur) => [...cur, ...picked].slice(0, 10));
            }} />
          {files.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-sm">{files.map((f, i) => (
              <li key={i} className="flex items-center gap-2"><span className="truncate">📎 {f.name}</span>
                <button type="button" className="text-xs text-muted underline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>retirer</button></li>))}
            </ul>)}
          <p className="mt-1 text-xs text-muted">PDF ou image, 10 Mo maximum, 10 fichiers. Consultables uniquement par votre entreprise et les Finances publiques.</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="field-label">Salariés et rémunérations de la semaine</legend>
          {lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              <input aria-label={`Nom du salarié ${i + 1}`} className="field-input" placeholder="Nom" value={l.nom} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, nom: e.target.value } : x)))} />
              <input aria-label={`Salaire du salarié ${i + 1}`} className="field-input w-36" inputMode="numeric" placeholder="Salaire" value={l.salaire} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, salaire: e.target.value } : x)))} />
              <Button variant="ghost" size="sm" aria-label="Retirer" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Button>
            </div>))}
          <Button variant="secondary" size="sm" onClick={() => setLines([...lines, { nom: '', salaire: '' }])}>Ajouter un salarié</Button>
        </fieldset>
      </>)}
      <TextField label="Solde du compte de l’entreprise (€, facultatif)" inputMode="numeric" value={balance} onChange={(e) => setBalance(e.target.value)}
        hint="Informatif : n’entre pas dans le calcul de l’impôt." error={balance.trim() && !Number.isInteger(toInt(balance)) ? 'Nombre entier attendu (négatif si découvert)' : null} />
      <TextField label="Nom du déclarant" required value={declarant} onChange={(e) => setDeclarant(e.target.value)} />
      <TextArea label="Note / justificatifs" value={note} onChange={(e) => setNote(e.target.value)} />
      {errors.length > 0 && <Alert tone="warning"><ul className="list-disc pl-4">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
      {previewErr && <Alert tone="danger">{previewErr}</Alert>}
      {preview && !noActivity && (preview.detail.chargesNonDeductibles ?? 0) > 0 && (
        <Alert tone="warning">{(preview.detail.chargesNonDeductibles ?? 0).toLocaleString('fr-FR')} € de charges dépassent le plafond de {preview.detail.plafondPct} % du chiffre d’affaires
          et ne sont pas déduites. Joignez des justificatifs pour les déduire en totalité.</Alert>)}
      {preview && !noActivity && !justified && preview.justifSeuil != null && payload.charges > 0 && payload.charges >= preview.justifSeuil && (
        <Alert tone="info">Charges de {preview.justifSeuil.toLocaleString('fr-FR')} € ou plus : un justificatif est attendu. Sans justificatif, la déclaration sera signalée aux Finances publiques.</Alert>)}
      {preview && (
        <div className="rounded-md border border-border p-3">
          <p className="mb-2 text-sm font-semibold">Détail du calcul (barème v{preview.ruleVersion}){preview.late && <span className="text-danger"> — dépôt tardif</span>}</p>
          <CalculationBreakdown c={preview} />
        </div>)}
    </Modal>
  );
}
