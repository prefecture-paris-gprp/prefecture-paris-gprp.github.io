import { useEffect, useState } from 'react';
import { CalendarClock, Calculator, Landmark, Layers, Percent, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { Card, StatCard } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { TextField } from '@/components/ui/Field';
import { formatDateTime, formatEuro, formatPeriod } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import type { CompanyEmployee, DeclarationPreview } from '@/types/db';
import { AutresImpotsList, BaremeChart } from '@/features/fiscal/TaxRulesPage';
import { CalculationBreakdown } from '@/features/fiscal/DeclarationDetail';
import { deadlineLabel, type AutreImpot, type Tranche } from '@/features/fiscal/rules';

interface Overview {
  period: string; deadline: string; declared: boolean; waived?: boolean; amountDue: number; activeEmployees: number; weeklyPayroll: number;
  exemption: null | { rang: number; sur: number; exoIS: number; exoCot: number; degressif: boolean; fin: string };
  rules: { version: number; baremeIS: Tranche[]; baremeCot: Tranche[]; baremeCotBase: string; majoration: number; delaiJours: number; delaiPaiementJours: number;
    autresImpots?: AutreImpot[] };
}

/** Ce que l'entreprise doit savoir sur son imposition, calculé par le serveur
 *  avec exactement les règles appliquées au dépôt. */
export function TaxOverview({ companyId, employees, weekStart = 1 }: { companyId: string; employees: CompanyEmployee[]; weekStart?: number }) {
  const q = useQuery(async () => unwrap(await supabase.rpc('company_tax_overview', { p_company: companyId })) as Overview, [companyId]);
  return <AsyncView state={q}>{(o) => {
    if (!o?.rules) return <Alert tone="warning">Situation fiscale indisponible : aucune règle fiscale en vigueur ou migration manquante.</Alert>;
    const autres = o.rules.autresImpots ?? [];
    const f = o.exemption ? (o.exemption.degressif ? (o.exemption.sur - o.exemption.rang + 1) / o.exemption.sur : 1) : 0;
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Période à déclarer" value={<span className="text-xl">{formatPeriod(o.period, weekStart)}</span>} icon={<CalendarClock />}
            hint={o.waived ? 'Semaine dispensée' : o.declared ? 'Déclaration déposée' : `Avant le ${formatDateTime(o.deadline)}`} />
          <StatCard label="Montant restant dû" value={formatEuro(o.amountDue)} icon={<Landmark />} hint="À régler au plus tard le dimanche 23h59 de la semaine d’émission" />
          <StatCard label="Salariés actifs" value={o.activeEmployees} icon={<Users />} />
          <StatCard label="Masse salariale habituelle" value={formatEuro(o.weeklyPayroll)} icon={<Percent />} hint="par semaine" />
        </div>
        {!o.declared && <Alert tone="warning" title="Déclaration à déposer">La déclaration de la {formatPeriod(o.period, weekStart).toLowerCase()} doit être déposée avant
          le {formatDateTime(o.deadline)} ({deadlineLabel(o.rules.delaiJours)}). Après cette échéance, une majoration de {o.rules.majoration} % s’applique automatiquement.</Alert>}
        {o.exemption && <Alert tone="success" title={`Exonération : semaine ${o.exemption.rang} sur ${o.exemption.sur}`}>
          Réduction de {Math.round(o.exemption.exoIS * f * 10) / 10} % sur l’impôt et de {Math.round(o.exemption.exoCot * f * 10) / 10} % sur les cotisations
          cette semaine{o.exemption.degressif ? ' (dégressive)' : ''}, jusqu’à la {formatPeriod(o.exemption.fin).toLowerCase()}.</Alert>}
        <Card tour="how-taxed" title="Comment votre entreprise est imposée" icon={<Calculator />}>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li><strong>Bénéfice net</strong> = chiffre d’affaires − charges − salaires versés. C’est lui qui est imposé, pas le chiffre d’affaires.</li>
            <li><strong>Impôt</strong> : barème progressif ci-dessous appliqué au bénéfice net (chaque taux ne porte que sur la part comprise dans sa tranche).</li>
            <li><strong>Cotisations</strong> : barème appliqué {o.rules.baremeCotBase === 'masse' ? 'à la masse salariale' : 'au salaire de chaque salarié'}.</li>
            {autres.length > 0 && <li><strong>Autres impôts et taxes</strong> : {autres.map((a) => a.nom).join(', ')} (détail ci-dessous).</li>}
            <li>Exonération éventuelle (démarrage ou décision de la Préfecture), puis majoration de {o.rules.majoration} % en cas de dépôt tardif.</li>
          </ol>
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Barème de l’impôt"><BaremeChart rows={o.rules.baremeIS} /></Card>
          <Card title="Barème des cotisations"><BaremeChart rows={o.rules.baremeCot} /></Card>
        </div>
        {autres.length > 0 && <Card tour="other-taxes" title="Autres impôts et taxes" description="Calculés automatiquement à chaque déclaration, en plus de l’impôt et des cotisations." icon={<Layers />}>
          <AutresImpotsList items={autres} /></Card>}
        <Simulator companyId={companyId} period={o.period} employees={employees} />
      </div>
    );
  }}</AsyncView>;
}

function Simulator({ companyId, period, employees }: { companyId: string; period: string; employees: CompanyEmployee[] }) {
  const [ca, setCa] = useState('');
  const [charges, setCharges] = useState('0');
  const [res, setRes] = useState<{ p: DeclarationPreview | null; err: string | null }>({ p: null, err: null });
  const salaries = employees.filter((e) => !e.left_at && e.weekly_salary != null).map((e) => ({ nom: e.full_name, salaire: e.weekly_salary! }));
  useEffect(() => {
    const c = Number(ca), ch = Number(charges);
    if (!Number.isInteger(c) || !Number.isInteger(ch) || ch < 0 || ca === '') { setRes({ p: null, err: null }); return; }
    const t = window.setTimeout(async () => {
      const r = await supabase.rpc('declaration_preview', { p_company: companyId, p_period: period, p_ca: c, p_charges: ch, p_salaries: salaries });
      setRes(r.error ? { p: null, err: errorMessage(r.error) } : { p: r.data as DeclarationPreview, err: null });
    }, 400);
    return () => window.clearTimeout(t);
  }, [ca, charges, companyId, period]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card tour="simulator" title="Simuler mon imposition" description="Avec vos salaires habituels et les règles en vigueur ; rien n’est enregistré." icon={<Calculator />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Chiffre d’affaires de la semaine (€)" inputMode="text" hint="Négatif possible en cas de perte." value={ca} onChange={(e) => setCa(e.target.value)} />
        <TextField label="Charges (€)" inputMode="numeric" value={charges} onChange={(e) => setCharges(e.target.value)} />
      </div>
      <p className="mt-2 text-xs text-muted">{salaries.length} salaire(s) pris en compte (onglet Salariés). </p>
      {res.err && <div className="mt-3"><Alert tone="warning">{res.err}</Alert></div>}
      {res.p && <div className="mt-4 rounded-lg border border-border p-4">
        <p className="mb-3 flex items-center gap-2 text-lg font-semibold">Total estimé : {formatEuro(res.p.total)} {res.p.late && <Badge tone="danger">dépôt tardif</Badge>}</p>
        <CalculationBreakdown c={res.p} /></div>}
    </Card>
  );
}
