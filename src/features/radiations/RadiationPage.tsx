import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextArea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { FilePicker, RadiationFiles } from './RadiationFiles';
import { STATUS, TYPES, canTalk, radiationMe, uploadFiles, type RadFile, type RadMessage, type RadType, type Radiation } from './model';

export function RadiationPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const [modal, setModal] = useState<'info' | 'valider' | 'refuser' | 'amend' | 'cancel' | null>(null);
  const q = useQuery(async () => {
    const [me, r, msgs, files, services] = await Promise.all([
      radiationMe(),
      supabase.from('radiation_requests').select('*').eq('id', id).maybeSingle().then(unwrap) as Promise<Radiation | null>,
      supabase.from('radiation_messages').select('*').eq('request_id', id).order('created_at').then(unwrap) as Promise<RadMessage[]>,
      supabase.from('radiation_files').select('*').eq('request_id', id).order('created_at').then(unwrap) as Promise<RadFile[]>,
      supabase.rpc('radiation_services').then((x) => (x.error ? [] : x.data) as { id: string; name: string }[]),
    ]);
    return { me, r, msgs, files, services: new Map(services.map((s) => [s.id, s.name])) };
  }, [id]);
  const reload = q.reload;
  useEffect(() => {
    const ch = supabase.channel(`radiation-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'radiation_messages', filter: `request_id=eq.${id}` }, () => void reload())
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [id, reload]);

  return (
    <AsyncView state={q}>{(d) => {
      if (!d.r) return <Alert tone="danger" title="Radiation introuvable">Cette demande n’existe pas ou vous n’y avez pas accès. <Link className="underline" to="/radiations">Retour aux radiations</Link></Alert>;
      const r = d.r;
      const manage = d.me.prefecture === 'manage';
      const open = r.status === 'en_attente' || r.status === 'complement';
      const mine = d.me.accounts.some((a) => a.account_id === r.account_id && a.level === 'demander');
      const service = d.services.get(r.account_id) ?? 'Service';
      return <>
        <PageHeader eyebrow={`Radiation ${r.ref}`} title={r.target_name} subtitle={<Link className="underline" to="/radiations">← Toutes les radiations</Link>}
          actions={<>
            {manage && open && <>
              <Button variant="secondary" onClick={() => setModal('info')}>Demander un complément</Button>
              <Button variant="danger" onClick={() => setModal('refuser')}>Refuser</Button>
              <Button onClick={() => setModal('valider')}>Valider</Button></>}
            {manage && !open && r.status !== 'annulee' && <Button variant="secondary" onClick={() => setModal('amend')}>Modifier le type</Button>}
            {mine && open && <Button variant="secondary" onClick={() => setModal('cancel')}>Annuler la demande</Button>}
          </>} />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-6">
            <Card title="Demande">
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  <Badge tone="info">{TYPES[r.type]}</Badge>
                  {r.all_characters && <Badge tone="danger">Tout personnage</Badge>}
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-muted">Personne</dt><dd className="font-semibold">{r.target_name}</dd>
                  <dt className="text-muted">ID Discord</dt><dd className="flex items-center gap-2 font-mono">{r.target_discord_id}
                    <button type="button" aria-label="Copier l’ID Discord" className="text-muted hover:text-ink" onClick={() => { void navigator.clipboard?.writeText(r.target_discord_id); toast('success', 'ID Discord copié'); }}><Copy className="h-4 w-4" /></button></dd>
                  <dt className="text-muted">Type demandé</dt><dd>{TYPES[r.requested_type]}{r.requested_type !== r.type && <span className="text-muted"> → retenu : {TYPES[r.type]}</span>}</dd>
                  <dt className="text-muted">Service</dt><dd>{service}</dd>
                  <dt className="text-muted">Demandé par</dt><dd>{r.created_by_name ?? '—'}, le {formatDateTime(r.created_at)}</dd>
                  {r.decided_at && <><dt className="text-muted">{r.status === 'annulee' ? 'Annulée' : 'Décision'}</dt><dd>{r.decided_by_name}, le {formatDateTime(r.decided_at)}{r.decision_note && <><br /><span className="italic">« {r.decision_note} »</span></>}</dd></>}
                </dl>
                <div><p className="font-medium">Motifs</p><p className="whitespace-pre-wrap">{r.reasons}</p></div>
                {r.links.length > 0 && <div><p className="font-medium">Liens</p><ul className="list-disc pl-5">{r.links.map((l) => <li key={l}><a className="break-all text-primary underline" href={l} target="_blank" rel="noreferrer noopener">{l}</a></li>)}</ul></div>}
                {d.files.some((f) => !f.message_id) && <div><p className="mb-1 font-medium">Pièces jointes</p><RadiationFiles files={d.files.filter((f) => !f.message_id)} /></div>}
              </div>
            </Card>
          </div>
          <Card title="Discussion">
            <Discussion r={r} msgs={d.msgs} files={d.files} services={d.services} canWrite={canTalk(d.me) && r.status !== 'annulee'} onSent={reload} />
          </Card>
        </div>
        {modal === 'info' && <TextModal title="Demander un complément" label="Ce que vous demandez au service" confirm="Envoyer" onClose={() => setModal(null)}
          onSubmit={async (t) => { unwrap(await supabase.rpc('radiation_request_info', { p_request: r.id, p_body: t })); toast('success', 'Complément demandé'); setModal(null); await reload(); }} />}
        {(modal === 'valider' || modal === 'amend') && <TypeModal r={r} mode={modal} onClose={() => setModal(null)} onDone={async () => { setModal(null); await reload(); }} />}
        {modal === 'refuser' && <ConfirmDialog open title="Refuser la demande" tone="danger" reason="required" confirmLabel="Refuser" message={`Radiation de ${r.target_name}`}
          onClose={() => setModal(null)} onConfirm={async (note) => {
            unwrap(await supabase.rpc('radiation_decide', { p_request: r.id, p_decision: 'refusee', p_type: null, p_all_characters: null, p_note: note })); toast('success', 'Demande refusée'); await reload();
          }} />}
        {modal === 'cancel' && <ConfirmDialog open title="Annuler la demande" tone="danger" reason="required" confirmLabel="Annuler la demande" message={`Radiation de ${r.target_name}`}
          onClose={() => setModal(null)} onConfirm={async (note) => {
            unwrap(await supabase.rpc('radiation_cancel', { p_request: r.id, p_reason: note })); toast('success', 'Demande annulée'); await reload();
          }} />}
      </>;
    }}</AsyncView>
  );
}

function Discussion({ r, msgs, files, services, canWrite, onSent }: {
  r: Radiation; msgs: RadMessage[]; files: RadFile[]; services: Map<string, string>; canWrite: boolean; onSent: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [att, setAtt] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const mid = unwrap(await supabase.rpc('radiation_message_add', { p_request: r.id, p_body: text.trim() || (att.length ? 'Pièces jointes' : ''), p_account: null })) as string;
      if (att.length) await uploadFiles(r.id, att, mid);
      setText(''); setAtt([]); await onSent();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {msgs.length === 0 && <p className="text-sm text-muted">Aucun message pour l’instant.</p>}
      <ul className="space-y-2">{msgs.map((m) => m.kind === 'systeme' ? (
        <li key={m.id} className="text-center text-xs text-muted">— {m.body} · {m.author_name ?? ''} · {formatDateTime(m.created_at)} —</li>
      ) : (
        <li key={m.id} className={`rounded-xl border p-3 text-sm ${m.author_prefecture ? 'border-primary/40 bg-primary-soft/40' : m.author_account_id === r.account_id ? 'border-border bg-surface' : 'border-border bg-surface-2'}`}>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            <strong className="text-sm">{m.author_name ?? '—'}</strong>
            {m.author_prefecture ? <Badge tone="info">Préfecture</Badge> : <Badge tone={m.author_account_id === r.account_id ? 'warning' : 'neutral'}>{services.get(m.author_account_id ?? '') ?? 'Service'}</Badge>}
            <span className="text-muted">{formatDateTime(m.created_at)}</span>
          </div>
          <p className="whitespace-pre-wrap">{m.body}</p>
          {files.some((f) => f.message_id === m.id) && <div className="mt-2"><RadiationFiles files={files.filter((f) => f.message_id === m.id)} /></div>}
        </li>))}</ul>
      {canWrite ? (
        <div className="space-y-2 border-t border-border pt-3">
          <TextArea label="Votre message" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000}
            hint={r.status === 'complement' ? 'La Préfecture attend un complément : votre réponse remet la demande en attente.' : undefined} />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <FilePicker files={att} onChange={setAtt} disabled={busy} />
            <Button loading={busy} disabled={!text.trim() && att.length === 0} onClick={() => void send()}><Send /> Envoyer</Button>
          </div>
        </div>
      ) : <p className="text-xs text-muted">Lecture seule.</p>}
    </div>
  );
}

function TextModal({ title, label, confirm, onClose, onSubmit }: { title: string; label: string; confirm: string; onClose: () => void; onSubmit: (t: string) => Promise<void> }) {
  const toast = useToast();
  const [t, setT] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={title} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!t.trim()} onClick={async () => { setBusy(true); try { await onSubmit(t); } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); } }}>{confirm}</Button></>}>
      <TextArea label={label} required rows={4} value={t} onChange={(e) => setT(e.target.value)} maxLength={8000} />
    </Modal>
  );
}

function TypeModal({ r, mode, onClose, onDone }: { r: Radiation; mode: 'valider' | 'amend'; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [type, setType] = useState<RadType>(r.type);
  const [all, setAll] = useState(r.all_characters);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      if (mode === 'valider') unwrap(await supabase.rpc('radiation_decide', { p_request: r.id, p_decision: 'validee', p_type: type, p_all_characters: all, p_note: note || null }));
      else unwrap(await supabase.rpc('radiation_amend', { p_request: r.id, p_type: type, p_all_characters: all, p_note: note || null }));
      toast('success', mode === 'valider' ? 'Radiation validée' : 'Type modifié'); await onDone();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open title={mode === 'valider' ? 'Valider la radiation' : 'Modifier le type'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} onClick={() => void submit()}>{mode === 'valider' ? 'Valider' : 'Enregistrer'}</Button></>}>
      <div className="space-y-3">
        <p className="text-sm"><strong>{r.target_name}</strong> · <span className="font-mono">{r.target_discord_id}</span> · demandé : {TYPES[r.requested_type]}</p>
        <SelectField label="Type retenu" value={type} onChange={(e) => setType(e.target.value as RadType)}>
          {Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Tout personnage (s’applique à tous les personnages de cette personne)</label>
        <TextArea label="Commentaire (facultatif)" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </div>
    </Modal>
  );
}
