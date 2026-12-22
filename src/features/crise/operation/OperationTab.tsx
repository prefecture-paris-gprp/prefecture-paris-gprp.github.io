// Onglet « Opération » d'un dispositif de type OPERATION : chiffres clés,
// saisie des résultats en direct, cibles et bilan (PNG / PDF).
import { useEffect, useState } from 'react';
import { Crosshair, Download, FileDown, ListChecks, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { Dispositif } from '../api';
import { CIBLE_KINDS, CIBLE_STATUS, formatQty, kindInfo, OP_KINDS, type CibleKind, type CibleStatus, type OpBilan, type OpCible, type OpFait, type OpKind } from './model';

interface Props {
  d: Dispositif;
  /** Service qui agit (onglet d'un service engagé) ; null = Préfecture. */
  account: string | null;
  /** Préfecture : gestion des cibles (crise.manage, opération non clôturée). */
  manage: boolean;
  /** Peut saisir des résultats (opération en cours). */
  canAct: boolean;
  services: { account_id: string; account_name: string }[];
}

async function loadOperation(id: string) {
  const [c, f, b] = await Promise.all([
    supabase.from('crise_op_cibles').select('*').eq('dispositif_id', id).is('removed_at', null).order('created_at'),
    supabase.from('crise_op_faits').select('*').eq('dispositif_id', id).order('at', { ascending: false }).limit(500),
    supabase.rpc('crise_op_bilan', { p_dispositif: id }),
  ]);
  return { cibles: unwrap(c) as OpCible[], faits: unwrap(f) as OpFait[], bilan: unwrap(b) as OpBilan };
}

export function OperationTab({ d, account, manage, canAct, services }: Props) {
  const q = useQuery(() => loadOperation(d.id), [d.id]);
  useEffect(() => {
    const ch = supabase.channel(`op-${d.id}-${crypto.randomUUID()}`);
    for (const table of ['crise_op_cibles', 'crise_op_faits']) ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `dispositif_id=eq.${d.id}` }, () => void q.reload());
    ch.subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const svcName = (id: string | null) => (id ? services.find((s) => s.account_id === id)?.account_name ?? 'Service' : 'Préfecture');
  return (
    <AsyncView state={q}>{(data) => (
      <div className="space-y-5" data-testid="operation-tab">
        <BilanCard d={d} bilan={data.bilan} />
        {canAct && <FaitForm d={d} account={account} cibles={data.cibles} onDone={() => void q.reload()} />}
        <CiblesCard d={d} account={account} manage={manage} canAct={canAct} cibles={data.cibles} services={services} svcName={svcName} reload={() => void q.reload()} />
        <FaitsCard faits={data.faits} cibles={data.cibles} account={account} manage={manage} canAct={canAct} svcName={svcName} reload={() => void q.reload()} />
      </div>)}
    </AsyncView>
  );
}

function BilanCard({ d, bilan }: { d: Dispositif; bilan: OpBilan }) {
  const toast = useToast();
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);
  const shown = OP_KINDS.filter((k) => (bilan.totaux[k.kind] ?? 0) > 0);
  const traitees = bilan.cibles_total - (bilan.cibles.a_traiter ?? 0) - (bilan.cibles.en_cours ?? 0);
  const exportAs = async (kind: 'png' | 'pdf') => {
    setBusy(kind);
    try {
      const [{ bilanSvg, bilanFileName }, x] = await Promise.all([import('./bilanDoc'), import('@/lib/svgExport')]);
      const png = await x.svgToPng(bilanSvg(d, bilan), 2);
      if (kind === 'png') x.downloadBytes(png, bilanFileName(d.ref, 'png'), 'image/png');
      else x.downloadBytes(await x.pngToPdf(png, `Bilan d’opération ${d.ref}`), bilanFileName(d.ref, 'pdf'), 'application/pdf');
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <Card title="Bilan en direct" icon={<ListChecks />}
      description={`${bilan.resultats} résultat(s) saisi(s) · cibles traitées : ${traitees} sur ${bilan.cibles_total}`}
      actions={<div className="flex gap-2">
        <Button size="sm" variant="secondary" loading={busy === 'png'} onClick={() => void exportAs('png')}><Download /> PNG</Button>
        <Button size="sm" variant="secondary" loading={busy === 'pdf'} onClick={() => void exportAs('pdf')}><FileDown /> PDF</Button></div>}>
      {shown.length === 0 ? <p className="text-sm text-muted">Aucun résultat pour l’instant. Les services engagés saisissent leurs résultats en direct.</p> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {shown.map((k) => (
            <div key={k.kind} className="rounded-lg border border-border bg-surface p-3">
              <p className="text-xl font-bold">{formatQty(k.kind, Number(bilan.totaux[k.kind]))}</p>
              <p className="text-xs text-muted">{k.label}</p>
            </div>))}
        </div>)}
    </Card>
  );
}

