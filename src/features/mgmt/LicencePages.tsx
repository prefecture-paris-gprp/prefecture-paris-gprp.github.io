import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FileCheck2, Paperclip, Plus, Printer, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { DataTable } from '@/components/ui/DataTable';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime, formatEuro } from '@/lib/format';
import { Pill, Tabs, useTab } from './ui';

export interface LType { id: string; name: string; description: string | null; documents: string | null; validity_months: number | null; fee: number | null; for_companies: boolean; for_associations?: boolean; active: boolean }
type LStatus = 'deposee' | 'instruction' | 'complement' | 'accordee' | 'refusee' | 'retiree';
export interface LRequest { id: string; ref: string; type_id: string; company_id: string | null; association_id?: string | null; requester_profile: string | null; requester_name: string | null; details: string; status: LStatus;
  decision_note: string | null; number: string | null; valid_from: string | null; valid_until: string | null; decided_by_name: string | null; decided_at: string | null; created_at: string; updated_at: string }
interface LFile { id: string; message_id?: string | null; path: string; name: string; mime: string | null; size: number | null; uploaded_by_name: string | null; created_at: string }
interface LMessage { id: string; author_name: string | null; from_admin: boolean; body: string; created_at: string }

export const LIC_STATUS: Record<LStatus, { l: string; t: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  deposee: { l: 'Déposée', t: 'info' }, instruction: { l: 'En instruction', t: 'neutral' }, complement: { l: 'Complément demandé', t: 'warning' },
  accordee: { l: 'Accordée', t: 'success' }, refusee: { l: 'Refusée', t: 'danger' }, retiree: { l: 'Retirée', t: 'neutral' },
};
export const expired = (r: LRequest) => r.status === 'accordee' && !!r.valid_until && r.valid_until < new Date().toISOString().slice(0, 10);

type Upload = { path: string; name: string; mime: string; size: number };
async function uploadFiles(files: File[]): Promise<Upload[]> {
  const out: Upload[] = [];
  for (const f of files) {
    if (f.size > 10 * 1024 * 1024) throw new Error(`« ${f.name} » dépasse 10 Mo`);
    const safe = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-120) || 'fichier';
    const path = `${crypto.randomUUID()}/${safe}`;
    const up = await supabase.storage.from('licences').upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
    if (up.error) throw up.error;
    out.push({ path, name: f.name.slice(0, 160), mime: f.type, size: f.size });
  }
  return out;
}

