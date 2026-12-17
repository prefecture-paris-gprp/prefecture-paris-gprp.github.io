import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Hand, HandHeart, HelpCircle, Send, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { TextArea, TextField } from '@/components/ui/Field';
import { AttachPicker, AttachmentLinks, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { isOpen, KINDS, statusLabel, summary, type Demarche, type DemarcheMessage } from './api';

/** Détail d'une démarche : formulaire déposé, échanges, actions. `staff` : vu depuis la Préfecture. */
export function DemarcheView({ id, staff, onBack, onChanged, subtitle }: {
  id: string; staff: boolean; onBack: () => void; onChanged: () => Promise<void> | void; subtitle?: string;
}) {
  const toast = useToast();
  const { can } = useAuth();
  const q = useQuery(async () => {
    const [d, m] = await Promise.all([
      supabase.from('citizen_demarches').select('*').eq('id', id).maybeSingle(),
      supabase.from('citizen_demarche_messages').select('*').eq('demarche_id', id).order('created_at'),
    ]);
    return { d: unwrap(d) as Demarche | null, msgs: unwrap(m) as DemarcheMessage[] };
  }, [id]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [decide, setDecide] = useState<'complement' | 'acceptee' | 'refusee' | null>(null);
  const [cancel, setCancel] = useState(false);
  const [creating, setCreating] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { void supabase.rpc('demarche_mark_read', { p_id: id }).then(() => onChanged()); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [q.data]);
  const run = async (key: string, fn: () => PromiseLike<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast('success', ok); await q.reload(); await onChanged(); } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <AsyncView state={q}>{({ d, msgs }) => !d ? <Alert tone="danger">Démarche introuvable.</Alert> : (() => {
      const st = statusLabel(d.kind, d.status);
      const open = isOpen(d.status);
      const sugg = d.kind === 'suggestion';
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex flex-wrap items-start gap-2 border-b border-border p-3 sm:p-4">
              <Button size="sm" variant="ghost" onClick={onBack} aria-label="Retour à la liste"><ArrowLeft /></Button>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">{KINDS[d.kind].short} · <span className="font-mono">{d.ref}</span></p>
                <p className="font-semibold">{d.title} <Badge tone={st.tone}>{st.label}</Badge></p>
                <p className="text-xs text-muted">{subtitle ?? `Déposée le ${formatDateTime(d.created_at)}`}{d.assigned_name ? ` · suivie par ${d.assigned_name}` : ''}</p>
              </div>
            </div>
            <dl className="grid gap-x-4 gap-y-1.5 p-3 text-sm sm:grid-cols-[auto_1fr] sm:p-4">
              {summary(d.kind, d.data).map(([l, v]) => (<div key={l} className="contents">
                <dt className="text-muted">{l}</dt><dd className="mb-1 whitespace-pre-wrap break-words sm:mb-0">{v}</dd></div>))}
            </dl>
            {(d.status === 'acceptee' || d.status === 'refusee' || d.status === 'annulee') && (
              <div className="border-t border-border p-3 sm:p-4">
                <Alert tone={d.status === 'acceptee' ? 'success' : d.status === 'refusee' ? 'danger' : 'info'} title={`${st.label}${d.decided_at ? ` le ${formatDateTime(d.decided_at)}` : ''}`}>
                  {d.decision_note}{d.decided_by_name ? ` — ${d.decided_by_name}` : ''}
                  {d.association_id && <> <Link className="font-medium underline" to={`/association/${d.association_id}`}>Ouvrir l’association</Link></>}
                </Alert>
              </div>)}
            {staff && open && (
              <div className="flex flex-wrap gap-2 border-t border-border p-3 sm:p-4">
                {!d.assigned_name && <Button size="sm" variant="secondary" loading={busy === 'take'} disabled={!!busy}
                  onClick={() => void run('take', () => supabase.rpc('demarche_take', { p_id: d.id }).then(unwrap), 'Démarche prise en charge')}><Hand /> Prendre en charge</Button>}
                {d.status !== 'complement' && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setDecide('complement')}><HelpCircle /> Demander un complément</Button>}
                {d.kind === 'association' && can({ any: ['associations.manage'] })
                  ? <Button size="sm" disabled={!!busy} onClick={() => setCreating(true)}><HandHeart /> Accepter et créer l’association</Button>
                  : <Button size="sm" disabled={!!busy} onClick={() => setDecide('acceptee')}><Check /> {sugg ? 'Retenir' : 'Accepter'}</Button>}
                {d.kind === 'association' && can({ any: ['associations.manage'] }) &&
                  <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setDecide('acceptee')}><Check /> Accepter sans créer</Button>}
                <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setDecide('refusee')}><X /> {sugg ? 'Ne pas retenir' : 'Refuser'}</Button>
              </div>)}
          </div>

          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <p className="border-b border-border px-3 py-2 text-sm font-semibold sm:px-4">Échanges</p>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto p-3 sm:p-4">
              {msgs.map((m) => {
                const mine = m.from_staff === staff;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-primary text-primary-ink' : 'bg-surface-2'}`}>
                      <p className={`mb-0.5 text-[11px] ${mine ? 'opacity-80' : 'text-muted'}`}>
                        {m.from_staff ? `Préfecture${m.author_name ? ` — ${m.author_name}` : ''}` : m.author_name ?? 'Demandeur'} · {formatDateTime(m.created_at)}</p>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <AttachmentLinks items={m.attachments} />
                    </div>
                  </div>);
              })}
              <div ref={end} />
            </div>
            {d.status !== 'annulee' && (
              <form className="space-y-2 border-t border-border p-3 sm:p-4" onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim() || files.length) void run('send', async () => {
                  const att = await uploadAttachments(files);
                  unwrap(await supabase.rpc('demarche_reply', { p_id: d.id, p_body: draft.trim() || '(pièce jointe)', p_attachments: att.length ? att : null }));
                  setDraft(''); setFiles([]);
                }, 'Message envoyé');
              }}>
                {!staff && d.status === 'complement' && <Alert tone="warning" title="Complément demandé">Répondez ci-dessous (texte et pièces jointes) : votre demande repart en instruction.</Alert>}
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={4000} aria-label="Votre message"
                  placeholder={staff ? 'Message au demandeur…' : 'Votre message à la Préfecture…'} className="field-input min-h-20 w-full resize-y py-2" />
                <PendingFiles files={files} onChange={setFiles} />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <div className="mr-auto"><AttachPicker files={files} onChange={setFiles} disabled={!!busy} /></div>
                  {!staff && open && <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => setCancel(true)}>Annuler la demande</Button>}
                  <Button type="submit" size="sm" loading={busy === 'send'} disabled={(!draft.trim() && !files.length) || !!busy}><Send /> Envoyer</Button>
                </div>
              </form>)}
          </div>

          {decide && <ConfirmDialog open tone={decide === 'refusee' ? 'danger' : undefined}
            title={decide === 'complement' ? 'Demander un complément' : decide === 'acceptee' ? (sugg ? 'Retenir la suggestion' : 'Accepter la demande') : (sugg ? 'Ne pas retenir' : 'Refuser la demande')}
            confirmLabel={decide === 'complement' ? 'Envoyer' : decide === 'acceptee' ? (sugg ? 'Retenir' : 'Accepter') : (sugg ? 'Ne pas retenir' : 'Refuser')}
            reason={decide === 'acceptee' ? 'optional' : 'required'}
            message={decide === 'complement' ? 'Le demandeur est notifié et peut répondre avec des pièces jointes.' : 'Décision définitive, notifiée au demandeur avec votre message.'}
            onClose={() => setDecide(null)}
            onConfirm={async (note) => {
              unwrap(await supabase.rpc('demarche_decide', { p_id: d.id, p_status: decide, p_note: note || null }));
              toast('success', 'Décision enregistrée'); await q.reload(); await onChanged();
            }} />}
          {cancel && <ConfirmDialog open tone="danger" title="Annuler la demande" confirmLabel="Annuler la demande" reason="optional"
            message="La démarche est close ; vous pourrez en déposer une nouvelle." onClose={() => setCancel(false)}
            onConfirm={async (note) => { unwrap(await supabase.rpc('demarche_cancel', { p_id: d.id, p_reason: note || null })); toast('success', 'Demande annulée'); await q.reload(); await onChanged(); }} />}
          {creating && <CreateAssociation d={d} onClose={() => setCreating(false)} onDone={async () => { setCreating(false); await q.reload(); await onChanged(); }} />}
        </div>);
    })()}</AsyncView>
  );
}

