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

/** Version portable : code de connexion à usage unique et appareils connectés. */
export function PortableDevicesPage() {
  const { can } = useAuth();
  const toast = useToast();
  const canUse = can({ any: ['portable.access'] });
  const isAdmin = can({ any: ['admin.users'] });
  const [all, setAll] = useState(false);
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [revoke, setRevoke] = useState<Device | null>(null);
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_devices_list', { p_all: all })) as Device[], [all]);

  useEffect(() => { if (!code) return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [code]);
  const left = code ? Math.max(0, Math.round((new Date(code.expires_at).getTime() - now) / 1000)) : 0;

  const generate = async () => {
    setBusy(true);
    try { setCode(unwrap(await supabase.rpc('portable_code_create')) as { code: string; expires_at: string }); setNow(Date.now()); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Mon espace" title="Version portable"
        subtitle="Accès depuis le téléphone en jeu aux impôts, aux rétentions et suspensions et aux radiations. Même base que le site : chaque action est partagée et journalisée." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        {canUse && (
          <Card title="Connecter un appareil" icon={<KeyRound />}>
            <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Sur le téléphone en jeu, ouvrez <span className="font-mono text-ink">{PORTABLE_URL}</span></li>
              <li>Générez un code ci-dessous et saisissez-le sur le téléphone.</li>
              <li>Le code ne fonctionne qu’une fois, sur un seul appareil, pendant 10 minutes.</li>
            </ol>
            {code && left > 0 ? (
              <div className="rounded-xl border border-primary/40 bg-primary-soft p-4 text-center">
                <p className="font-mono text-3xl font-bold tracking-[0.3em] text-primary">{code.code.slice(0, 4)} {code.code.slice(4)}</p>
                <p className="mt-1 text-xs text-muted">Valable encore {Math.floor(left / 60)} min {String(left % 60).padStart(2, '0')} s · à usage unique</p>
              </div>
            ) : (
              <Button loading={busy} onClick={() => void generate()}><KeyRound /> {code ? 'Code expiré : en générer un autre' : 'Générer un code'}</Button>
            )}
            {code && left > 0 && <Button className="mt-3" size="sm" variant="secondary" loading={busy} onClick={() => void generate()}>Nouveau code (annule celui-ci)</Button>}
          </Card>
        )}
        <Card title="Appareils connectés" icon={<Smartphone />} actions={isAdmin && (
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