function FaitForm({ d, account, cibles, onDone }: { d: Dispositif; account: string | null; cibles: OpCible[]; onDone: () => void }) {
  const toast = useToast();
  const empty = { kind: 'interpellation' as OpKind, quantity: '1', cible_id: '', location: '', note: '' };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const info = kindInfo(f.kind);
  const submit = async () => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc('crise_op_fait_add', { p_dispositif: d.id, p_account: account, p: f }));
      toast('success', `${info.label} : ${formatQty(f.kind, Number(f.quantity.replace(',', '.')) || 1)} enregistré`);
      setF({ ...empty, kind: f.kind }); onDone();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Saisir un résultat" icon={<Plus />} description="Chaque résultat s’ajoute aussitôt au bilan et au journal de l’opération.">
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField label="Résultat" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as OpKind })}>
          {(['Personnes', 'Contrôles', 'Saisies', 'Mesures'] as const).map((g) => <optgroup key={g} label={g}>
            {OP_KINDS.filter((k) => k.group === g).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</optgroup>)}
        </SelectField>
        <TextField label={`Quantité${info.unit ? ` (${info.unit})` : ''}`} inputMode="decimal" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
        <SelectField label="Cible (facultatif)" value={f.cible_id} onChange={(e) => setF({ ...f, cible_id: e.target.value })}>
          <option value="">—</option>{cibles.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </SelectField>
        <TextField label="Lieu" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Hall B, parking…" />
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><TextField label={f.kind === 'autre' || f.kind === 'saisie_autre' ? 'Précisions (obligatoire)' : 'Précisions'} value={f.note}
          onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Nature, identité, durée de fermeture…" /></div>
        <Button loading={busy} onClick={() => void submit()}><Plus /> Enregistrer</Button>
      </div>
    </Card>
  );
}

