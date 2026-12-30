import { PortableCards } from '@/features/portable/PortableDevicesPage';
import { MySignatureCard } from '@/features/signature/SignatureCard';
import { DevelopmentCards } from '@/features/mgmt/HrDevPages';
import { useRef, useState } from 'react';
import { Camera, IdCard, KeyRound, Trash2, UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { groupPermissions } from '@/features/admin/PermissionMatrixPage';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import type { Agent, PermissionRow } from '@/types/db';
import { fullName } from '@/features/rh/AgentsPage';
import { statusBadge } from '@/features/admin/AccountsPage';
import { checkImageFile, squareThumbnail } from './image';
import { HrRecords } from '@/features/rh/HrRecords';
import { JbProfileBadge } from '@/features/jean-binocle/Badge';
import { BetaBadge } from '@/components/ui/BetaBadge';

function PhotoCard() {
  const { session, userId, profile, refresh } = useAuth();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const name = profile?.rp_name ?? profile?.discord_username ?? '';

  const upload = async (file: File) => {
    const problem = checkImageFile(file);
    if (problem) { toast('danger', problem); return; }
    if (!session) return;
    setBusy(true);
    try {
      const blob = await squareThumbnail(file);
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${userId ?? session.user.id}/photo-${Date.now()}.${ext}`;
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
      if (up.error) throw up.error;
      unwrap(await supabase.rpc('set_my_photo', { p_path: path }));
      // Nettoyage de l'ancienne photo (sans incidence si l'opération échoue).
      if (profile?.photo_path) await supabase.storage.from('avatars').remove([profile.photo_path]);
      await refresh();
      toast('success', 'Photo de profil mise à jour');
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const old = profile?.photo_path;
      unwrap(await supabase.rpc('set_my_photo', { p_path: null }));
      if (old) await supabase.storage.from('avatars').remove([old]);
      await refresh();
      toast('success', 'Photo retirée');
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Card title="Photo de profil" description="Affichée dans la barre supérieure et l’annuaire." icon={<Camera />}>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
        <Avatar name={name} photoPath={profile?.photo_path} fallbackUrl={profile?.avatar_url} size="xl" className="ring-4 ring-primary-soft" />
        <div className="space-y-3 text-center sm:text-left">
          <p className="text-sm text-muted">PNG, JPEG ou WebP. L’image est recadrée en carré et réduite automatiquement.
            {!profile?.photo_path && profile?.avatar_url && ' Sans photo, votre avatar Discord est utilisé.'}</p>
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="photo-input"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
            <Button loading={busy} onClick={() => input.current?.click()}><Camera /> {profile?.photo_path ? 'Changer la photo' : 'Ajouter une photo'}</Button>
            {profile?.photo_path && <Button variant="secondary" disabled={busy} onClick={() => void remove()}><Trash2 /> Retirer</Button>}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function MySpacePage() {
  const { profile, gradeName, serviceName, permissions, can } = useAuth();
  const approved = profile?.status === 'approved';
  const discordId = profile?.discord_id ?? null;
  const q = useQuery(async () => {
    if (!approved || !discordId) return { agent: null, perms: [] as PermissionRow[] };
    // Filtre explicite : un agent RH peut lire toutes les fiches, on ne veut que la sienne.
    const [a, p] = await Promise.all([
      supabase.from('agents').select('*').eq('discord_id', discordId).maybeSingle(),
      supabase.from('permissions').select('*').order('category'),
    ]);
    return { agent: unwrap(a) as Agent | null, perms: unwrap(p) as PermissionRow[] };
  }, [approved, discordId]);
  const name = profile?.rp_name ?? profile?.discord_username ?? '';

  return (
    <>
      <PageHeader eyebrow="Espace personnel" title="Mon espace" subtitle="Votre profil, votre fiche administrative et vos droits." />
      <div className="mb-6 overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div className="h-20 bg-gradient-to-r from-[#1f3a8a] via-[#2a4aa8] to-[#1f3a8a]" />
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 px-4 pb-4 sm:px-6 sm:pb-5">
          <Avatar name={name} photoPath={profile?.photo_path} fallbackUrl={profile?.avatar_url} size="lg" className="-mt-10 ring-4 ring-surface" />
          <div className="min-w-0 pt-3">
            <p className="break-words text-xl font-semibold">{name}</p>
            <p className="text-sm text-muted">{[gradeName, serviceName].filter(Boolean).join(' · ') || 'Grade et service non attribués'}</p>
          </div>
          {profile && <span className="flex flex-wrap items-center gap-2 pb-2 sm:ml-auto"><JbProfileBadge />{profile.beta_tester_at && (
            <span title="Bêta-testeur du site" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br from-violet-100 to-fuchsia-100 px-2.5 py-1 text-xs font-bold text-violet-800 shadow-sm dark:from-violet-900/60 dark:to-fuchsia-900/60 dark:text-violet-100">
              <BetaBadge size="xs" />Bêta-testeur</span>)}<Badge tone={statusBadge(profile).tone}>{statusBadge(profile).label}</Badge></span>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PhotoCard />
        <Card title="Compte" description="Identité vérifiée par Discord." icon={<UserRound />}>
          <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-6 [&>dd]:break-words">
            <dt className="text-muted">Pseudonyme Discord</dt><dd>{profile?.discord_username ?? '—'}</dd>
            <dt className="text-muted">Identifiant Discord</dt><dd className="font-mono text-xs leading-5">{profile?.discord_id ?? '—'}</dd>
            <dt className="text-muted">Grade</dt><dd>{gradeName ?? '—'}</dd>
            <dt className="text-muted">Service</dt><dd>{serviceName ?? '—'}</dd>
            <dt className="text-muted">Accès accordé le</dt><dd>{formatDate(profile?.approved_at)}</dd>
          </dl>
        </Card>
        {approved && can({ any: ['portable.access', 'admin.users'] }) && <PortableCards />}
        {approved && <AsyncView state={q}>{(d) => <MySignatureCard agent={d.agent} profile={profile} gradeName={gradeName} />}</AsyncView>}
        {approved && (
          <AsyncView state={q}>{({ agent, perms }) => (<>
            <Card title="Ma fiche administrative" description="Tenue par les Ressources humaines." icon={<IdCard />}>
              {!agent ? <EmptyState title="Aucune fiche agent">Rapprochez-vous des Ressources humaines pour l’enregistrement de votre fiche.</EmptyState> : (
                <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-6 [&>dd]:break-words">
                  <dt className="text-muted">Matricule</dt><dd className="font-mono text-xs leading-5">{agent.matricule}</dd>
                  <dt className="text-muted">Nom complet</dt><dd>{fullName(agent)}</dd>
                  <dt className="text-muted">Poste</dt><dd>{agent.position ?? '—'}</dd>
                  <dt className="text-muted">Arrivée</dt><dd>{formatDate(agent.arrival_date)}</dd>
                  <dt className="text-muted">Prise de fonctions</dt><dd>{formatDate(agent.start_date)}</dd>
                  <dt className="text-muted">Date de naissance</dt><dd>{formatDate(agent.birth_date)}</dd>
                  <dt className="text-muted">Téléphone</dt><dd>{agent.phone ?? '—'}</dd>
                  <dt className="text-muted">E-mail</dt><dd>{agent.email ?? '—'}</dd>
                  <dt className="text-muted">Adresse</dt><dd>{agent.address ?? '—'}</dd>
                </dl>)}
              {agent && <p className="mt-4 text-xs text-muted">Une information est inexacte ? Les modifications sont effectuées par les Ressources humaines.</p>}
            </Card>
            {agent && <HrRecords agentId={agent.id} mode="self" />}
            {agent && <DevelopmentCards agentId={agent.id} self />}
            <Card title="Mes permissions" description="Attribuées individuellement par l’administration." icon={<KeyRound />}>
              {permissions.size === 0 ? <Alert tone="info">Aucune permission ne vous est encore attribuée.</Alert> : (
                <div className="space-y-3">{groupPermissions(perms).map((g) => ({ ...g, perms: g.perms.filter((p) => permissions.has(p.code)) })).filter((g) => g.perms.length > 0).map((g) => (
                  <div key={g.name} className="rounded-lg border border-border px-3 py-2" style={{ borderLeft: `4px solid ${g.color}` }}>
                    <p className="mb-1.5 text-xs font-semibold" style={{ color: g.color }}>{g.name}</p>
                    <ul className="flex flex-wrap gap-1.5">{g.perms.map((p) => <li key={p.code} className="max-w-full"><Badge wrap tone={p.sensitive ? 'warning' : 'info'}>{p.label}</Badge></li>)}</ul>
                  </div>))}</div>)}
            </Card>
          </>)}</AsyncView>
        )}
      </div>
    </>
  );
}
