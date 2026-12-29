import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AttachPicker, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { CalendarCheck, LogIn, Mail, MessageSquarePlus, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { IdentityGate, Requests } from '@/features/citizen/CitizenAppointments';
import { KIND_LABEL, STATUS, type ContactIdentity, type MyThread } from './api';
import { ContactThread } from './ContactThread';

const idKey = (i: ContactIdentity) => `${i.kind}:${i.id ?? ''}`;

/** Espace Contact : messages à la Préfecture et rendez-vous, en son nom ou au nom
 *  d'une entreprise / d'un service public représenté. Utilisé dans l'espace
 *  citoyen (/citoyens/contact) et dans l'intranet (/contact). */
export function ContactSpace({ loginRedirect }: { loginRedirect: string }) {
  const { loading, session, profile, signIn } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('onglet') === 'rendez-vous' ? 'rendez-vous' : 'messages';
  if (loading || (session && !profile)) return <Spinner />;
  if (!session) return (
    <div className="max-w-xl rounded-xl border border-border bg-surface p-6 shadow-sm">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft text-primary"><Mail className="h-5 w-5" /></span>
      <p className="font-semibold">Connexion requise</p>
      <p className="mt-1 text-sm text-muted">Pour écrire à la Préfecture, prendre rendez-vous et suivre les réponses, connectez-vous avec votre compte Discord.</p>
      <Button className="mt-5 h-11 w-full sm:w-auto" onClick={() => void signIn(loginRedirect)}><LogIn /> Se connecter avec Discord</Button>
    </div>
  );
  if (['suspended', 'refused', 'revoked'].includes(profile?.status ?? '')) return <Alert tone="danger">Votre compte ne permet pas de contacter la Préfecture.</Alert>;
  const setTab = (t: string) => setParams({ onglet: t });
  return (
    <>
      <div role="tablist" aria-label="Rubriques" className="mb-4 flex gap-1 border-b border-border">
        {([['messages', 'Messages', Mail], ['rendez-vous', 'Rendez-vous', CalendarCheck]] as const).map(([k, l, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
            <Icon className="h-4 w-4" />{l}</button>))}
      </div>
      <Identities>{(ids) => tab === 'messages' ? <Messages identities={ids} /> : <Appointments identities={ids} />}</Identities>
    </>
  );
}

function Identities({ children }: { children: (ids: ContactIdentity[]) => React.ReactNode }) {
  const q = useQuery(async () => unwrap(await supabase.rpc('contact_identities')) as ContactIdentity[], []);
  return <AsyncView state={q}>{(ids) => <>{children(ids)}</>}</AsyncView>;
}

function AsSelect({ identities, value, onChange }: { identities: ContactIdentity[]; value: string; onChange: (k: string) => void }) {
  if (identities.length < 2) return null;
  return (
    <SelectField label="Au nom de" value={value} onChange={(e) => onChange(e.target.value)}>
      {identities.map((i) => <option key={idKey(i)} value={idKey(i)}>{i.kind === 'citoyen' ? `Moi-même (${i.label})` : `${KIND_LABEL[i.kind]} — ${i.label}`}</option>)}
    </SelectField>
  );
}

function Messages({ identities }: { identities: ContactIdentity[] }) {
  const [params, setParams] = useSearchParams();
  const open = params.get('id');
  const [creating, setCreating] = useState(false);
  const q = useQuery(async () => unwrap(await supabase.rpc('contact_my_threads')) as MyThread[], []);
  const current = q.data?.find((t) => t.id === open);
  const select = (id: string | null) => setParams(id ? { id } : {});
  const { profile } = useAuth();
  // Citoyen (compte non approuvé, sans entreprise ni service) : carte d'identité vérifiée exigée pour écrire.
  const citizenOnly = profile?.status !== 'approved' && identities.every((i) => i.kind === 'citoyen');
  if (open && current) return (
    <ContactThread id={current.id} staff={false} status={current.status} onBack={() => select(null)} onChanged={() => q.reload()}
      title={current.subject}
      subtitle={`${current.ref} · ${current.as_kind === 'citoyen' ? current.requester_label : `${KIND_LABEL[current.as_kind]} ${current.requester_label}`}${current.service ? ` → ${current.service}` : ''}${current.mine ? '' : ` · écrit par ${current.requester_name}`}`} />
  );
  const body = (canWrite: boolean) => (
    <div className="space-y-5">
      {canWrite && (creating
        ? <NewMessage identities={identities} onCancel={() => setCreating(false)} onDone={async (id) => { setCreating(false); await q.reload(); select(id); }} />
        : <Button onClick={() => setCreating(true)}><MessageSquarePlus /> Écrire à la Préfecture</Button>)}
      <section>
        <h2 className="mb-3 text-lg font-semibold">Mes échanges</h2>
        <AsyncView state={q}>{(items) => items.length === 0 ? <EmptyState icon={<Mail />} title="Aucun échange">Vos messages et les réponses de la Préfecture apparaîtront ici.</EmptyState> : (
          <ul className="space-y-2">{items.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => select(t.id)}
                className={`flex w-full flex-wrap items-center gap-2 rounded-xl border bg-surface p-3 text-left shadow-sm hover:bg-surface-2 ${t.unread ? 'border-primary' : 'border-border'}`}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-medium">{t.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Non lu" />}<span className="truncate">{t.subject}</span></span>
                  <span className="block truncate text-xs text-muted">{t.ref}{t.as_kind !== 'citoyen' ? ` · ${t.requester_label}` : ''}{t.service ? ` → ${t.service}` : ''} · {formatDateTime(t.last_message_at)}</span>
                </span>
                <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].requester}</Badge>
              </button>
            </li>))}</ul>)}</AsyncView>
      </section>
    </div>
  );
  return citizenOnly ? <IdentityGate render={body} /> : body(true);
}

