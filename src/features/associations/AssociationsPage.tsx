import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { DataTable } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatEuro } from '@/lib/format';
import { STATUS, signed, type AssocAccess, type AssocEntry, type Association } from './api';

/** Liste des associations (Préfecture, « associations.manage »). */
export function AssociationsPage() {
  const navigate = useNavigate();
  const [create, setCreate] = useState(false);
  const q = useQuery(async () => {
    const [a, acc, m, e] = await Promise.all([
      supabase.from('associations').select('*').order('name'),
      supabase.from('association_access').select('association_id, rp_name, role').is('revoked_at', null).eq('role', 'president'),
      supabase.from('association_members').select('association_id').is('left_at', null),
      supabase.from('association_entries').select('association_id, kind, amount').is('cancelled_at', null),
    ]);
    const pres = (unwrap(acc) as Pick<AssocAccess, 'association_id' | 'rp_name'>[]);
    const members = unwrap(m) as { association_id: string }[];
    const entries = unwrap(e) as Pick<AssocEntry, 'association_id' | 'kind' | 'amount'>[];
    return (unwrap(a) as Association[]).map((x) => ({
      ...x, president: pres.find((p) => p.association_id === x.id)?.rp_name ?? null,
      membres: members.filter((y) => y.association_id === x.id).length,
      solde: entries.filter((y) => y.association_id === x.id).reduce((t, y) => t + signed(y), 0),
    }));
  }, []);
  return (
    <>
      <PageHeader eyebrow="Préfecture" title="Associations" subtitle="Registre des associations : bureau, membres, cotisations, dons et dépenses, demandes d’autorisation."
        actions={<Button onClick={() => setCreate(true)}><Plus /> Nouvelle association</Button>} />
      <Card>
        <AsyncView state={q}>{(rows) => (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/association/${r.id}`)} empty="Aucune association" columns={[
            { key: 'n', header: 'Association', value: (r) => r.name, render: (r) => <><span className="font-medium">{r.name}</span><span className="block font-mono text-xs text-muted">{r.code}{r.rna ? ` · ${r.rna}` : ''}</span></> },
            { key: 'p', header: 'Président(e)', value: (r) => r.president ?? '', render: (r) => r.president ?? <span className="text-muted">—</span> },
            { key: 'm', header: 'Membres', value: (r) => r.membres, render: (r) => r.membres, className: 'text-right' },
            { key: 's', header: 'Solde', value: (r) => r.solde, render: (r) => formatEuro(r.solde), className: 'text-right' },
            { key: 'st', header: 'Statut', value: (r) => r.status, render: (r) => <Badge tone={STATUS[r.status].t}>{STATUS[r.status].l}</Badge> },
            { key: 'c', header: 'Créée le', value: (r) => r.created_at, render: (r) => formatDate(r.created_at) },
          ]} />)}</AsyncView>
      </Card>
      {create && <CreateForm onClose={() => setCreate(false)} onDone={(id) => navigate(`/association/${id}`)} />}
    </>
  );
}

function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', objet: '', siege: '', discord: '', president: '' });
  const [busy, setBusy] = useState(false);
  const discordOk = !v.discord.trim() || /^\d{5,25}$/.test(v.discord.trim());
  return (
    <Modal open size="lg" title="Nouvelle association" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!v.name.trim() || !discordOk || (!!v.discord.trim() && !v.president.trim())} onClick={async () => {
        setBusy(true);
        try {
          const id = unwrap(await supabase.rpc('association_create', { p_name: v.name, p_objet: v.objet, p_siege: v.siege,
            p_president_discord: v.discord.trim() || null, p_president_name: v.president.trim() || null })) as string;
          toast('success', 'Association créée'); onDone(id);
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Créer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Nom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
        <div className="sm:col-span-2"><TextArea label="Objet" rows={3} value={v.objet} onChange={(e) => setV({ ...v, objet: e.target.value })} hint="But de l’association, activités." /></div>
        <div className="sm:col-span-2"><TextField label="Siège" value={v.siege} onChange={(e) => setV({ ...v, siege: e.target.value })} /></div>
        <TextField label="Président(e) : identifiant Discord" inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value })}
          error={discordOk ? null : 'Identifiant numérique attendu'} hint="Lui donne accès à l’espace de l’association." />
        <TextField label="Président(e) : nom RP" value={v.president} onChange={(e) => setV({ ...v, president: e.target.value })} />
      </div>
    </Modal>
  );
}
