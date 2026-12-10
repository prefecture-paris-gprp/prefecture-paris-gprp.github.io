import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDate, formatDateTime, formatPeriod } from '@/lib/format';

export type Etape = 'delai_depasse' | 'mise_en_demeure' | 'relance' | 'retard' | 'fermee' | 'regularisee' | 'dispensee' | 'desactivee';
export interface RecoveryRow {
  id: string; code: string; nom: string; dirigeant: string | null; active: boolean; semaine: string; dateLimite: string;
  retardLe: string | null; relanceLe: string | null; miseEnDemeureLe: string | null; regularisationAvant: string | null;
  declaration: { ref: string; deposeeLe: string; statut: string } | null; dispensee: boolean;
  fermeture: { id: string; ref: string; statut: string; decideeLe: string } | null; etape: Etape;
}
interface Recovery { now: string; delaiMiseEnDemeureJours: number; depuis: string; canClose: boolean; rows: RecoveryRow[] }

export const ETAPE: Record<Etape, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  delai_depasse: { label: 'Délai de mise en demeure dépassé', tone: 'danger' }, mise_en_demeure: { label: 'Mise en demeure', tone: 'danger' },
  relance: { label: 'Relancée', tone: 'warning' }, retard: { label: 'Avis de retard', tone: 'warning' },
  fermee: { label: 'Fermeture administrative', tone: 'neutral' }, regularisee: { label: 'Régularisée', tone: 'success' },
  dispensee: { label: 'Dispensée', tone: 'info' }, desactivee: { label: 'Entreprise désactivée', tone: 'neutral' },
};
const EN_COURS: Etape[] = ['delai_depasse', 'mise_en_demeure', 'relance', 'retard'];
const FILTRES = [
  { v: 'en_cours', label: 'En cours' }, { v: 'delai_depasse', label: 'Délai dépassé' }, { v: 'mise_en_demeure', label: 'Mises en demeure' },
  { v: 'relance', label: 'Relancées' }, { v: 'retard', label: 'Avis de retard' }, { v: 'clos', label: 'Régularisées / closes' }, { v: 'tout', label: 'Tout' },
] as const;
type Filtre = typeof FILTRES[number]['v'];

/** « il y a 2 j 5 h » / « dans 3 h » */
export function since(iso: string, now = Date.now()): string {
  const ms = now - new Date(iso).getTime();
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86_400_000), h = Math.floor((abs % 86_400_000) / 3_600_000), m = Math.floor((abs % 3_600_000) / 60_000);
  const txt = d > 0 ? `${d} j${h ? ` ${h} h` : ''}` : h > 0 ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
  return ms >= 0 ? `il y a ${txt}` : `dans ${txt}`;
}