function NewMessage({ identities, onCancel, onDone }: { identities: ContactIdentity[]; onCancel: () => void; onDone: (id: string) => Promise<void> }) {
  const toast = useToast();
  const services = useQuery(async () => unwrap(await supabase.rpc('contact_services')) as { id: string; name: string }[], []);
  const [as, setAs] = useState(idKey(identities[0]!));
  const [v, setV] = useState({ service: '', subject: '', body: '' });
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const who = identities.find((i) => idKey(i) === as) ?? identities[0]!;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-6">
      <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Nouveau message</h2><Button size="sm" variant="ghost" onClick={onCancel}>Fermer</Button></div>
      <AsSelect identities={identities} value={as} onChange={setAs} />
      <SelectField label="Destinataire" value={v.service} onChange={(e) => setV({ ...v, service: e.target.value })}>
        <option value="">Accueil de la Préfecture (je ne sais pas)</option>
        {(services.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </SelectField>
      <TextField label="Objet" required maxLength={150} value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} />
      <TextArea label="Message" required rows={6} maxLength={4000} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
      <div className="space-y-2"><AttachPicker files={files} onChange={setFiles} disabled={busy} /><PendingFiles files={files} onChange={setFiles} /></div>
      <p className="text-xs text-muted">Ne transmettez jamais de mot de passe ni d’information personnelle réelle. Vous serez notifié de la réponse.</p>
      <Button loading={busy} disabled={v.subject.trim().length < 3 || !v.body.trim()} onClick={async () => {
        setBusy(true);
        try {
          const att = await uploadAttachments(files);
          const id = unwrap(await supabase.rpc('contact_send', { p_kind: who.kind, p_org: who.id, p_service: v.service || null, p_subject: v.subject, p_body: v.body, p_attachments: att.length ? att : null })) as string;
          toast('success', 'Message envoyé à la Préfecture');
          await onDone(id);
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}><Send /> Envoyer</Button>
    </div>
  );
}

function Appointments({ identities }: { identities: ContactIdentity[] }) {
  const [as, setAs] = useState(idKey(identities[0]!));
  const who = identities.find((i) => idKey(i) === as) ?? identities[0]!;
  return (
    <div className="space-y-4">
      {identities.length > 1 && <div className="max-w-md"><AsSelect identities={identities} value={as} onChange={setAs} /></div>}
      {who.kind === 'citoyen' ? <IdentityGate /> : <Requests key={as} as={{ kind: who.kind, id: who.id, label: who.label }} />}
    </div>
  );
}
