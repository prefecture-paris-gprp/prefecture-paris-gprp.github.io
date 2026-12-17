import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, Download, Pencil, Plus, Send, UserMinus, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { DataTable } from '@/components/ui/DataTable';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime, formatEuro, formatSiren } from '@/lib/format';
import { Kpi, Tabs, useTab } from '@/features/mgmt/ui';
import { Bulletins } from './Bulletins';
import { expired, LIC_STATUS, RequestForm, type LRequest, type LType } from '@/features/mgmt/LicencePages';
import {
  downloadCsv, entriesCsv, KIND_LIST, KINDS, membersCsv, roleCan, ROLES, signed, STATUS, toLocalInput, totals, weekStart,
  type AssocAccess, type AssocEntry, type AssocMember, type AssocRole, type Association, type EntryKind,
} from './api';

/** Téléphone en jeu : chiffres, espaces, + . - ( ), 3 chiffres au moins (même règle que le serveur). */
const PHONE_RE = /^(?=(?:\D*\d){3})\+?\d[\d .()-]{0,24}$/;

const TABS = ['synthese', 'operations', 'bulletins', 'membres', 'bureau', 'autorisations'] as const;
const LABELS = { synthese: 'Synthèse', operations: 'Opérations', bulletins: 'Bulletins hebdo', membres: 'Registre des membres', bureau: 'Bureau', autorisations: 'Autorisations' };

interface Data { a: Association; access: AssocAccess[]; members: AssocMember[]; entries: AssocEntry[]; licences: LRequest[]; types: LType[] }

/** Espace d'une association : bureau (selon son rôle) ou Préfecture (« associations.manage »). */
export function AssociationPage() {
  const { id = '' } = useParams();
  const { associations, can } = useAuth();
  const [tab, setTab] = useTab(TABS, 'synthese');
  const q = useQuery(async (): Promise<Data | null> => {
    const a = unwrap(await supabase.from('associations').select('*').eq('id', id).maybeSingle()) as Association | null;
    if (!a) return null;
    const [acc, m, e, l, t] = await Promise.all([
      supabase.from('association_access').select('*').eq('association_id', id).order('granted_at', { ascending: false }),
      supabase.from('association_members').select('*').eq('association_id', id).order('numero'),
      supabase.from('association_entries').select('*').eq('association_id', id).order('occurred_at', { ascending: false }).limit(5000),
      supabase.from('licence_requests').select('*').eq('association_id', id).order('created_at', { ascending: false }),
      supabase.from('licence_types').select('*').order('name'),
    ]);
    return { a, access: unwrap(acc) as AssocAccess[], members: unwrap(m) as AssocMember[], entries: unwrap(e) as AssocEntry[],
      licences: (l.data ?? []) as LRequest[], types: (t.data ?? []) as LType[] };
  }, [id]);
  const role = (associations.find((x) => x.association_id === id)?.role ?? null) as AssocRole | null;
  const manager = can({ any: ['associations.manage'] });
  return (
    <AsyncView state={q}>{(d) => !d ? <EmptyState title="Association introuvable">Elle n’existe pas ou vous n’y avez pas accès.</EmptyState> : (
      <Content d={d} role={role} manager={manager} tab={tab} setTab={setTab} reload={q.reload} />)}</AsyncView>
  );
}

