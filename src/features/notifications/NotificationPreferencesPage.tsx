import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Download, MonitorSmartphone, Share, Smartphone, SquarePlus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { currentSubscription, disablePush, enablePush, isIOS, isStandalone, pushSupported, sendTest, useInstall } from '@/lib/push';

export const CATEGORIES: { code: string; label: string; hint: string }[] = [
  { code: 'messagerie', label: 'Messagerie', hint: 'Nouveaux messages' },
  { code: 'calendrier', label: 'Calendrier', hint: 'Rendez-vous, visiteurs arrivés' },
  { code: 'contact', label: 'Contact', hint: 'Messages de contact et réponses de la Préfecture' },
  { code: 'securite', label: 'Sécurité', hint: 'Alertes, signalements, visiteurs attendus' },
  { code: 'contrats', label: 'Contrats', hint: 'Documents à signer, contre-signatures' },
  { code: 'paie', label: 'Paie', hint: 'Bulletins de paie' },
  { code: 'rh', label: 'Ressources humaines', hint: 'Absences, décisions' },
  { code: 'fiscalite', label: 'Fiscalité', hint: 'Déclarations, échéances, bulletins d’imposition' },
  { code: 'entreprises', label: 'Entreprises', hint: 'Demandes d’accès dirigeant' },
  { code: 'crise', label: 'Gestion de crise', hint: 'Dispositifs ORSEC / NOVI : activation, annonces, missions, demandes' },
  { code: 'assistance', label: 'Assistance', hint: 'Réponses du chat d’assistance, demandes de conseiller' },
  { code: 'compte', label: 'Compte', hint: 'Approbation, demandes d’accès' },
];

interface Pref { category: string; in_app: boolean; push: boolean }
interface Device { id: string; label: string | null; endpoint: string; created_at: string; last_success_at: string | null; failures: number }

