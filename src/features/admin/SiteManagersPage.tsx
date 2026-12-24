import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';

interface Manager {
  id: string; discord_id: string; name: string; note: string | null; granted_by_name: string | null; created_at: string;
  profile_id: string | null; profile_status: string | null; discord_username: string | null; mode: 'admin' | 'rp'; can_edit: boolean;
}

/** Comptes de gestion : toutes les permissions, hors RP, ajoutés par ID Discord. */
export function SiteManagersPage() {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('site_managers_list')) as Manager[], []);
  const [adding, setAdding] = useState(false);
  const [revoke, setRevoke] = useState<Manager | null>(null);
  const [f, setF] = useState({ discord: '', name: '', note: '' });
  const [busy, setBusy] = useState(false);
  const canEdit = q.data?.[0]?.can_edit ?? true;
  return (
    <>
      <PageHeader eyebrow="Administration" title="Comptes de gestion" subtitle="Accès complet au site pour gérer, en dehors du RP."
        actions={canEdit && <Button onClick={() => setAdding(true)}><Plus /> Ajouter un compte</Button>} />
      <Alert tone="info" title="Comment ça marche">
        Un compte de gestion a <strong>toutes les permissions</strong>, y compris celles ajoutées plus tard. Il n’a ni grade ni service, n’apparaît pas dans l’annuaire du personnel
        ni dans les listes de destinataires, et ne reçoit pas les notifications de travail. Ajoutez l’ID Discord : à sa connexion, le compte est approuvé automatiquement.
        Une personne qui joue aussi en RP bascule elle-même entre « mode administrateur » et « mode RP » depuis le menu de son profil.
        {!canEdit && <><br /><strong>Seuls les administrateurs (hors comptes de gestion) peuvent ajouter ou retirer un compte de gestion.</strong></>}
      </Alert>
      <Card padded className="mt-4"><AsyncView state={q}>{(rows) => rows.length === 0 ? <p className="text-sm text-muted">Aucun compte de gestion.</p> : (
        <ul className="divide-y divide-border">{rows.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p><strong>{m.name}</strong> <span className="font-mono text-xs text-muted">{m.discord_id}</span></p>
              <p className="text-xs text-muted">{m.note ? `${m.note} · ` : ''}ajouté par {m.granted_by_name ?? '—'} le {formatDateTime(m.created_at)}</p>
            </div>
            <Badge tone={m.mode === 'admin' ? 'info' : 'neutral'}>{m.mode === 'admin' ? 'Mode administrateur' : 'Mode RP'}</Badge>
            {m.profile_id ? <Link to={`/admin/comptes/${m.profile_id}`}><Badge tone={m.profile_status === 'approved' ? 'success' : 'warning'}>{m.profile_status === 'approved' ? `Connecté · ${m.discord_username ?? ''}` : 'Compte en attente'}</Badge></Link>
              : <Badge tone="neutral">Pas encore connecté</Badge>}
            {m.can_edit && <Button size="sm" variant="secondary" onClick={() => setRevoke(m)}>Retirer</Button>}
          </li>))}</ul>)}</AsyncView></Card>
      {adding && <Modal open title="Ajouter un compte de gestion" onClose={() => setAdding(false)} footer={<>
        <Button variant="secondary" onClick={() => setAdding(false)}>Annuler</Button>
        <Button loading={busy} disabled={!/^\d{5,25}$/.test(f.discord) || f.name.trim().length < 2} onClick={async () => {
          setBusy(true);
          try {
            unwrap(await supabase.rpc('site_manager_add', { p_discord: f.discord, p_name: f.name, p_note: f.note || null }));
            toast('success', 'Compte de gestion ajouté'); setAdding(false); setF({ discord: '', name: '', note: '' }); await q.reload();
          } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
        }}>Ajouter</Button></>}>
        <div className="space-y-3">
          <TextField label="ID Discord" required inputMode="numeric" value={f.discord} onChange={(e) => setF({ ...f, discord: e.target.value.replace(/\D/g, '') })}
            hint="Clic droit sur la personne dans Discord → Copier l’identifiant de l’utilisateur." />
          <TextField label="Nom" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} />
          <TextField label="Rôle (facultatif)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} placeholder="Ex. : développeur, staff serveur" />
        </div>
      </Modal>}
      {revoke && <ConfirmDialog open tone="danger" title="Retirer le compte de gestion" confirmLabel="Retirer" reason="optional"
        message={`${revoke.name} perd immédiatement toutes ses permissions de gestion.`} onClose={() => setRevoke(null)} onConfirm={async (reason) => {
          unwrap(await supabase.rpc('site_manager_revoke', { p_id: revoke.id, p_reason: reason || null })); toast('success', 'Compte de gestion retiré'); await q.reload();
        }} />}
    </>
  );
}