function CiblesCard({ d, account, manage, canAct, cibles, services, svcName, reload }: {
  d: Dispositif; account: string | null; manage: boolean; canAct: boolean; cibles: OpCible[]; services: Props['services']; svcName: (id: string | null) => string; reload: () => void;
}) {
  const toast = useToast();
  const [edit, setEdit] = useState<OpCible | 'new' | null>(null);
  const [status, setStatus] = useState<OpCible | null>(null);
  const canStatus = manage || canAct;
  const remove = async (c: OpCible) => {
    const reason = window.prompt(`Retirer la cible « ${c.label} » ? Motif :`);
    if (reason === null) return;
    try { unwrap(await supabase.rpc('crise_op_cible_remove', { p_id: c.id, p_reason: reason })); reload(); } catch (e) { toast('danger', errorMessage(e)); }
  };
  return (
    <Card title="Cibles" icon={<Crosshair />} description="Personnes, commerces et lieux visés par l’opération."
      actions={manage && <Button size="sm" onClick={() => setEdit('new')}><Plus /> Ajouter une cible</Button>}>
      {cibles.length === 0 ? <p className="text-sm text-muted">Aucune cible.</p> : (
        <ul className="divide-y divide-border">
          {cibles.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">{c.label}
                  <Badge tone={CIBLE_STATUS[c.status].tone}>{CIBLE_STATUS[c.status].label}</Badge>
                  <span className="text-xs text-muted">{CIBLE_KINDS[c.kind]}{c.account_id ? ` · ${svcName(c.account_id)}` : ''}</span></p>
                {c.address && <p className="text-sm text-muted">{c.address}</p>}
                {c.notes && <p className="whitespace-pre-wrap text-sm">{c.notes}</p>}
                {c.result && <p className="mt-1 whitespace-pre-wrap text-sm"><b>Résultat :</b> {c.result}</p>}
              </div>
              <div className="flex shrink-0 gap-2">
                {canStatus && <Button size="sm" variant="secondary" onClick={() => setStatus(c)}>État</Button>}
                {manage && <Button size="sm" variant="secondary" aria-label="Modifier la cible" onClick={() => setEdit(c)}><Pencil /></Button>}
                {manage && <Button size="sm" variant="secondary" aria-label="Retirer la cible" onClick={() => void remove(c)}><Trash2 /></Button>}
              </div>
            </li>))}
        </ul>)}
      {edit && <CibleModal d={d} cible={edit === 'new' ? null : edit} services={services} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      {status && <StatusModal cible={status} account={manage ? null : account} onClose={() => setStatus(null)} onDone={() => { setStatus(null); reload(); }} />}
    </Card>
  );
}

function CibleModal({ d, cible, services, onClose, onDone }: { d: Dispositif; cible: OpCible | null; services: Props['services']; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: (cible?.kind ?? 'lieu') as CibleKind, label: cible?.label ?? '', address: cible?.address ?? '', notes: cible?.notes ?? '',
    account_id: cible?.account_id ?? '', watch_id: cible?.watch_id ?? '', company_id: cible?.company_id ?? '' });
  const [busy, setBusy] = useState(false);
  // Listes proposées selon les droits de l'agent (signalements actifs, entreprises) : vides sinon.
  const links = useQuery(async () => {
    const [w, c] = await Promise.all([
      supabase.from('watchlist_entries').select('id, ref, last_name, first_name').eq('status', 'actif').order('last_name').limit(500),
      supabase.from('companies').select('id, name').eq('active', true).order('name').limit(1000),
    ]);
    return { watch: (w.data ?? []) as { id: string; ref: string; last_name: string; first_name: string | null }[], companies: (c.data ?? []) as { id: string; name: string }[] };
  }, []);
  const save = async () => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc('crise_op_cible_save', { p_id: cible?.id ?? null, p_dispositif: d.id,
        p: { ...f, watch_id: f.kind === 'personne' ? f.watch_id : '', company_id: f.kind === 'commerce' ? f.company_id : '' } }));
      onDone();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open title={cible ? 'Modifier la cible' : 'Nouvelle cible'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button loading={busy} disabled={f.label.trim().length < 2} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <SelectField label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as CibleKind })}>
          {(Object.keys(CIBLE_KINDS) as CibleKind[]).map((k) => <option key={k} value={k}>{CIBLE_KINDS[k]}</option>)}
        </SelectField>
        {f.kind === 'personne' && (links.data?.watch.length ?? 0) > 0 && (
          <SelectField label="Lier à un signalement (facultatif)" value={f.watch_id} onChange={(e) => {
            const w = links.data!.watch.find((x) => x.id === e.target.value);
            setF({ ...f, watch_id: e.target.value, label: w ? `${w.last_name.toUpperCase()} ${w.first_name ?? ''}`.trim() : f.label });
          }}><option value="">—</option>{links.data!.watch.map((w) => <option key={w.id} value={w.id}>{w.last_name.toUpperCase()} {w.first_name ?? ''} ({w.ref})</option>)}</SelectField>)}
        {f.kind === 'commerce' && (links.data?.companies.length ?? 0) > 0 && (
          <SelectField label="Lier à une entreprise (facultatif)" value={f.company_id} onChange={(e) => {
            const c = links.data!.companies.find((x) => x.id === e.target.value);
            setF({ ...f, company_id: e.target.value, label: c ? c.name : f.label });
          }}><option value="">—</option>{links.data!.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>)}
        <TextField label="Nom de la cible" required value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Hall du bâtiment B, épicerie de nuit, surnom…" />
        <TextField label="Adresse / localisation" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <SelectField label="Service chargé" value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })}>
          <option value="">—</option>{services.map((s) => <option key={s.account_id} value={s.account_id}>{s.account_name}</option>)}
        </SelectField>
        <TextArea label="Renseignements" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Horaires, guetteurs, risques, consignes…" />
      </div>
    </Modal>
  );
}