/** Finances publiques : avancement des relances et mises en demeure par entreprise et par semaine. */
export function RecoveryTrackingPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [filtre, setFiltre] = useState<Filtre>('en_cours');
  const [closing, setClosing] = useState<RecoveryRow | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('recovery_tracking')) as Recovery, []);
  const canClose = can({ any: ['companies.sanctions'] });
  return (
    <>
      <PageHeader eyebrow="Finances publiques" title="Relances et mises en demeure"
        subtitle="Où en est chaque entreprise en défaut de déclaration : avis de retard, relance, mise en demeure, délai de régularisation, fermeture." />
      <AsyncView state={q}>{(t) => {
        const now = new Date(t.now).getTime();
        const n = (e: Etape) => t.rows.filter((r) => r.etape === e).length;
        const rows = t.rows.filter((r) => filtre === 'tout' ? true : filtre === 'en_cours' ? EN_COURS.includes(r.etape)
          : filtre === 'clos' ? !EN_COURS.includes(r.etape) : r.etape === filtre);
        return (
          <div className="space-y-4">
            <Alert tone="info">Après la mise en demeure, l’entreprise a <strong>{t.delaiMiseEnDemeureJours} jours</strong> pour régulariser (règles fiscales). Semaines suivies depuis la {formatPeriod(t.depuis).toLowerCase()}.</Alert>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['delai_depasse', 'mise_en_demeure', 'relance', 'retard'] as const).map((e) => (
                <button key={e} onClick={() => setFiltre(filtre === e ? 'en_cours' : e)}
                  className={`rounded-xl border bg-surface p-3 text-left ${filtre === e ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
                  <p className="text-xs text-muted">{ETAPE[e].label}</p><p className={`text-2xl font-bold ${e === 'delai_depasse' && n(e) ? 'text-red-700' : ''}`}>{n(e)}</p>
                </button>))}
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtre">
              {FILTRES.map((f) => (
                <button key={f.v} role="tab" aria-selected={filtre === f.v} onClick={() => setFiltre(f.v)}
                  className={`rounded-full border px-3 py-1 text-sm ${filtre === f.v ? 'border-primary bg-primary text-white' : 'border-border text-muted hover:text-ink'}`}>{f.label}</button>))}
            </div>
            <Card padded={false}>
              {rows.length === 0 ? <p className="p-4 text-sm text-muted">Aucune entreprise.</p> : (
                <ul className="divide-y divide-border">
                  {rows.map((r) => {
                    const overdue = r.etape === 'delai_depasse';
                    return (
                      <li key={`${r.id}-${r.semaine}`} className="space-y-2 p-3 text-sm">
                        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                          <div className="min-w-0 flex-1">
                            <Link to={`/entreprise/${r.id}?onglet=declarations`} className="font-semibold text-primary hover:underline">{r.nom}</Link>
                            <span className="ml-2 whitespace-nowrap font-mono text-xs text-muted">{r.code}</span>
                            <p className="text-xs text-muted">{formatPeriod(r.semaine)}{r.dirigeant && ` · ${r.dirigeant}`}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={ETAPE[r.etape].tone}>{ETAPE[r.etape].label}</Badge>
                            {canClose && t.canClose && !r.fermeture && r.active && (r.etape === 'delai_depasse' || r.etape === 'mise_en_demeure') && (
                              <Button size="sm" variant={overdue ? 'danger' : 'secondary'} onClick={() => setClosing(r)}><Ban /> Fermeture administrative</Button>)}
                          </div>
                        </div>
                        <ol className="grid gap-1 text-xs sm:grid-cols-4">
                          <Step label="Date limite" at={r.dateLimite} now={now} done />
                          <Step label="Avis de retard" at={r.retardLe} now={now} done={!!r.retardLe} />
                          <Step label="Relance" at={r.relanceLe} now={now} done={!!r.relanceLe} />
                          <Step label="Mise en demeure" at={r.miseEnDemeureLe} now={now} done={!!r.miseEnDemeureLe} danger />
                        </ol>
                        {r.miseEnDemeureLe && r.regularisationAvant && !r.declaration && !r.dispensee && (
                          <p className={`text-xs font-medium ${overdue ? 'text-red-700' : 'text-orange-700'}`}>
                            Régularisation avant le {formatDateTime(r.regularisationAvant)} ({since(r.regularisationAvant, now).replace('il y a', 'dépassée depuis')})</p>)}
                        {r.declaration && <p className="text-xs text-green-700">Déclaration {r.declaration.ref} déposée le {formatDateTime(r.declaration.deposeeLe)}</p>}
                        {r.fermeture && <p className="text-xs text-muted">Fermeture {r.fermeture.ref} décidée le {formatDate(r.fermeture.decideeLe)}</p>}
                      </li>);
                  })}
                </ul>)}
            </Card>
            {closing && <ConfirmDialog open tone="danger" reason="required" title={`Fermeture administrative — ${closing.nom}`} confirmLabel="Prononcer la fermeture"
              message={<>La {formatPeriod(closing.semaine).toLowerCase()} n’a pas été déclarée malgré la mise en demeure du {closing.miseEnDemeureLe ? formatDateTime(closing.miseEnDemeureLe) : '—'}.
                L’entreprise est prévenue sur Discord ; plus aucun rappel ne lui est envoyé tant que la fermeture est active. Elle se lève depuis la fiche de l’entreprise.</>}
              onClose={() => setClosing(null)}
              onConfirm={async (reason) => {
                unwrap(await supabase.rpc('sanction_create', { p_company: closing.id, p_kind: 'fermeture', p_reason: reason.trim(), p_decided: null,
                  p_authority: 'Finances publiques', p_amount: null, p_starts: null, p_ends: null }));
                toast('success', 'Fermeture administrative prononcée'); await q.reload();
              }} />}
          </div>
        );
      }}</AsyncView>
    </>
  );
}

function Step({ label, at, now, done, danger }: { label: string; at: string | null; now: number; done: boolean; danger?: boolean }) {
  return (
    <li className={`rounded-lg border px-2 py-1.5 ${done && at ? (danger ? 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40' : 'border-border bg-surface-2') : 'border-dashed border-border text-muted'}`}>
      <span className="block font-medium">{label}</span>
      {at ? <span>{formatDateTime(at)} · {since(at, now)}</span> : <span>—</span>}
    </li>
  );
}
