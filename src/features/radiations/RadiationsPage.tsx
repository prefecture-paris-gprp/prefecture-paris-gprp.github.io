import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { FilePicker } from './RadiationFiles';
import { STATUS, TYPES, TYPE_HELP, canRequest, matches, parseLinks, radiationMe, uploadFiles, type RadMe, type RadStatus, type RadType, type Radiation } from './model';

type Filtre = 'a_traiter' | 'validee' | 'closes' | 'toutes';
const FILTRES: { v: Filtre; label: string; keep: (s: RadStatus) => boolean }[] = [
  { v: 'a_traiter', label: 'À traiter', keep: (s) => s === 'en_attente' || s === 'complement' },
  { v: 'validee', label: 'Radiations validées', keep: (s) => s === 'validee' },
  { v: 'closes', label: 'Refusées / annulées', keep: (s) => s === 'refusee' || s === 'annulee' },
  { v: 'toutes', label: 'Toutes', keep: () => true },
];

export function RadiationsPage() {
  const nav = useNavigate();
  const [filtre, setFiltre] = useState<Filtre>('a_traiter');
  const [type, setType] = useState<RadType | ''>('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [access, setAccess] = useState(false);
  const q = useQuery(async () => {
    const [me, rows, services] = await Promise.all([
      radiationMe(),
      supabase.from('radiation_requests').select('*').order('created_at', { ascending: false }).limit(5000).then(unwrap) as Promise<Radiation[]>,
      supabase.rpc('radiation_services').then((r) => (r.error ? [] : r.data) as { id: string; name: string }[]),
    ]);
    return { me, rows, services: new Map(services.map((s) => [s.id, s.name])) };
  }, []);
  const data = q.data;
  const counts = useMemo(() => Object.fromEntries(FILTRES.map((f) => [f.v, (data?.rows ?? []).filter((r) => f.keep(r.status)).length])) as Record<Filtre, number>, [data]);
  const noAccess = data && !data.me.prefecture && data.me.accounts.length === 0;
  const canManageAccess = !!data && (data.me.prefecture === 'manage' || data.me.accounts.some((a) => a.responsable));

  return (
    <>
      <PageHeader eyebrow="Préfecture et services publics" title="Radiations" subtitle="Demandes de radiation des services, décisions de la Préfecture et registre commun."
        actions={data && <>
          {canManageAccess && <Button variant="secondary" onClick={() => setAccess(true)}><KeyRound /> Accès</Button>}
          {canRequest(data.me) && <Button onClick={() => setCreating(true)}><Plus /> {data.me.prefecture === 'manage' ? 'Nouvelle radiation' : 'Demander une radiation'}</Button>}</>} />
      {noAccess ? <Alert tone="danger" title="Accès refusé">Le registre des radiations est réservé à la Préfecture et aux services publics.</Alert> : <>
        <div className="mb-3 flex flex-wrap gap-2" role="tablist">
          {FILTRES.map((f) => (
            <button key={f.v} type="button" role="tab" aria-selected={filtre === f.v} onClick={() => setFiltre(f.v)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${filtre === f.v ? 'border-primary bg-primary text-white' : 'border-border bg-surface hover:bg-surface-2'}`}>
              {f.label} <span className={`ml-1 rounded-full px-1.5 text-xs ${filtre === f.v ? 'bg-white/20' : 'bg-surface-2'}`}>{counts[f.v] ?? 0}</span>
            </button>))}
        </div>
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input className="field-input pl-9" placeholder="Chercher un nom, un ID Discord, une référence, un service…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Chercher dans les radiations" />
          </label>
          <select className="field-input w-auto" aria-label="Type" value={type} onChange={(e) => setType(e.target.value as RadType | '')}>
            <option value="">Tous les types</option>
            {Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <Card padded><AsyncView state={q}>{(d) => {
          const rows = d.rows.filter((r) => (search.trim() ? true : FILTRES.find((f) => f.v === filtre)!.keep(r.status)) && (!type || r.type === type)
            && matches(r, search, d.services.get(r.account_id) ?? ''));
          return <>
            {search.trim() && <p className="mb-2 text-xs text-muted">Recherche dans toutes les radiations, quel que soit leur statut.</p>}
            <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => nav(`/radiations/${r.id}`)} pageSize={25} searchPlaceholder="Filtrer…"
              empty={search.trim() ? 'Aucune radiation trouvée' : 'Aucune radiation'} columns={[
              { key: 'n', header: 'Personne', value: (r) => r.target_name, render: (r) => <span><strong>{r.target_name}</strong><br /><span className="font-mono text-xs text-muted">{r.target_discord_id}</span></span> },
              { key: 's', header: 'Statut', value: (r) => STATUS[r.status].label, render: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
              { key: 't', header: 'Type', value: (r) => TYPES[r.type], render: (r) => <span>{TYPES[r.type]}{r.all_characters && <><br /><Badge tone="danger">Tout personnage</Badge></>}</span> },
              { key: 'v', header: 'Service', value: (r) => d.services.get(r.account_id) ?? '', render: (r) => d.services.get(r.account_id) ?? '—' },
              { key: 'd', header: 'Demande', value: (r) => r.created_at, render: (r) => <span className="text-sm">{formatDateTime(r.created_at)}<br /><span className="font-mono text-xs text-muted">{r.ref}</span></span> },
            ]} />
          </>;
        }}</AsyncView></Card>
      </>}
      {creating && data && <CreateModal me={data.me} services={data.services} onClose={() => setCreating(false)} onCreated={(id) => nav(`/radiations/${id}`)} />}
      {access && data && <AccessModal me={data.me} services={data.services} onClose={() => setAccess(false)} />}
    </>
  );
}

function CreateModal({ me, services, onClose, onCreated }: { me: RadMe; services: Map<string, string>; onClose: () => void; onCreated: (id: string) => void }) {
  const toast = useToast();
  const manage = me.prefecture === 'manage';
  const accounts = manage ? [...services.entries()].map(([account_id, name]) => ({ account_id, name }))
    : me.accounts.filter((a) => a.level === 'demander');
  const defaultAccount = (manage ? accounts.find((a) => /pr[ée]fecture/i.test(a.name)) : undefined) ?? accounts[0];
  const [f, setF] = useState({ account: defaultAccount?.account_id ?? '', target_name: '', target_discord_id: '', type: 'totale' as RadType, reasons: '', links: '',
    direct: manage, all: false });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const discordOk = /^\d{5,25}$/.test(f.target_discord_id.trim());
  const submit = async () => {
    setBusy(true);
    try {
      const id = unwrap(await supabase.rpc('radiation_create', { p_account: f.account, p: {
        target_name: f.target_name, target_discord_id: f.target_discord_id.trim(), type: f.type, reasons: f.reasons, links: parseLinks(f.links),
        ...(manage ? { direct: f.direct, all_characters: f.all } : {}) } })) as string;
      if (files.length) {
        try { await uploadFiles(id, files); } catch (e) { toast('danger', `Demande créée, mais une pièce n’a pas pu être envoyée : ${errorMessage(e)}`); }
      }
      toast('success', manage && f.direct ? 'Radiation enregistrée et validée' : 'Demande de radiation envoyée'); onCreated(id);
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open size="lg" title={manage ? 'Nouvelle radiation' : 'Demander une radiation'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!f.account || f.target_name.trim().length < 2 || !discordOk || f.reasons.trim().length < 3} onClick={() => void submit()}>{manage && f.direct ? 'Enregistrer la radiation' : 'Envoyer la demande'}</Button></>}>
      <div className="space-y-3">
        {accounts.length > 1 && <SelectField label={manage ? 'Au nom de' : 'Au nom du service'} value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
          {accounts.map((a) => <option key={a.account_id} value={a.account_id}>{a.name}</option>)}</SelectField>}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Nom de la personne" required value={f.target_name} onChange={(e) => setF({ ...f, target_name: e.target.value })} maxLength={120} />
          <TextField label="ID Discord de la personne" required inputMode="numeric" placeholder="Ex. : 328947555771613184" value={f.target_discord_id}
            onChange={(e) => setF({ ...f, target_discord_id: e.target.value.replace(/\D/g, '') })} error={f.target_discord_id && !discordOk ? 'Chiffres uniquement (5 à 25)' : undefined} />
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Type de radiation</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(TYPES) as RadType[]).map((t) => (
              <label key={t} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${f.type === t ? 'border-primary bg-primary-soft/40' : 'border-border'}`}>
                <input type="radio" name="rad-type" checked={f.type === t} onChange={() => setF({ ...f, type: t })} />
                <span><span className="font-medium">{TYPES[t]}</span><br /><span className="text-xs text-muted">{TYPE_HELP[t]}</span></span>
              </label>))}
          </div>
        </fieldset>
        <TextArea label="Motifs" required rows={5} value={f.reasons} onChange={(e) => setF({ ...f, reasons: e.target.value })} maxLength={8000}
          hint="Faits reprochés, dates, contexte, témoins…" />
        <TextArea label="Liens vers des enregistrements (un par ligne)" rows={2} placeholder="https://medal.tv/… " value={f.links} onChange={(e) => setF({ ...f, links: e.target.value })} />
        <FilePicker files={files} onChange={setFiles} disabled={busy} />
        {manage && <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.direct} onChange={(e) => setF({ ...f, direct: e.target.checked })} /> Valider directement</label>
          <p className="text-xs text-muted">Décochez pour l’enregistrer en attente et la traiter plus tard.</p>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.all} onChange={(e) => setF({ ...f, all: e.target.checked })} /> Tout personnage</label>
        </div>}
      </div>
    </Modal>
  );
}

