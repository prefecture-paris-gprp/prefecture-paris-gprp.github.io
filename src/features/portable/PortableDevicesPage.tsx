import { useEffect, useState } from 'react';
import { KeyRound, Smartphone, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Card, PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/errors';

interface Device { id: string; user_id: string; user_name: string | null; label: string; created_at: string; last_seen_at: string; revoked_at: string | null }

export const PORTABLE_URL = `${window.location.origin}/portable/`;

/** Administration : appareils portables de tous les comptes. */
export function PortableDevicesPage() {
  return (
    <>
      <PageHeader eyebrow="Administration" title="Appareils portables"
        subtitle="Appareils connectés à la version portable (téléphone en jeu). Chaque agent génère son code depuis Mon espace." />
      <PortableCards admin />
    </>
  );
}

/** Version portable : code de connexion à usage unique et appareils connectés (Mon espace). */
export function PortableCards({ admin = false }: { admin?: boolean }) {
  const { can } = useAuth();
  const toast = useToast();
  const canUse = can({ any: ['portable.access'] }) && !admin;
  const isAdmin = admin && can({ any: ['admin.users'] });
  const [all, setAll] = useState(admin);
  const [code, setCode] = useState<{ code: string; expires_at: string; max_uses: number } | null>(null);
  const [multi, setMulti] = useState(false);
  const [uses, setUses] = useState(3);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [revoke, setRevoke] = useState<Device | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_devices_list', { p_all: all })) as Device[], [all]);

  useEffect(() => { if (!code) return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [code]);
  const left = code ? Math.max(0, Math.round((new Date(code.expires_at).getTime() - now) / 1000)) : 0;

  const generate = async () => {
    setBusy(true);
    try { setCode(unwrap(await supabase.rpc('portable_code_create', multi ? { p_uses: uses, p_hours: hours } : { p_uses: 1, p_hours: 0 })) as { code: string; expires_at: string; max_uses: number }); setNow(Date.now()); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <div className={admin ? 'grid gap-4' : 'contents'}>
        {canUse && (
          <Card title="Version portable" description="Impôts, rétentions et suspensions, radiations depuis le téléphone en jeu." icon={<KeyRound />}>
            <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Sur le téléphone en jeu, ouvrez <span className="font-mono text-ink">{PORTABLE_URL}</span></li>
              <li>Générez un code ci-dessous et saisissez-le sur le téléphone.</li>
              <li>Chaque appareil connecté reste connecté jusqu’à ce que vous le déconnectiez ci-dessous.</li>
            </ol>
            {!(code && left > 0) && (
              <div className="mb-3 space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="radio" checked={!multi} onChange={() => setMulti(false)} /> Un seul appareil (valable 10 minutes)</label>
                <label className="flex items-center gap-2"><input type="radio" checked={multi} onChange={() => setMulti(true)} /> Plusieurs appareils</label>
                {multi && (
                  <div className="flex flex-wrap gap-3 pl-6">
                    <label className="flex items-center gap-2">Appareils
                      <select className="field-input w-auto py-1" value={uses} onChange={(e) => setUses(Number(e.target.value))}>
                        {[2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                    <label className="flex items-center gap-2">Valable
                      <select className="field-input w-auto py-1" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                        <option value={1}>1 heure</option><option value={24}>24 heures</option><option value={168}>7 jours</option></select></label>
                  </div>)}
              </div>)}
            {code && left > 0 ? (
              <div className="rounded-xl border border-primary/40 bg-primary-soft p-4 text-center">
                <p className="font-mono text-3xl font-bold tracking-[0.3em] text-primary">{code.code.slice(0, 4)} {code.code.slice(4)}</p>
                <p className="mt-1 text-xs text-muted">Valable encore {left >= 3600 ? `${Math.floor(left / 3600)} h ${Math.floor((left % 3600) / 60)} min` : `${Math.floor(left / 60)} min ${String(left % 60).padStart(2, '0')} s`} · {code.max_uses > 1 ? `jusqu’à ${code.max_uses} appareils` : 'un seul appareil'}</p>
                <p className="mt-1 text-xs text-muted">Notez-le maintenant : il ne sera plus affiché après avoir quitté la page.</p>
              </div>
            ) : (
              <Button loading={busy} onClick={() => void generate()}><KeyRound /> {code ? 'Code expiré : en générer un autre' : 'Générer un code'}</Button>
            )}
            {code && left > 0 && <Button className="mt-3" size="sm" variant="secondary" loading={busy} onClick={() => void generate()}>Nouveau code (annule celui-ci)</Button>}
          </Card>
        )}
        <Card title={admin ? 'Appareils connectés' : 'Mes appareils portables'} icon={<Smartphone />} actions={isAdmin && (
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Tous les comptes</label>)}>
          <AsyncView state={q}>{(rows) => rows.length === 0 ? <EmptyState icon={<Smartphone />} title="Aucun appareil connecté" /> : (
            <ul className="divide-y divide-border">{rows.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <Smartphone className="h-4 w-4 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{d.label}{all && <span className="font-normal text-muted"> · {d.user_name ?? '—'}</span>}</p>
                  <p className="text-xs text-muted">Connecté le {formatDateTime(d.created_at)} · dernière ouverture {formatDateTime(d.last_seen_at)}</p>
                </div>
                {d.revoked_at ? <Badge tone="neutral">Déconnecté le {formatDateTime(d.revoked_at)}</Badge>
                  : <Button size="sm" variant="secondary" onClick={() => setRevoke(d)}><Trash2 /> Déconnecter</Button>}
              </li>))}</ul>)}
          </AsyncView>
        </Card>
      </div>
      <ConfirmDialog open={!!revoke} tone="danger" title="Déconnecter l’appareil" confirmLabel="Déconnecter"
        message={revoke && <>L’appareil <strong>{revoke.label}</strong> sera déconnecté immédiatement. Un nouveau code sera nécessaire pour le reconnecter.</>}
        onClose={() => setRevoke(null)}
        onConfirm={async () => { unwrap(await supabase.rpc('portable_device_revoke', { p_id: revoke!.id })); toast('success', 'Appareil déconnecté'); await q.reload(); }} />
    </>
  );
}