function FilePicker({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  return (
    <div>
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2">
        <Paperclip className="h-4 w-4" /> Joindre des fichiers
        <input type="file" multiple className="sr-only" onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10)); e.target.value = ''; }} />
      </label>
      {files.length > 0 && <ul className="mt-2 space-y-1 text-sm">{files.map((f, i) => (
        <li key={i} className="flex items-center gap-2"><span className="flex-1 truncate">{f.name}</span>
          <button type="button" className="text-xs text-danger underline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>retirer</button></li>))}</ul>}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Liste : demandeur (entreprise, agent) et instructeur (licences.manage)
// -----------------------------------------------------------------------------
const TABS = ['mes', 'instruire', 'toutes', 'types'] as const;

export function LicencesPage() {
  const { can, profile } = useAuth();
  const manager = can({ any: ['licences.manage'] });
  const navigate = useNavigate();
  const [tab, setTab] = useTab(TABS, manager ? 'instruire' : 'mes');
  const [newReq, setNewReq] = useState(false);
  const [editType, setEditType] = useState<LType | 'new' | null>(null);
  const q = useQuery(async () => {
    const [t, r, c, a] = await Promise.all([supabase.from('licence_types').select('*').order('name'), supabase.from('licence_requests').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('companies').select('id, name'), supabase.from('associations').select('id, name')]);
    return { types: unwrap(t) as LType[], reqs: unwrap(r) as LRequest[], companies: [...(c.data ?? []), ...(a.error ? [] : a.data ?? [])] as { id: string; name: string }[] };
  }, []);
  const tabs = manager ? TABS : (['mes'] as const);
  return (
    <>
      <PageHeader eyebrow="Démarches" title="Licences et autorisations" subtitle="Demandes d’autorisation (débit de boissons, port d’arme, événement…), pièces jointes, échanges et décision."
        actions={<>{manager && <Button variant="secondary" onClick={() => setEditType('new')}><Plus /> Type de demande</Button>}<Button onClick={() => setNewReq(true)}><Send /> Nouvelle demande</Button></>} />
      <AsyncView state={q}>{(d) => {
        const type = (id: string) => d.types.find((t) => t.id === id);
        const co = (r: LRequest) => d.companies.find((c) => c.id === (r.association_id ?? r.company_id))?.name;
        const mine = d.reqs.filter((r) => r.requester_profile === profile?.id || (!manager && (r.company_id || r.association_id)));
        const todo = d.reqs.filter((r) => ['deposee', 'instruction'].includes(r.status));
        const rows = tab === 'mes' ? mine : tab === 'instruire' ? todo : d.reqs;
        return (
          <>
            {manager && <Tabs tabs={tabs} labels={{ mes: 'Mes demandes', instruire: 'À instruire', toutes: 'Toutes', types: 'Types de demande' }} value={tab} onChange={setTab} counts={{ instruire: todo.length }} />}
            {tab === 'types' ? (d.types.length === 0 ? <EmptyState title="Aucun type">Créez les types de demande proposés au public.</EmptyState> :
              <DataTable rows={d.types} rowKey={(t) => t.id} onRowClick={setEditType} columns={[
                { key: 'n', header: 'Type', value: (t) => t.name, render: (t) => <span className="font-medium">{t.name}</span> },
                { key: 'p', header: 'Pour', value: (t) => String(t.for_companies), render: (t) => [t.for_companies ? 'Entreprises' : 'Particuliers', t.for_associations && 'Associations'].filter(Boolean).join(' · ') },
                { key: 'v', header: 'Validité', value: (t) => t.validity_months ?? 0, render: (t) => (t.validity_months ? `${t.validity_months} mois` : 'Permanente') },
                { key: 'f', header: 'Frais', value: (t) => t.fee ?? 0, render: (t) => (t.fee ? formatEuro(t.fee) : '—') },
                { key: 'a', header: 'État', value: (t) => String(t.active), render: (t) => <Pill tone={t.active ? 'success' : 'neutral'}>{t.active ? 'Proposé' : 'Archivé'}</Pill> },
              ]} />) : (
              <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/autorisations/${r.id}`)} empty="Aucune demande" columns={[
                { key: 'ref', header: 'Réf.', value: (r) => r.ref, render: (r) => <span className="font-mono text-xs">{r.ref}</span> },
                { key: 't', header: 'Demande', value: (r) => type(r.type_id)?.name ?? '', render: (r) => <span className="font-medium">{type(r.type_id)?.name}</span> },
                { key: 'dem', header: 'Demandeur', value: (r) => co(r) ?? r.requester_name ?? '', render: (r) => <>{co(r) ?? r.requester_name}{co(r) && <span className="block text-xs text-muted">{r.requester_name}</span>}</> },
                { key: 'd', header: 'Déposée', value: (r) => r.created_at, render: (r) => formatDate(r.created_at) },
                { key: 's', header: 'Statut', value: (r) => r.status, render: (r) => <Pill tone={expired(r) ? 'neutral' : LIC_STATUS[r.status].t}>{expired(r) ? 'Expirée' : LIC_STATUS[r.status].l}</Pill> },
                { key: 'n', header: 'N° / validité', value: (r) => r.valid_until ?? '', render: (r) => (r.number ? <>{r.number}<span className="block text-xs text-muted">{r.valid_until ? `jusqu’au ${formatDate(r.valid_until)}` : 'permanente'}</span></> : '—') },
              ]} />)}
            {newReq && <RequestForm types={d.types.filter((t) => t.active)} onClose={() => setNewReq(false)} onDone={(id) => navigate(`/autorisations/${id}`)} />}
            {editType && <TypeForm t={editType === 'new' ? null : editType} onClose={() => setEditType(null)} onDone={async () => { setEditType(null); await q.reload(); }} />}
          </>);
      }}</AsyncView>
    </>
  );
}

export function RequestForm({ types, association, onClose, onDone }: { types: LType[]; association?: { id: string; name: string }; onClose: () => void; onDone: (id: string) => void }) {
  const { companies, associations } = useAuth();
  const toast = useToast();
  const myAssocs = associations.filter((a) => a.role !== 'membre' && a.status === 'active');
  const [v, setV] = useState({ type: '', company: companies[0]?.company_id ?? '', assoc: association?.id ?? '', details: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const shown = association ? types.filter((x) => x.for_associations) : types;
  const t = shown.find((x) => x.id === v.type);
  // Au nom d'une association : depuis sa fiche, ou choix explicite quand le type le permet.
  const asAssoc = !!t?.for_associations && (!!association || !!v.assoc);
  return (
    <Modal open size="lg" title={association ? `Nouvelle demande — ${association.name}` : 'Nouvelle demande'} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!t || !v.details.trim() || (asAssoc ? !v.assoc : t.for_companies && !v.company)} onClick={async () => {
        setBusy(true);
        try {
          const up = await uploadFiles(files);
          const id = unwrap(await supabase.rpc('licence_request_submit', { p_type: v.type, p_company: !asAssoc && t!.for_companies ? v.company : null, p_details: v.details, p_files: up, ...(asAssoc ? { p_association: v.assoc } : {}) })) as string;
          toast('success', 'Demande déposée'); onDone(id);
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}><Send /> Déposer la demande</Button></>}>
      <div className="space-y-3">
        {shown.length === 0 && <Alert tone="info">{association ? 'Aucun type de demande n’est ouvert aux associations pour le moment.' : 'Aucun type de demande n’est proposé pour le moment.'}</Alert>}
        <SelectField label="Type de demande" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}><option value="">—</option>{shown.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
        {t && <div className="rounded-lg bg-surface-2 p-3 text-sm">
          {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}
          {t.documents && <><p className="mt-2 font-medium">Pièces à fournir</p><p className="whitespace-pre-wrap text-muted">{t.documents}</p></>}
          <p className="mt-2 text-xs text-muted">{t.validity_months ? `Validité : ${t.validity_months} mois` : 'Autorisation permanente'}{t.fee ? ` · Frais : ${formatEuro(t.fee)}` : ''}</p>
        </div>}
        {t?.for_associations && !association && myAssocs.length > 0 && (
          <SelectField label="Au nom de l’association" value={v.assoc} onChange={(e) => setV({ ...v, assoc: e.target.value })}
            hint={t.for_companies ? 'Laissez vide pour une demande au nom de l’entreprise.' : undefined}>
            <option value="">{t.for_companies ? '— (entreprise)' : '—'}</option>{myAssocs.map((a) => <option key={a.association_id} value={a.association_id}>{a.name}</option>)}</SelectField>)}
        {t?.for_companies && !asAssoc && (companies.length === 0 ? <Alert tone="warning">Cette demande est réservée aux entreprises : votre compte n’est rattaché à aucune entreprise.</Alert> :
          <SelectField label="Entreprise" value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })}>{companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.name}</option>)}</SelectField>)}
        <TextArea label="Votre demande" rows={5} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} hint="Lieu, dates, motif, personnes concernées…" />
        <FilePicker files={files} setFiles={setFiles} />
      </div>
    </Modal>
  );
}

function TypeForm({ t, onClose, onDone }: { t: LType | null; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: t?.name ?? '', description: t?.description ?? '', documents: t?.documents ?? '', validity: t?.validity_months ? String(t.validity_months) : '', fee: t?.fee ? String(t.fee) : '', forCompanies: t?.for_companies ?? true, forAssociations: t?.for_associations ?? false, active: t?.active ?? true });
  return (
    <Modal open size="lg" title={t ? 'Modifier le type de demande' : 'Nouveau type de demande'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!v.name.trim()} onClick={async () => {
        try { unwrap(await supabase.rpc('licence_type_save', { p_id: t?.id ?? null, p_name: v.name, p_description: v.description, p_documents: v.documents, p_validity: v.validity ? Number(v.validity) : null,
          p_fee: v.fee ? Math.round(Number(v.fee)) : null, p_for_companies: v.forCompanies, p_active: v.active, p_for_associations: v.forAssociations })); await onDone(); } catch (e) { toast('danger', errorMessage(e)); }
      }}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Nom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Ex. Licence de débit de boissons" /></div>
        <div className="sm:col-span-2"><TextArea label="Description affichée au demandeur" rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></div>
        <div className="sm:col-span-2"><TextArea label="Pièces à fournir" rows={3} value={v.documents} onChange={(e) => setV({ ...v, documents: e.target.value })} /></div>
        <TextField label="Validité (mois)" type="number" min={1} max={120} value={v.validity} onChange={(e) => setV({ ...v, validity: e.target.value })} hint="Vide : permanente" />
        <TextField label="Frais (€)" type="number" min={0} value={v.fee} onChange={(e) => setV({ ...v, fee: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.forCompanies} onChange={(e) => setV({ ...v, forCompanies: e.target.checked })} /> Demande faite au nom d’une entreprise</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.forAssociations} onChange={(e) => setV({ ...v, forAssociations: e.target.checked })} /> Ouvert aux associations</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Proposé au public</label>
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Détail d'une demande
// -----------------------------------------------------------------------------
export function LicencePage() {
  const { id = '' } = useParams();
  const { can, profile } = useAuth();
  const manager = can({ any: ['licences.manage'] });
  const toast = useToast();
  const [msg, setMsg] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [decide, setDecide] = useState<LStatus | null>(null);
  const [note, setNote] = useState('');
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [print, setPrint] = useState(false);
  const q = useQuery(async () => {
    const r = unwrap(await supabase.from('licence_requests').select('*').eq('id', id).maybeSingle()) as LRequest | null;
    if (!r) return null;
    const [t, f, m, c] = await Promise.all([supabase.from('licence_types').select('*').eq('id', r.type_id).maybeSingle(), supabase.from('licence_files').select('*').eq('request_id', id).order('created_at'),
      supabase.from('licence_messages').select('*').eq('request_id', id).order('created_at'), r.association_id ? supabase.from('associations').select('name, code').eq('id', r.association_id).maybeSingle()
        : r.company_id ? supabase.from('companies').select('name, code').eq('id', r.company_id).maybeSingle() : Promise.resolve({ data: null })]);
    return { r, type: t.data as LType, files: (f.data ?? []) as LFile[], messages: (m.data ?? []) as LMessage[], company: c.data as { name: string; code: string } | null };
  }, [id]);
  async function open(f: LFile) {
    const { data, error } = await supabase.storage.from('licences').createSignedUrl(f.path, 300);
    if (error || !data) toast('danger', errorMessage(error)); else window.open(data.signedUrl, '_blank', 'noopener');
  }
  return (
    <AsyncView state={q}>{(d) => !d ? <EmptyState title="Demande introuvable" /> : (
      <>
        <PageHeader eyebrow={d.r.ref} title={d.type?.name ?? 'Demande'} subtitle={<><Link to="/autorisations" className="text-primary hover:underline">Licences et autorisations</Link> · déposée le {formatDate(d.r.created_at)} par {d.r.requester_name}{d.company ? ` pour ${d.company.name}` : ''}</>}
          actions={<>{d.r.status === 'accordee' && <Button variant="secondary" onClick={() => setPrint(true)}><Printer /> Autorisation</Button>}
            {d.r.requester_profile === profile?.id && ['deposee', 'instruction', 'complement'].includes(d.r.status) && <Button variant="ghost" onClick={async () => {
              if (!window.confirm('Retirer cette demande ?')) return;
              try { unwrap(await supabase.rpc('licence_withdraw', { p_id: id })); await q.reload(); } catch (e) { toast('danger', errorMessage(e)); } }}>Retirer ma demande</Button>}</>} />
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <Card title="Demande">
              <div className="mb-3 flex flex-wrap items-center gap-2"><Pill tone={expired(d.r) ? 'neutral' : LIC_STATUS[d.r.status].t}>{expired(d.r) ? 'Expirée' : LIC_STATUS[d.r.status].l}</Pill>
                {d.r.number && <span className="text-sm">N° <b>{d.r.number}</b> · {d.r.valid_until ? `du ${formatDate(d.r.valid_from)} au ${formatDate(d.r.valid_until)}` : `depuis le ${formatDate(d.r.valid_from)}`}</span>}</div>
              <p className="whitespace-pre-wrap text-sm">{d.r.details}</p>
              {d.r.decision_note && <Alert tone={d.r.status === 'refusee' ? 'danger' : d.r.status === 'complement' ? 'warning' : 'info'}>{d.r.decision_note}</Alert>}
            </Card>
            <Card title="Échanges">
              {d.messages.length === 0 ? <p className="text-sm text-muted">Aucun message.</p> : (
                <ul className="space-y-2">{d.messages.map((m) => (
                  <li key={m.id} className={`rounded-lg p-2 text-sm ${m.from_admin ? 'bg-primary-soft' : 'bg-surface-2'}`}>
                    <span className="text-xs text-muted">{m.author_name}{m.from_admin ? ' (Préfecture)' : ''} · {formatDateTime(m.created_at)}</span><p className="whitespace-pre-wrap">{m.body}</p>
                    {d.files.some((f) => f.message_id === m.id) && <ul className="mt-1.5 flex flex-wrap gap-1.5">{d.files.filter((f) => f.message_id === m.id).map((f) => (
                      <li key={f.id}><button type="button" className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-primary hover:underline" onClick={() => void open(f)}>
                        <Paperclip className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{f.name}</span></button></li>))}</ul>}</li>))}</ul>)}
              {!['refusee', 'retiree'].includes(d.r.status) && <div className="mt-3 space-y-2">
                <TextArea label="Votre message" rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} />
                <div className="flex flex-wrap items-start justify-between gap-2"><FilePicker files={files} setFiles={setFiles} />
                  <Button loading={busy} disabled={!msg.trim()} onClick={async () => {
                    setBusy(true);
                    try { const up = await uploadFiles(files); unwrap(await supabase.rpc('licence_message_add', { p_id: id, p_body: msg, p_files: up })); setMsg(''); setFiles([]); await q.reload(); }
                    catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
                  }}><Send /> Envoyer</Button></div>
              </div>}
            </Card>
          </div>
          <div className="space-y-6">
            <Card title="Pièces de la demande" icon={<Paperclip />}>
              {d.files.filter((f) => !f.message_id).length === 0 ? <p className="text-sm text-muted">Aucune pièce jointe à la demande initiale.</p> : (
                <ul className="space-y-1 text-sm">{d.files.filter((f) => !f.message_id).map((f) => (
                  <li key={f.id}><button type="button" className="text-left text-primary hover:underline" onClick={() => void open(f)}>{f.name}</button>
                    <span className="block text-xs text-muted">{f.uploaded_by_name} · {formatDate(f.created_at)}</span></li>))}</ul>)}
            </Card>
            {manager && <Card title="Décision" icon={<FileCheck2 />}>
              {['accordee', 'refusee', 'retiree'].includes(d.r.status) ? (
                <div className="space-y-2 text-sm"><p>Décidée le {formatDate(d.r.decided_at)} par {d.r.decided_by_name}.</p>
                  {d.r.status === 'accordee' && <Button size="sm" variant="danger" onClick={() => setDecide('retiree')}>Retirer l’autorisation</Button>}</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {d.r.status === 'deposee' && <Button size="sm" variant="secondary" onClick={() => setDecide('instruction')}>Mettre en instruction</Button>}
                  <Button size="sm" variant="secondary" onClick={() => setDecide('complement')}>Demander un complément</Button>
                  <Button size="sm" onClick={() => setDecide('accordee')}>Accorder</Button>
                  <Button size="sm" variant="danger" onClick={() => setDecide('refusee')}>Refuser</Button>
                </div>)}
              {decide && <div className="mt-3 space-y-2 rounded-lg bg-surface-2 p-3">
                <p className="text-sm font-medium">{LIC_STATUS[decide].l}</p>
                {decide === 'accordee' && <TextField label="Valable à partir du" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
                <TextArea label={['complement', 'refusee', 'retiree'].includes(decide) ? 'Motif (envoyé au demandeur)' : 'Message au demandeur (facultatif)'} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex gap-2"><Button variant="secondary" onClick={() => setDecide(null)}>Annuler</Button>
                  <Button onClick={async () => {
                    try { unwrap(await supabase.rpc('licence_decide', { p_id: id, p_status: decide, p_note: note || null, p_valid_from: decide === 'accordee' ? from : null })); setDecide(null); setNote(''); toast('success', 'Décision enregistrée'); await q.reload(); }
                    catch (e) { toast('danger', errorMessage(e)); }
                  }}>Confirmer</Button></div>
              </div>}
            </Card>}
          </div>
        </div>
        {print && <Modal open size="lg" title="Autorisation" onClose={() => setPrint(false)} footer={<Button onClick={() => window.print()}><Printer /> Imprimer / PDF</Button>}>
          <div className="print-area mx-auto max-w-xl space-y-4 rounded-lg border border-border bg-white p-8 text-center text-ink">
            <p className="text-xs uppercase tracking-widest text-muted">République française · Préfecture</p>
            <h2 className="text-2xl font-bold">{d.type?.name}</h2>
            <p className="font-mono">N° {d.r.number}</p>
            <p>délivrée à <b>{d.company ? `${d.company.name} (${d.company.code})` : d.r.requester_name}</b></p>
            <p className="text-sm">{d.r.valid_until ? `Valable du ${formatDate(d.r.valid_from)} au ${formatDate(d.r.valid_until)}` : `Valable à compter du ${formatDate(d.r.valid_from)}`}</p>
            <p className="whitespace-pre-wrap text-left text-sm text-muted">{d.r.details}</p>
            <p className="pt-6 text-right text-sm">Fait le {formatDate(d.r.decided_at)}<br />{d.r.decided_by_name}</p>
          </div>
        </Modal>}
      </>)}</AsyncView>
  );
}