function CreateAssociation({ d, onClose, onDone }: { d: Demarche; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ name: String(d.data.nom ?? d.title), objet: String(d.data.objet ?? ''), siege: String(d.data.siege ?? ''), note: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="Créer l’association" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={v.name.trim().length < 2} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('demarche_create_association', { p_id: d.id, p_name: v.name, p_objet: v.objet || null, p_siege: v.siege || null, p_note: v.note || null }));
          toast('success', 'Association créée ; le demandeur en est le président'); await onDone();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}><HandHeart /> Créer</Button>
    </>}>
      <p className="text-sm text-muted">L’association est créée (RNA, SIREN et SIRET attribués) et <strong>{d.requester_label}</strong> en devient président ; la demande est acceptée.</p>
      <TextField label="Nom" required value={v.name} maxLength={120} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <TextArea label="Objet" rows={3} value={v.objet} maxLength={2000} onChange={(e) => setV({ ...v, objet: e.target.value })} />
      <TextField label="Siège" value={v.siege} maxLength={200} onChange={(e) => setV({ ...v, siege: e.target.value })} />
      <TextArea label="Message au demandeur (facultatif)" rows={3} value={v.note} maxLength={2000} onChange={(e) => setV({ ...v, note: e.target.value })} />
    </Modal>
  );
}