function Content({ d, role, manager, tab, setTab, reload }: { d: Data; role: AssocRole | null; manager: boolean; tab: typeof TABS[number];
  setTab: (t: typeof TABS[number]) => void; reload: () => Promise<void> }) {
  const active = d.a.status === 'active';
  const can = (what: 'compta' | 'registre' | 'bureau') => active && roleCan(role, what);
  const [edit, setEdit] = useState(false);
  const pending = d.licences.filter((l) => ['deposee', 'instruction', 'complement'].includes(l.status)).length;
  return (
    <>
      <PageHeader eyebrow={`Association · ${d.a.code}`} title={d.a.name}
        subtitle={<>{manager && <><Link to="/associations" className="text-primary hover:underline">Associations</Link> · </>}
          {role ? `Votre rôle : ${ROLES[role]}` : 'Consultation Préfecture'}{d.a.siege ? ` · ${d.a.siege}` : ''}
          {d.a.rna && <span className="block font-mono text-xs">RNA {d.a.rna} · SIREN {formatSiren(d.a.siren)} · SIRET {formatSiren(d.a.siret)}</span>}</>}
        actions={<>{(can('bureau') || manager) && d.a.status !== 'dissoute' && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil /> Modifier</Button>}</>} />
      {d.a.status !== 'active' && <div className="mb-4"><Alert tone="warning" title={`Association ${STATUS[d.a.status].l.toLowerCase()}`}>
        {d.a.status_reason ?? ''} Aucune nouvelle écriture n’est possible ; tout reste consultable.</Alert></div>}
      <Tabs tabs={TABS} labels={LABELS} value={tab} onChange={setTab} counts={{ autorisations: pending }} />
      {tab === 'synthese' && <Synthese d={d} />}
      {tab === 'operations' && <Operations d={d} canWrite={can('compta')} reload={reload} />}
      {tab === 'bulletins' && <Bulletins a={d.a} version={d.entries.length + d.entries.filter((e) => e.cancelled_at).length} />}
      {tab === 'membres' && <Membres d={d} canWrite={can('registre')} reload={reload} />}
      {tab === 'bureau' && <Bureau d={d} canWrite={can('bureau') || (manager && d.a.status !== 'dissoute')} manager={manager} reload={reload} />}
      {tab === 'autorisations' && <Autorisations d={d} canWrite={active && !!role && role !== 'membre'} />}
      {edit && <EditForm a={d.a} onClose={() => setEdit(false)} onDone={async () => { setEdit(false); await reload(); }} />}
    </>
  );
}