export function NotificationPreferencesPage() {
  const toast = useToast();
  const install = useInstall();
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery(async () => {
    const [p, d] = await Promise.all([
      supabase.from('notification_preferences').select('category, in_app, push'),
      supabase.from('push_subscriptions').select('id, label, endpoint, created_at, last_success_at, failures').order('created_at'),
    ]);
    return { prefs: unwrap(p) as Pref[], devices: unwrap(d) as Device[] };
  }, []);
  useEffect(() => { currentSubscription().then((s) => setEndpoint(s?.endpoint ?? null)).catch(() => setEndpoint(null)); }, []);

  const act = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key);
    try { await fn(); toast('success', ok); await q.reload(); setEndpoint((await currentSubscription())?.endpoint ?? null); }
    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  const supported = pushSupported();
  const permission = supported ? Notification.permission : 'denied';
  const thisDevice = endpoint ? q.data?.devices.find((d) => d.endpoint === endpoint) : undefined;

  return (
    <>
      <PageHeader title="Réglages des notifications" subtitle={<>Choisissez où recevoir chaque type de notification. <Link className="underline" to="/notifications">← Mes notifications</Link></>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Application sur l’écran d’accueil" icon={<Smartphone />}>
          {install.installed ? <Alert tone="success">L’application est installée sur cet appareil.</Alert>
            : install.canPrompt ? (
              <div className="space-y-3">
                <p className="text-sm text-muted">Ajoutez un raccourci vers l’Espace RP : il s’ouvre comme une application, en plein écran.</p>
                <Button onClick={() => void install.prompt()}><Download /> Installer l’application</Button>
              </div>)
            : install.ios ? (
              <ol className="list-decimal space-y-2 pl-5 text-sm">
                <li>Ouvrez ce site dans <strong>Safari</strong>.</li>
                <li>Touchez <Share className="inline h-4 w-4" aria-label="Partager" /> <strong>Partager</strong> en bas de l’écran.</li>
                <li>Choisissez <SquarePlus className="inline h-4 w-4" aria-hidden /> <strong>Sur l’écran d’accueil</strong>, puis <strong>Ajouter</strong>.</li>
                <li>Ouvrez l’application depuis l’écran d’accueil pour activer les notifications (obligatoire sur iPhone, iOS 16.4 ou plus récent).</li>
              </ol>)
            : (
              <p className="text-sm text-muted">Dans le menu du navigateur, choisissez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>{' '}
                (Chrome, Edge, Samsung Internet). Sur ordinateur, l’icône d’installation apparaît dans la barre d’adresse.</p>)}
        </Card>

        <Card title="Notifications sur cet appareil" icon={<BellRing />}>
          {!supported ? (
            <Alert tone="warning">{isIOS() && !isStandalone()
              ? 'Sur iPhone et iPad, installez d’abord l’application sur l’écran d’accueil (ci-contre), puis ouvrez-la pour activer les notifications.'
              : 'Ce navigateur ne gère pas les notifications. Utilisez Chrome, Edge, Firefox ou Safari récent.'}</Alert>
          ) : (
            <div className="space-y-3">
              {permission === 'denied' && <Alert tone="danger">Les notifications sont bloquées pour ce site dans le navigateur : autorisez-les dans les réglages du site (icône à gauche de l’adresse), puis réessayez.</Alert>}
              <p className="text-sm">
                État : {endpoint === undefined ? '…' : endpoint && thisDevice ? <Badge tone="success">Activées</Badge> : <Badge>Désactivées</Badge>}
              </p>
              <div className="flex flex-wrap gap-2">
                {!(endpoint && thisDevice)
                  ? <Button loading={busy === 'on'} disabled={permission === 'denied'} onClick={() => act('on', enablePush, 'Notifications activées sur cet appareil')}><BellRing /> Activer sur cet appareil</Button>
                  : <Button variant="secondary" loading={busy === 'off'} onClick={() => act('off', disablePush, 'Notifications désactivées sur cet appareil')}>Désactiver sur cet appareil</Button>}
                <Button variant="secondary" loading={busy === 'test'} disabled={!q.data?.devices.length} onClick={() => act('test', sendTest, 'Notification de test envoyée à vos appareils')}>Envoyer un test</Button>
              </div>
              <p className="text-xs text-muted">Le test est envoyé à tous vos appareils activés. Les autres notifications arrivent en moins d’une minute.</p>
            </div>
          )}
        </Card>

        <Card title="Par type de notification" className="lg:col-span-2">
          <AsyncView state={q}>{({ prefs }) => (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-2 pr-3">Type</th><th className="px-3 py-2 text-center">Dans le site</th><th className="px-3 py-2 text-center">Sur mes appareils</th></tr></thead>
              <tbody className="divide-y divide-border">{CATEGORIES.map((c) => {
                const p = prefs.find((x) => x.category === c.code) ?? { category: c.code, in_app: true, push: true };
                const set = (patch: Partial<Pref>) => act(c.code, async () => {
                  unwrap(await supabase.rpc('set_notification_preference', { p_category: c.code, p_in_app: patch.in_app ?? null, p_push: patch.push ?? null }));
                }, 'Préférence enregistrée');
                return (
                  <tr key={c.code}>
                    <td className="py-2 pr-3"><span className="font-medium">{c.label}</span><span className="block text-xs text-muted">{c.hint}</span></td>
                    <td className="px-3 py-2 text-center"><input type="checkbox" aria-label={`${c.label} dans le site`} checked={p.in_app} disabled={busy !== null} onChange={(e) => void set({ in_app: e.target.checked })} /></td>
                    <td className="px-3 py-2 text-center"><input type="checkbox" aria-label={`${c.label} sur mes appareils`} checked={p.push && p.in_app} disabled={busy !== null || !p.in_app} onChange={(e) => void set({ push: e.target.checked })} /></td>
                  </tr>);
              })}</tbody>
            </table>
            <p className="mt-2 text-xs text-muted">Une notification désactivée « dans le site » n’est envoyée nulle part.</p></div>
          )}</AsyncView>
        </Card>

        <Card title="Mes appareils" icon={<MonitorSmartphone />} className="lg:col-span-2">
          <AsyncView state={q}>{({ devices }) => devices.length === 0 ? <p className="text-sm text-muted">Aucun appareil : activez les notifications sur chaque téléphone ou ordinateur utilisé.</p> : (
            <ul className="divide-y divide-border">{devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <div className="min-w-[200px] flex-1">
                  <p className="font-medium">{d.label ?? 'Appareil'} {d.endpoint === endpoint && <Badge tone="info">cet appareil</Badge>}</p>
                  <p className="text-xs text-muted">Ajouté le {formatDateTime(d.created_at)}{d.last_success_at ? ` · dernière réception ${formatDateTime(d.last_success_at)}` : ''}</p>
                </div>
                <Button size="sm" variant="ghost" loading={busy === d.id} onClick={() => act(d.id, async () => {
                  unwrap(await supabase.rpc('push_unsubscribe', { p_id: d.id, p_endpoint: null }));
                  if (d.endpoint === endpoint) await (await currentSubscription())?.unsubscribe();
                }, 'Appareil retiré')}><Trash2 /> Retirer</Button>
              </li>))}
            </ul>)}</AsyncView>
        </Card>
      </div>
    </>
  );
}