function StatusModal({ cible, account, onClose, onDone }: { cible: OpCible; account: string | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [s, setS] = useState<CibleStatus>(cible.status);
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={`État — ${cible.label}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button loading={busy} onClick={async () => {
        setBusy(true);
        try { unwrap(await supabase.rpc('crise_op_cible_status', { p_id: cible.id, p_account: account, p_status: s, p_result: result })); onDone(); }
        catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
      }}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <SelectField label="État" value={s} onChange={(e) => setS(e.target.value as CibleStatus)}>
          {(Object.keys(CIBLE_STATUS) as CibleStatus[]).map((k) => <option key={k} value={k}>{CIBLE_STATUS[k].label}</option>)}
        </SelectField>
        <TextArea label="Résultat" rows={3} value={result} onChange={(e) => setResult(e.target.value)} placeholder={cible.result ?? 'Ce qui a été constaté ou fait'} />
        <Alert tone="info">Pensez à saisir aussi les résultats chiffrés (interpellations, saisies…) pour le bilan.</Alert>
      </div>
    </Modal>
  );
}

function FaitsCard({ faits, cibles, account, manage, canAct, svcName, reload }: {
  faits: OpFait[]; cibles: OpCible[]; account: string | null; manage: boolean; canAct: boolean; svcName: (id: string | null) => string; reload: () => void;
}) {
  const toast = useToast();
  const cancel = async (f: OpFait) => {
    const reason = window.prompt('Annuler ce résultat ? Motif :');
    if (!reason?.trim()) return;
    try { unwrap(await supabase.rpc('crise_op_fait_cancel', { p_id: f.id, p_reason: reason })); reload(); } catch (e) { toast('danger', errorMessage(e)); }
  };
  return (
    <Card title="Résultats saisis" icon={<ListChecks />} description="Les plus récents d’abord. Un résultat erroné s’annule avec un motif.">
      {faits.length === 0 ? <p className="text-sm text-muted">Aucun résultat.</p> : (
        <ul className="divide-y divide-border">
          {faits.map((f) => {
            const c = cibles.find((x) => x.id === f.cible_id);
            const canCancel = !f.cancelled_at && (manage || (canAct && account !== null && f.account_id === account));
            return (
              <li key={f.id} className={`flex items-start gap-3 py-2 text-sm ${f.cancelled_at ? 'text-muted line-through' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p><b>{kindInfo(f.kind).label}</b> : {formatQty(f.kind, Number(f.quantity))}{c ? ` · ${c.label}` : ''}{f.location ? ` · ${f.location}` : ''}</p>
                  {f.note && <p className="text-muted">{f.note}</p>}
                  <p className="text-xs text-muted">{formatDateTime(f.at)} · {svcName(f.account_id)}{f.created_by_name ? ` · ${f.created_by_name}` : ''}
                    {f.cancelled_at && <span className="no-underline"> · annulé par {f.cancelled_by_name} : {f.cancel_reason}</span>}</p>
                </div>
                {canCancel && <Button size="sm" variant="secondary" aria-label="Annuler ce résultat" onClick={() => void cancel(f)}><Undo2 /></Button>}
              </li>);
          })}
        </ul>)}
    </Card>
  );
}