// -----------------------------------------------------------------------------
function Synthese({ d }: { d: Data }) {
  const t = totals(d.entries);
  const ws = weekStart(new Date()).getTime();
  const tm = totals(d.entries.filter((e) => new Date(e.occurred_at).getTime() >= ws));
  const actifs = d.members.filter((m) => !m.left_at).length;
  const president = d.access.find((x) => !x.revoked_at && x.role === 'president');
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Solde" value={formatEuro(t.solde)} tone={t.solde < 0 ? 'danger' : 'default'} hint={`${t.nombre} opération${t.nombre > 1 ? 's' : ''}`} />
        <Kpi label="Entrées" value={formatEuro(t.entrees)} tone="success" hint={`cette semaine : ${formatEuro(tm.entrees)}`} />
        <Kpi label="Dépenses" value={formatEuro(t.depenses)} hint={`cette semaine : ${formatEuro(tm.depenses)}`} />
        <Kpi label="Membres actifs" value={actifs} hint={`${d.members.length} inscrit${d.members.length > 1 ? 's' : ''} au registre`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Répartition">
          <ul className="divide-y divide-border text-sm">{KIND_LIST.map((k) => (
            <li key={k} className="flex justify-between py-1.5"><span>{KINDS[k].l}s</span>
              <span className={`tabular font-medium ${KINDS[k].entree ? '' : 'text-danger'}`}>{KINDS[k].entree ? '' : '−'}{formatEuro(t.parType[k])}</span></li>))}</ul>
          {t.annulees > 0 && <p className="mt-2 text-xs text-muted">{t.annulees} opération{t.annulees > 1 ? 's' : ''} annulée{t.annulees > 1 ? 's' : ''}, non comptée{t.annulees > 1 ? 's' : ''}.</p>}
        </Card>
        <Card title="Fiche">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Statut</dt><dd><Badge tone={STATUS[d.a.status].t}>{STATUS[d.a.status].l}</Badge></dd>
            <dt className="text-muted">Président(e)</dt><dd>{president?.rp_name ?? '—'}</dd>
            <dt className="text-muted">Siège</dt><dd>{d.a.siege ?? '—'}</dd>
            <dt className="text-muted">Créée le</dt><dd>{formatDate(d.a.created_at)}</dd>
            {d.a.objet && <><dt className="text-muted">Objet</dt><dd className="whitespace-pre-wrap">{d.a.objet}</dd></>}
          </dl>
        </Card>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
function Operations({ d, canWrite, reload }: { d: Data; canWrite: boolean; reload: () => Promise<void> }) {
  const [kind, setKind] = useState<EntryKind | ''>('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [add, setAdd] = useState(false);
  const [open, setOpen] = useState<AssocEntry | null>(null);
  const rows = d.entries.filter((e) => (!kind || e.kind === kind) && (showCancelled || !e.cancelled_at));
  const t = totals(rows);
  return (
    <Card title="Journal des opérations" description="Chaque opération porte sa date et son heure, et l’horodatage de son enregistrement. Elle ne se modifie pas : une erreur s’annule, avec un motif."
      actions={<div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => downloadCsv(`${d.a.code}-operations.csv`, entriesCsv(rows))}><Download /> Exporter</Button>
        {canWrite && <Button onClick={() => setAdd(true)}><Plus /> Nouvelle opération</Button>}</div>}>
      <DataTable rows={rows} rowKey={(e) => e.id} onRowClick={setOpen} empty="Aucune opération" rowClassName={(e) => (e.cancelled_at ? 'opacity-50 line-through' : '')}
        toolbar={<>
          <select aria-label="Type" className="field-input w-auto" value={kind} onChange={(e) => setKind(e.target.value as EntryKind | '')}>
            <option value="">Tous les types</option>{KIND_LIST.map((k) => <option key={k} value={k}>{KINDS[k].l}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Annulées</label>
        </>}
        columns={[
          { key: 'd', header: 'Date et heure', value: (e) => e.occurred_at, render: (e) => <span className="whitespace-nowrap">{formatDateTime(e.occurred_at)}</span> },
          { key: 'm', header: 'Montant', value: (e) => signed(e), className: 'text-right', render: (e) => <span className={`tabular whitespace-nowrap font-medium ${KINDS[e.kind].entree ? 'text-success' : 'text-danger'}`}>{KINDS[e.kind].entree ? '+' : '−'}{formatEuro(e.amount)}</span> },
          { key: 'k', header: 'Type', value: (e) => e.kind, render: (e) => <Badge tone={e.cancelled_at ? 'neutral' : KINDS[e.kind].t}>{e.cancelled_at ? 'Annulée' : KINDS[e.kind].l}</Badge> },
          { key: 'l', header: 'Libellé', value: (e) => `${e.label} ${e.counterparty ?? ''}`, render: (e) => <>{e.label}{e.counterparty && <span className="block text-xs text-muted">{e.counterparty}</span>}</> },
          { key: 'r', header: 'Enregistrée', value: (e) => e.created_at, render: (e) => <span className="text-xs text-muted">{formatDateTime(e.created_at)}<span className="block">{e.created_by_name} · {e.ref}</span></span> },
        ]} />
      <p className="mt-3 text-sm">Total affiché : entrées <b>{formatEuro(t.entrees)}</b> · dépenses <b>{formatEuro(t.depenses)}</b> · solde <b>{formatEuro(t.solde)}</b></p>
      {add && <EntryForm d={d} onClose={() => setAdd(false)} onDone={async () => { await reload(); }} />}
      {open && <EntryDetail e={open} member={d.members.find((m) => m.id === open.member_id)} canWrite={canWrite} onClose={() => setOpen(null)} onDone={async () => { setOpen(null); await reload(); }} />}
    </Card>
  );
}

function EntryForm({ d, onClose, onDone }: { d: Data; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const blank = () => ({ kind: 'cotisation' as EntryKind, amount: '', at: toLocalInput(new Date()), label: '', counterparty: '', phone: '', member: '', note: '' });
  const [v, setV] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const amount = Number(v.amount.replace(/[\s\u202f]/g, '').replace(',', '.'));
  const actifs = d.members.filter((m) => !m.left_at);
  const future = !!v.at && new Date(v.at).getTime() > Date.now() + 5 * 60_000;
  const closed = !!v.at && new Date(v.at).getTime() < weekStart(new Date()).getTime();
  const fullName = /\S+\s+\S+/.test(v.counterparty.trim());
  const phoneOk = !v.phone.trim() || PHONE_RE.test(v.phone.trim());
  const ok = Number.isInteger(amount) && amount > 0 && !!v.at && !future && !closed && v.label.trim() && phoneOk
    && (!!v.member || (fullName && !!v.phone.trim()));
  const save = async (again: boolean) => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc('association_entry_add', { p_assoc: d.a.id, p_kind: v.kind, p_amount: amount, p_occurred_at: new Date(v.at).toISOString(),
        p_label: v.label, p_counterparty: v.member ? null : v.counterparty || null, p_member: v.member || null, p_note: v.note || null,
        p_counterparty_phone: v.member ? null : v.phone || null }));
      toast('success', `${KINDS[v.kind].l} enregistrée`); await onDone();
      if (again) { setV({ ...blank(), kind: v.kind, label: v.label }); setCount((c) => c + 1); } else onClose();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open size="lg" title="Nouvelle opération" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Fermer</Button>
      <Button variant="secondary" disabled={!ok || busy} onClick={() => void save(true)}>Enregistrer + autre</Button>
      <Button loading={busy} disabled={!ok} onClick={() => void save(false)}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {count > 0 && <div className="sm:col-span-2"><Alert tone="success">{count} opération{count > 1 ? 's' : ''} enregistrée{count > 1 ? 's' : ''}.</Alert></div>}
        <SelectField label="Type" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as EntryKind })}>
          {KIND_LIST.map((k) => <option key={k} value={k}>{KINDS[k].l} ({KINDS[k].entree ? 'entrée' : 'sortie'})</option>)}</SelectField>
        <TextField label="Montant (€)" required inputMode="numeric" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })}
          error={v.amount && !(Number.isInteger(amount) && amount > 0) ? 'Montant entier positif' : null} />
        <TextField label="Date et heure de l’opération" required type="datetime-local" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })}
          min={toLocalInput(weekStart(new Date()))}
          error={future ? 'Pas de date future' : closed ? 'Semaine close : seules les opérations de la semaine en cours (depuis lundi 00 h) se saisissent' : null}
          hint="Semaine en cours uniquement. L’heure d’enregistrement est en plus horodatée automatiquement." />
        <TextField label="Libellé" required value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })}
          placeholder={v.kind === 'cotisation' ? 'Cotisation annuelle' : v.kind === 'depense' ? 'Achat de matériel' : 'Don pour…'} />
        <div className="sm:col-span-2"><SelectField label={v.kind === 'depense' ? 'Bénéficiaire' : v.kind === 'cotisation' ? 'Membre' : 'Donateur / payeur'} value={v.member}
          onChange={(e) => setV({ ...v, member: e.target.value })}>
          <option value="">Personne non inscrite au registre</option>{actifs.map((m) => <option key={m.id} value={m.id}>N° {m.numero} — {m.nom}</option>)}</SelectField></div>
        {!v.member && (<>
          <TextField label="Nom et prénom" required value={v.counterparty} maxLength={120} placeholder="Prénom NOM"
            onChange={(e) => setV({ ...v, counterparty: e.target.value })} error={v.counterparty.trim() && !fullName ? 'Nom et prénom attendus' : null}
            hint="Obligatoire pour une personne non inscrite au registre." />
          <TextField label="Numéro de téléphone" required type="tel" inputMode="tel" value={v.phone} maxLength={25} placeholder="555-0123"
            onChange={(e) => setV({ ...v, phone: e.target.value })} error={phoneOk ? null : 'Numéro invalide'} />
        </>)}
        <div className="sm:col-span-2"><TextArea label="Note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} hint="Justificatif, numéro de facture…" /></div>
      </div>
    </Modal>
  );
}