interface Access { id: string; account_id: string; discord_id: string; name: string; level: 'voir' | 'demander'; granted_by_name: string | null; created_at: string }

function AccessModal({ me, services, onClose }: { me: RadMe; services: Map<string, string>; onClose: () => void }) {
  const toast = useToast();
  const accounts = me.prefecture === 'manage' ? [...services.entries()].map(([id, name]) => ({ id, name }))
    : me.accounts.filter((a) => a.responsable).map((a) => ({ id: a.account_id, name: a.name }));
  const [account, setAccount] = useState(accounts[0]?.id ?? '');
  const [f, setF] = useState({ discord: '', name: '', level: 'voir' as 'voir' | 'demander' });
  const [busy, setBusy] = useState(false);
  const q = useQuery(async () => (account ? unwrap(await supabase.from('radiation_access').select('*').eq('account_id', account).is('revoked_at', null).order('created_at')) as Access[] : []), [account]);
  return (
    <Modal open size="lg" title="Accès aux radiations" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Fermer</Button>}>
      <div className="space-y-4 text-sm">
        <p className="text-muted">Les responsables et membres du service ont déjà accès d’office. Ajoutez ici d’autres personnes, uniquement pour les radiations :
          <strong> Voir</strong> (consulter le registre) ou <strong>Demander</strong> (consulter, faire des demandes et répondre dans les discussions).</p>
        {accounts.length > 1 && <SelectField label="Service" value={account} onChange={(e) => setAccount(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>}
        <AsyncView state={q}>{(rows) => rows.length === 0 ? <p className="text-muted">Aucun accès supplémentaire.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border">{rows.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 p-3">
              <span className="min-w-0 flex-1"><strong>{a.name}</strong> <span className="font-mono text-xs text-muted">{a.discord_id}</span></span>
              <Badge tone={a.level === 'demander' ? 'info' : 'neutral'}>{a.level === 'demander' ? 'Demander' : 'Voir'}</Badge>
              <Button size="sm" variant="secondary" onClick={async () => {
                try { unwrap(await supabase.rpc('radiation_access_revoke', { p_id: a.id })); toast('success', 'Accès retiré'); await q.reload(); } catch (e) { toast('danger', errorMessage(e)); }
              }}>Retirer</Button>
            </li>))}</ul>)}</AsyncView>
        <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
          <TextField label="ID Discord" inputMode="numeric" value={f.discord} onChange={(e) => setF({ ...f, discord: e.target.value.replace(/\D/g, '') })} />
          <TextField label="Nom" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} />
          <SelectField label="Accès" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as 'voir' | 'demander' })}>
            <option value="voir">Voir</option><option value="demander">Demander</option></SelectField>
          <Button loading={busy} disabled={!account || !/^\d{5,25}$/.test(f.discord) || f.name.trim().length < 2} onClick={async () => {
            setBusy(true);
            try { unwrap(await supabase.rpc('radiation_access_grant', { p_account: account, p_discord: f.discord, p_name: f.name, p_level: f.level })); toast('success', 'Accès ajouté'); setF({ discord: '', name: '', level: 'voir' }); await q.reload(); }
            catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
          }}>Ajouter</Button>
        </div>
        <p className="text-xs text-muted">La personne se connecte au site avec Discord et demande un accès « service public » : son compte est alors approuvé automatiquement.</p>
        <p className="text-xs text-muted">Les personnes qui ont le rôle Discord du service sur le serveur ont aussi accès (« Demander ») : leurs rôles sont relus à chaque connexion.</p>
        {me.prefecture === 'manage' && <GuildConfig />}
      </div>
    </Modal>
  );
}

function GuildConfig() {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('discord_roles_config')) as { guild_id: string | null; profils: number; derniere_lecture: string | null }, []);
  const [v, setV] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = v ?? q.data?.guild_id ?? '';
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="font-medium">Rôles Discord</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label="ID du serveur Discord" inputMode="numeric" value={value} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
          hint="Clic droit sur le serveur → Copier l’identifiant du serveur (mode développeur)." />
        <Button loading={busy} disabled={v === null || (!!value && !/^\d{5,25}$/.test(value))} onClick={async () => {
          setBusy(true);
          try { unwrap(await supabase.rpc('discord_roles_config_save', { p_guild: value })); toast('success', 'Serveur enregistré'); setV(null); await q.reload(); }
          catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
        }}>Enregistrer</Button>
      </div>
      {q.data && <p className="text-xs text-muted">{q.data.profils} compte(s) avec des rôles lus{q.data.derniere_lecture ? `, dernière lecture le ${formatDateTime(q.data.derniere_lecture)}` : ''}.
        Les rôles sont lus à la connexion : chacun doit se reconnecter une fois après l’enregistrement du serveur.</p>}
    </div>
  );
}