function EntryDetail({ e, member, canWrite, onClose, onDone }: { e: AssocEntry; member?: AssocMember; canWrite: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [cancel, setCancel] = useState(false);
  return (
    <Modal open title={`${KINDS[e.kind].l} — ${e.ref}`} onClose={onClose} footer={<>
      {canWrite && !e.cancelled_at && <Button variant="danger" onClick={() => setCancel(true)}><Ban /> Annuler l’opération</Button>}
      <Button onClick={onClose}>Fermer</Button></>}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">Montant</dt><dd className="font-semibold">{KINDS[e.kind].entree ? '+' : '−'}{formatEuro(e.amount)}</dd>
        <dt className="text-muted">Date et heure</dt><dd>{formatDateTime(e.occurred_at)}</dd>
        <dt className="text-muted">Libellé</dt><dd>{e.label}</dd>
        {e.counterparty && <><dt className="text-muted">Tiers</dt><dd>{e.counterparty}</dd></>}
        {e.counterparty_phone && <><dt className="text-muted">Téléphone</dt><dd>{e.counterparty_phone}</dd></>}
        {member && <><dt className="text-muted">Membre</dt><dd>N° {member.numero} — {member.nom}</dd></>}
        {e.note && <><dt className="text-muted">Note</dt><dd className="whitespace-pre-wrap">{e.note}</dd></>}
        <dt className="text-muted">Enregistrée</dt><dd>le {formatDateTime(e.created_at)} par {e.created_by_name ?? '—'}</dd>
        {e.cancelled_at && <><dt className="text-muted">Annulée</dt><dd className="text-danger">le {formatDateTime(e.cancelled_at)} par {e.cancelled_by_name} — {e.cancel_reason}</dd></>}
      </dl>
      {cancel && <ConfirmDialog open title="Annuler l’opération" tone="danger" reason="required" confirmLabel="Annuler l’opération"
        message="L’opération reste au journal, barrée, avec le motif ; elle n’est plus comptée dans les totaux." onClose={() => setCancel(false)}
        onConfirm={async (r) => { unwrap(await supabase.rpc('association_entry_cancel', { p_id: e.id, p_reason: r.trim() })); toast('success', 'Opération annulée'); await onDone(); }} />}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
function Membres({ d, canWrite, reload }: { d: Data; canWrite: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [former, setFormer] = useState(false);
  const [form, setForm] = useState<AssocMember | 'new' | null>(null);
  const [leave, setLeave] = useState<AssocMember | null>(null);
  const [leftAt, setLeftAt] = useState(toLocalInput(new Date()));
  const rows = d.members.filter((m) => former || !m.left_at);
  const cotis = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of d.entries) if (e.kind === 'cotisation' && e.member_id && !e.cancelled_at) map.set(e.member_id, (map.get(e.member_id) ?? 0) + e.amount);
    return map;
  }, [d.entries]);
  return (
    <Card title="Registre des membres" description="Numérotation continue ; une sortie est enregistrée avec sa date et son motif, la fiche reste au registre."
      actions={<div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => downloadCsv(`${d.a.code}-membres.csv`, membersCsv(d.members))}><Download /> Exporter</Button>
        {canWrite && <Button onClick={() => setForm('new')}><UserPlus /> Inscrire un membre</Button>}</div>}>
      <DataTable rows={rows} rowKey={(m) => m.id} empty="Aucun membre inscrit" onRowClick={canWrite ? (m) => !m.left_at && setForm(m) : undefined}
        rowClassName={(m) => (m.left_at ? 'opacity-60' : '')}
        toolbar={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={former} onChange={(e) => setFormer(e.target.checked)} /> Anciens membres</label>}
        columns={[
          { key: 'n', header: 'N°', value: (m) => m.numero, render: (m) => m.numero, className: 'text-right' },
          { key: 'nom', header: 'Nom', value: (m) => m.nom, render: (m) => <><span className="font-medium">{m.nom}</span><span className="block text-xs text-muted">{m.qualite}{m.phone ? ` · ${m.phone}` : ''}</span></> },
          { key: 'j', header: 'Adhésion', value: (m) => m.joined_at, render: (m) => formatDateTime(m.joined_at) },
          { key: 'c', header: 'Cotisations', value: (m) => cotis.get(m.id) ?? 0, render: (m) => formatEuro(cotis.get(m.id) ?? 0), className: 'text-right' },
          { key: 's', header: 'Sortie', value: (m) => m.left_at ?? '', render: (m) => m.left_at ? <span className="text-xs">{formatDateTime(m.left_at)}<span className="block text-muted">{m.left_reason}</span></span>
            : canWrite ? <Button size="sm" variant="ghost" onClick={(ev) => { ev.stopPropagation(); setLeftAt(toLocalInput(new Date())); setLeave(m); }}><UserMinus /> Sortie</Button> : '—' },
        ]} />
      {form && <MemberForm assoc={d.a.id} m={form === 'new' ? null : form} onClose={() => setForm(null)} onDone={async () => { setForm(null); await reload(); }} />}
      {leave && <ConfirmDialog open title={`Sortie de ${leave.nom}`} reason="required" confirmLabel="Enregistrer la sortie"
        message={<div className="space-y-2"><p>La fiche reste au registre avec la date et le motif de sortie.</p>
          <TextField label="Date et heure de sortie" type="datetime-local" value={leftAt} onChange={(e) => setLeftAt(e.target.value)} /></div>}
        onClose={() => setLeave(null)} onConfirm={async (r) => {
          unwrap(await supabase.rpc('association_member_leave', { p_id: leave.id, p_left_at: new Date(leftAt).toISOString(), p_reason: r.trim() }));
          toast('success', 'Sortie enregistrée'); await reload();
        }} />}
    </Card>
  );
}

function MemberForm({ assoc, m, onClose, onDone }: { assoc: string; m: AssocMember | null; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ nom: m?.nom ?? '', phone: m?.phone ?? '', discord: m?.discord_id ?? '', qualite: m?.qualite ?? 'Membre', at: toLocalInput(m ? new Date(m.joined_at) : new Date()), note: m?.note ?? '' });
  const phoneOk = PHONE_RE.test(v.phone.trim());
  const [busy, setBusy] = useState(false);
  const discordOk = !v.discord.trim() || /^\d{5,25}$/.test(v.discord.trim());
  return (
    <Modal open title={m ? `Membre N° ${m.numero}` : 'Inscrire un membre'} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!v.nom.trim() || !v.at || !discordOk || !phoneOk} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('association_member_save', { p_id: m?.id ?? null, p_assoc: assoc, p_nom: v.nom, p_discord: v.discord.trim() || null,
            p_qualite: v.qualite, p_joined_at: new Date(v.at).toISOString(), p_note: v.note || null, p_phone: v.phone.trim() }));
          toast('success', m ? 'Fiche mise à jour' : 'Membre inscrit'); await onDone();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom RP" required value={v.nom} onChange={(e) => setV({ ...v, nom: e.target.value })} />
        <TextField label="Numéro de téléphone" required type="tel" inputMode="tel" maxLength={25} placeholder="555-0123" value={v.phone}
          onChange={(e) => setV({ ...v, phone: e.target.value })} error={v.phone.trim() && !phoneOk ? 'Numéro invalide' : null} />
        <TextField label="Qualité" value={v.qualite} onChange={(e) => setV({ ...v, qualite: e.target.value })} list="assoc-qualites" />
        <datalist id="assoc-qualites"><option value="Membre" /><option value="Membre actif" /><option value="Membre bienfaiteur" /><option value="Membre d’honneur" /><option value="Membre du bureau" /><option value="Bénévole" /></datalist>
        <TextField label="Date et heure d’adhésion" type="datetime-local" required value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} />
        <TextField label="Identifiant Discord (facultatif)" inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value })} error={discordOk ? null : 'Identifiant numérique attendu'} />
        <div className="sm:col-span-2"><TextArea label="Note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></div>
        {m && <p className="text-xs text-muted sm:col-span-2">Inscrit le {formatDateTime(m.created_at)} par {m.created_by_name ?? '—'}{m.updated_by_name ? ` · modifié le ${formatDateTime(m.updated_at)} par ${m.updated_by_name}` : ''}</p>}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
function Bureau({ d, canWrite, manager, reload }: { d: Data; canWrite: boolean; manager: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [grant, setGrant] = useState(false);
  const [revoke, setRevoke] = useState<AssocAccess | null>(null);
  const [status, setStatus] = useState<'active' | 'suspendue' | 'dissoute' | null>(null);
  const actifs = d.access.filter((x) => !x.revoked_at);
  const anciens = d.access.filter((x) => x.revoked_at);
  return (
    <div className="space-y-6">
      <Card title="Bureau et accès" description="Les personnes listées accèdent à l’espace de l’association avec leur compte Discord."
        actions={canWrite && <Button onClick={() => setGrant(true)}><UserPlus /> Ajouter</Button>}>
        {actifs.length === 0 ? <p className="text-sm text-muted">Aucun accès.</p> : (
          <ul className="divide-y divide-border text-sm">{actifs.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><span className="font-medium">{x.rp_name}</span><span className="block text-xs text-muted">{ROLES[x.role]} · depuis le {formatDate(x.granted_at)}{x.granted_by_name ? ` (${x.granted_by_name})` : ''}</span></span>
              {canWrite && (x.role !== 'president' || manager) && <Button size="sm" variant="ghost" onClick={() => setRevoke(x)}>Retirer</Button>}
            </li>))}</ul>)}
        <p className="mt-3 text-xs text-muted">Président(e) : tout ; trésorier(ère) : opérations ; secrétaire : registre des membres ; membre du bureau : lecture. Le président est désigné par la Préfecture.</p>
      </Card>
      {anciens.length > 0 && <Card title="Historique">
        <ul className="space-y-1 text-sm text-muted">{anciens.map((x) => (
          <li key={x.id}>{x.rp_name} — {ROLES[x.role]} du {formatDate(x.granted_at)} au {formatDate(x.revoked_at)}{x.revoke_reason ? ` (${x.revoke_reason})` : ''}</li>))}</ul>
      </Card>}
      {manager && d.a.status !== 'dissoute' && <Card title="Statut (Préfecture)">
        <div className="flex flex-wrap gap-2">
          {d.a.status === 'suspendue' ? <Button variant="secondary" onClick={() => setStatus('active')}>Réactiver</Button>
            : <Button variant="secondary" onClick={() => setStatus('suspendue')}>Suspendre</Button>}
          <Button variant="danger" onClick={() => setStatus('dissoute')}>Dissoudre</Button>
        </div>
      </Card>}
      {grant && <GrantForm assoc={d.a.id} manager={manager} onClose={() => setGrant(false)} onDone={async () => { setGrant(false); await reload(); }} />}
      {revoke && <ConfirmDialog open title={`Retirer l’accès de ${revoke.rp_name}`} tone="danger" reason="required" confirmLabel="Retirer"
        message="La personne n’accède plus à l’espace de l’association. L’historique est conservé." onClose={() => setRevoke(null)}
        onConfirm={async (r) => { unwrap(await supabase.rpc('association_access_revoke', { p_id: revoke.id, p_reason: r.trim() })); toast('success', 'Accès retiré'); await reload(); }} />}
      {status && <ConfirmDialog open title={status === 'active' ? 'Réactiver l’association' : status === 'suspendue' ? 'Suspendre l’association' : 'Dissoudre l’association'}
        tone={status === 'active' ? 'primary' : 'danger'} reason={status === 'active' ? 'optional' : 'required'} confirmLabel="Confirmer"
        message={status === 'dissoute' ? 'Définitif : plus aucune écriture, l’association disparaît du menu de son bureau ; registres et comptes restent consultables par la Préfecture.'
          : status === 'suspendue' ? 'Le bureau garde la consultation mais ne peut plus rien enregistrer.' : 'Le bureau peut de nouveau enregistrer.'}
        onClose={() => setStatus(null)} onConfirm={async (r) => {
          unwrap(await supabase.rpc('association_set_status', { p_id: d.a.id, p_status: status, p_reason: r.trim() || null })); toast('success', 'Statut mis à jour'); await reload();
        }} />}
    </div>
  );
}

function GrantForm({ assoc, manager, onClose, onDone }: { assoc: string; manager: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ discord: '', name: '', role: 'tresorier' as AssocRole });
  const [busy, setBusy] = useState(false);
  const discordOk = /^\d{5,25}$/.test(v.discord.trim());
  return (
    <Modal open title="Ajouter au bureau" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!discordOk || !v.name.trim()} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('association_access_grant', { p_assoc: assoc, p_discord: v.discord.trim(), p_name: v.name, p_role: v.role })); toast('success', 'Accès donné'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}>Ajouter</Button></>}>
      <div className="space-y-3">
        <TextField label="Identifiant Discord" required inputMode="numeric" value={v.discord} onChange={(e) => setV({ ...v, discord: e.target.value })}
          error={v.discord && !discordOk ? 'Identifiant numérique attendu (pas le pseudonyme)' : null} hint="Paramètres Discord → Avancés → Mode développeur, puis clic droit sur le profil → Copier l’identifiant." />
        <TextField label="Nom RP" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <SelectField label="Rôle" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value as AssocRole })}>
          {(Object.keys(ROLES) as AssocRole[]).filter((r) => manager || r !== 'president').map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</SelectField>
        {v.role === 'president' && <Alert tone="warning">Le président actuel sera remplacé.</Alert>}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
function Autorisations({ d, canWrite }: { d: Data; canWrite: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const type = (id: string) => d.types.find((t) => t.id === id)?.name ?? '';
  const offered = d.types.filter((t) => t.active && t.for_associations);
  return (
    <Card title="Licences et autorisations" description="Demandes déposées au nom de l’association et instruites par la Préfecture."
      actions={canWrite && <Button onClick={() => setOpen(true)} disabled={offered.length === 0}><Send /> Nouvelle demande</Button>}>
      {canWrite && offered.length === 0 && <div className="mb-3"><Alert tone="info">Aucun type de demande n’est encore ouvert aux associations.</Alert></div>}
      <DataTable rows={d.licences} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/autorisations/${r.id}`)} empty="Aucune demande" columns={[
        { key: 'ref', header: 'Réf.', value: (r) => r.ref, render: (r) => <span className="font-mono text-xs">{r.ref}</span> },
        { key: 't', header: 'Demande', value: (r) => type(r.type_id), render: (r) => <span className="font-medium">{type(r.type_id)}</span> },
        { key: 'd', header: 'Déposée', value: (r) => r.created_at, render: (r) => <>{formatDate(r.created_at)}<span className="block text-xs text-muted">{r.requester_name}</span></> },
        { key: 's', header: 'Statut', value: (r) => r.status, render: (r) => <Badge tone={expired(r) ? 'neutral' : LIC_STATUS[r.status].t}>{expired(r) ? 'Expirée' : LIC_STATUS[r.status].l}</Badge> },
        { key: 'n', header: 'N° / validité', value: (r) => r.valid_until ?? '', render: (r) => (r.number ? <>{r.number}<span className="block text-xs text-muted">{r.valid_until ? `jusqu’au ${formatDate(r.valid_until)}` : 'permanente'}</span></> : '—') },
      ]} />
      {open && <RequestForm types={offered} association={{ id: d.a.id, name: d.a.name }} onClose={() => setOpen(false)} onDone={(id) => navigate(`/autorisations/${id}`)} />}
    </Card>
  );
}

// -----------------------------------------------------------------------------
function EditForm({ a, onClose, onDone }: { a: Association; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: a.name, objet: a.objet ?? '', siege: a.siege ?? '' });
  return (
    <Modal open size="lg" title="Modifier l’association" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!v.name.trim()} onClick={async () => {
        try { unwrap(await supabase.rpc('association_update', { p_id: a.id, p_name: v.name, p_objet: v.objet, p_siege: v.siege })); toast('success', 'Fiche mise à jour'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); }
      }}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <TextField label="Nom" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <TextArea label="Objet" rows={4} value={v.objet} onChange={(e) => setV({ ...v, objet: e.target.value })} />
        <TextField label="Siège" value={v.siege} onChange={(e) => setV({ ...v, siege: e.target.value })} />
      </div>
    </Modal>
  );
}
