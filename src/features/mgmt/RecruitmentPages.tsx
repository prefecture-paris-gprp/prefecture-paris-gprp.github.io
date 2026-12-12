import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { Brand } from '@/components/layout/AppShell';
import { Briefcase, Plus, Send, Sparkles, Undo2, UserPlus } from 'lucide-react';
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
import { errorMessage, invokeError } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { Pill, Tabs, useTab } from './ui';

interface Opening { id: string; title: string; service_id: string | null; description: string | null; open: boolean; created_at: string }
interface Application { id: string; ref: string; opening_id: string | null; profile_id: string; discord_id: string | null; first_name: string; last_name: string; birth_date: string | null;
  phone: string | null; motivation: string; experience: string | null; availability: string | null; status: Status; interview_at: string | null; interview_note: string | null;
  decision_note: string | null; agent_id: string | null; created_at: string }
type Status = 'nouvelle' | 'en_examen' | 'entretien' | 'acceptee' | 'refusee' | 'retiree';
export const APP_STATUS: Record<Status, { l: string; t: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  nouvelle: { l: 'Nouvelle', t: 'info' }, en_examen: { l: 'En examen', t: 'neutral' }, entretien: { l: 'Entretien prévu', t: 'warning' },
  acceptee: { l: 'Recruté(e)', t: 'success' }, refusee: { l: 'Non retenue', t: 'danger' }, retiree: { l: 'Retirée', t: 'neutral' },
};

// -----------------------------------------------------------------------------
// Côté candidat (tout compte connecté, même en attente)
// -----------------------------------------------------------------------------
export function CandidaturePage() {
  const { profile } = useAuth();
  const toast = useToast();
  const q = useQuery(async () => {
    const [o, a] = await Promise.all([supabase.from('job_openings').select('*').eq('open', true).order('created_at', { ascending: false }),
      supabase.from('applications').select('*').eq('profile_id', profile?.id ?? '').order('created_at', { ascending: false })]);
    return { openings: unwrap(o) as Opening[], apps: unwrap(a) as Application[] };
  }, [profile?.id]);
  const [form, setForm] = useState<Opening | 'libre' | null>(null);
  return (
    <>
      <PageHeader eyebrow="Recrutement" title="Rejoindre la Préfecture" subtitle="Postes ouverts et suivi de votre candidature." />
      <AsyncView state={q}>{({ openings, apps }) => {
        const current = apps.find((a) => ['nouvelle', 'en_examen', 'entretien'].includes(a.status));
        return (
          <div className="space-y-6">
            {apps.length > 0 && <Card title="Ma candidature" icon={<Send />}>
              <ul className="divide-y divide-border">{apps.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="font-mono text-xs text-muted">{a.ref}</span>
                  <span className="flex-1">{openings.find((o) => o.id === a.opening_id)?.title ?? 'Candidature spontanée'} · déposée le {formatDate(a.created_at)}</span>
                  <Pill tone={APP_STATUS[a.status].t}>{APP_STATUS[a.status].l}</Pill>
                  {a.status === 'entretien' && a.interview_at && <span className="w-full rounded-lg bg-amber-50 p-2 text-amber-900">Entretien le <b>{formatDateTime(a.interview_at)}</b>{a.interview_note ? ` — ${a.interview_note}` : ''}</span>}
                  {a.status === 'refusee' && a.decision_note && <span className="w-full text-muted">{a.decision_note}</span>}
                  {['nouvelle', 'en_examen', 'entretien'].includes(a.status) && <Button size="sm" variant="ghost" onClick={async () => {
                    if (!window.confirm('Retirer votre candidature ?')) return;
                    try { unwrap(await supabase.rpc('application_withdraw', { p_id: a.id })); await q.reload(); } catch (e) { toast('danger', errorMessage(e)); }
                  }}>Retirer</Button>}
                </li>))}</ul>
            </Card>}
            <Card title="Postes ouverts" icon={<Briefcase />}>
              {current && <Alert tone="info">Votre candidature est en cours de traitement : vous serez prévenu(e) ici et dans vos notifications.</Alert>}
              {openings.length === 0 ? <p className="text-sm text-muted">Aucun poste ouvert pour le moment.</p> : (
                <ul className="mt-2 space-y-3">{openings.map((o) => (
                  <li key={o.id} className="rounded-lg border border-border p-3">
                    <p className="font-semibold">{o.title}</p>
                    {o.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{o.description}</p>}
                    <Button size="sm" className="mt-2" disabled={!!current} onClick={() => setForm(o)}>Postuler</Button>
                  </li>))}</ul>)}
              <Button variant="secondary" className="mt-4" disabled={!!current} onClick={() => setForm('libre')}>Candidature spontanée</Button>
            </Card>
          </div>);
      }}</AsyncView>
      {form && <ApplyForm opening={form === 'libre' ? null : form} onClose={() => setForm(null)} onDone={async () => { setForm(null); await q.reload(); }} />}
    </>
  );
}

function ApplyForm({ opening, onClose, onDone }: { opening: Opening | null; onClose: () => void; onDone: () => Promise<void> }) {
  const { profile } = useAuth();
  const toast = useToast();
  const [first, ...rest] = (profile?.rp_name ?? '').split(' ');
  const [v, setV] = useState({ first: first ?? '', last: rest.join(' '), birth: '', phone: '', motivation: '', experience: '', availability: '' });
  const [busy, setBusy] = useState(false);
  const ok = v.first.trim() && v.last.trim() && v.motivation.trim().length >= 10;
  return (
    <Modal open size="lg" title={opening ? `Postuler : ${opening.title}` : 'Candidature spontanée'} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!ok} onClick={async () => {
        setBusy(true);
        try {
          unwrap(await supabase.rpc('application_submit', { p_opening: opening?.id ?? null, p_first: v.first, p_last: v.last, p_birth: v.birth || null, p_phone: v.phone || null,
            p_motivation: v.motivation, p_experience: v.experience || null, p_availability: v.availability || null }));
          toast('success', 'Candidature envoyée'); await onDone();
        } catch (e) { toast('danger', errorMessage(e)); setBusy(false); }
      }}><Send /> Envoyer ma candidature</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Prénom (RP)" required value={v.first} onChange={(e) => setV({ ...v, first: e.target.value })} />
        <TextField label="Nom (RP)" required value={v.last} onChange={(e) => setV({ ...v, last: e.target.value })} />
        <TextField label="Date de naissance" type="date" value={v.birth} onChange={(e) => setV({ ...v, birth: e.target.value })} />
        <TextField label="Téléphone (RP)" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        <div className="sm:col-span-2"><TextArea label="Motivation" required rows={4} value={v.motivation} onChange={(e) => setV({ ...v, motivation: e.target.value })} hint="10 caractères au moins" /></div>
        <div className="sm:col-span-2"><TextArea label="Expérience" rows={3} value={v.experience} onChange={(e) => setV({ ...v, experience: e.target.value })} /></div>
        <div className="sm:col-span-2"><TextField label="Disponibilités" value={v.availability} onChange={(e) => setV({ ...v, availability: e.target.value })} placeholder="Ex. soirs de semaine, 21 h – 23 h" /></div>
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Côté recruteur (rh.recruit)
// -----------------------------------------------------------------------------
const TABS = ['candidatures', 'postes'] as const;

export function RecruitmentPage() {
  const [tab, setTab] = useTab(TABS, 'candidatures');
  const [open, setOpen] = useState<Application | null>(null);
  const [editOpening, setEditOpening] = useState<Opening | 'new' | null>(null);
  const q = useQuery(async () => {
    const [a, o, s, g] = await Promise.all([supabase.from('applications').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('job_openings').select('*').order('created_at', { ascending: false }), supabase.from('services').select('id, name').order('sort_order'),
      supabase.from('grades').select('id, name').order('rank', { ascending: false })]);
    return { apps: unwrap(a) as Application[], openings: unwrap(o) as Opening[], services: (s.data ?? []) as { id: string; name: string }[], grades: (g.data ?? []) as { id: string; name: string }[] };
  }, []);
  return (
    <>
      <PageHeader eyebrow="Ressources humaines" title="Recrutement" subtitle="Postes ouverts, candidatures, entretiens et embauche." actions={<Button onClick={() => setEditOpening('new')}><Plus /> Nouveau poste</Button>} />
      <AsyncView state={q}>{(d) => (
        <>
          <Tabs tabs={TABS} labels={{ candidatures: 'Candidatures', postes: 'Postes ouverts' }} value={tab} onChange={setTab} counts={{ candidatures: d.apps.filter((a) => a.status === 'nouvelle').length }} />
          {tab === 'candidatures' ? (
            <DataTable rows={d.apps} rowKey={(a) => a.id} onRowClick={setOpen} empty="Aucune candidature" columns={[
              { key: 'ref', header: 'Réf.', value: (a) => a.ref, render: (a) => <span className="font-mono text-xs">{a.ref}</span> },
              { key: 'nom', header: 'Candidat', value: (a) => `${a.last_name} ${a.first_name}`, render: (a) => <span className="font-medium">{a.first_name} {a.last_name.toUpperCase()}</span> },
              { key: 'poste', header: 'Poste', value: (a) => d.openings.find((o) => o.id === a.opening_id)?.title ?? 'Spontanée', render: (a) => d.openings.find((o) => o.id === a.opening_id)?.title ?? 'Spontanée' },
              { key: 'statut', header: 'Statut', value: (a) => a.status, render: (a) => <Pill tone={APP_STATUS[a.status].t}>{APP_STATUS[a.status].l}</Pill> },
              { key: 'ent', header: 'Entretien', value: (a) => a.interview_at ?? '', render: (a) => (a.interview_at ? formatDateTime(a.interview_at) : '—') },
              { key: 'date', header: 'Déposée', value: (a) => a.created_at, render: (a) => formatDate(a.created_at) },
            ]} />
          ) : d.openings.length === 0 ? <EmptyState title="Aucun poste">Créez un poste pour recevoir des candidatures.</EmptyState> : (
            <ul className="space-y-2">{d.openings.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3">
                <div className="min-w-0 flex-1"><p className="font-medium">{o.title}</p><p className="text-xs text-muted">{d.services.find((s) => s.id === o.service_id)?.name ?? 'Tous services'} · {d.apps.filter((a) => a.opening_id === o.id).length} candidature(s)</p></div>
                <Pill tone={o.open ? 'success' : 'neutral'}>{o.open ? 'Ouvert' : 'Fermé'}</Pill>
                <Button size="sm" variant="secondary" onClick={() => setEditOpening(o)}>Modifier</Button>
              </li>))}</ul>)}
          {open && <ApplicationModal app={open} openings={d.openings} services={d.services} grades={d.grades} onClose={() => setOpen(null)} onDone={async () => { setOpen(null); await q.reload(); }} />}
          {editOpening && <OpeningForm opening={editOpening === 'new' ? null : editOpening} services={d.services} onClose={() => setEditOpening(null)} onDone={async () => { setEditOpening(null); await q.reload(); }} />}
        </>)}</AsyncView>
    </>
  );
}

function OpeningForm({ opening, services, onClose, onDone }: { opening: Opening | null; services: { id: string; name: string }[]; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState({ title: opening?.title ?? '', service: opening?.service_id ?? '', description: opening?.description ?? '', open: opening?.open ?? true });
  return (
    <Modal open title={opening ? 'Modifier le poste' : 'Nouveau poste'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button disabled={!v.title.trim()} onClick={async () => {
        try { unwrap(await supabase.rpc('job_opening_save', { p_id: opening?.id ?? null, p_title: v.title, p_service: v.service || null, p_description: v.description, p_open: v.open })); toast('success', 'Poste enregistré'); await onDone(); }
        catch (e) { toast('danger', errorMessage(e)); }
      }}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <TextField label="Intitulé du poste" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
        <SelectField label="Service" value={v.service} onChange={(e) => setV({ ...v, service: e.target.value })}><option value="">Tous services</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
        <AiFiche titre={v.title} service={v.service} description={v.description} onDraft={(description) => setV((cur) => ({ ...cur, description }))} />
        <TextArea label="Description (missions, profil recherché)" rows={v.description.length > 300 ? 12 : 4} maxLength={4000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.open} onChange={(e) => setV({ ...v, open: e.target.checked })} /> Poste ouvert aux candidatures</label>
      </div>
    </Modal>
  );
}

/** Rédaction de la fiche de poste par l'IA (Edge Function recrutement-ai). */
function AiFiche({ titre, service, description, onDraft }: { titre: string; service: string; description: string; onDraft: (d: string) => void }) {
  const [consignes, setConsignes] = useState('');
  const [improve, setImprove] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('recrutement-ai', { body: {
        titre, service: service || null, consignes, actuel: improve ? description : '' } });
      if (err) throw new Error(await invokeError(err));
      const d = (data as { description?: string } | null)?.description;
      if (!d) throw new Error('Réponse vide. Réessayez.');
      setPrevious(description); onDraft(d);
    } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };
  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-2/50 p-3">
      <p className="flex items-center gap-2 text-sm font-medium"><Sparkles className="h-4 w-4" /> Rédaction assistée</p>
      <TextArea label="Consignes pour l’IA (facultatif)" rows={2} maxLength={2000} placeholder="Ex. : poste de nuit, permis B exigé, ton dynamique…" value={consignes} onChange={(e) => setConsignes(e.target.value)} />
      {description.trim() && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={improve} onChange={(e) => setImprove(e.target.checked)} /> Partir de la description actuelle</label>}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!titre.trim() || busy} onClick={run}><Sparkles /> {busy ? 'Rédaction…' : 'Rédiger la fiche avec l’IA'}</Button>
        {previous !== null && !busy && <Button size="sm" variant="secondary" onClick={() => { onDraft(previous); setPrevious(null); }}><Undo2 /> Annuler la rédaction IA</Button>}
      </div>
      {!titre.trim() && <p className="text-xs text-muted">Saisissez d’abord l’intitulé du poste.</p>}
    </div>
  );
}

interface Analyse { resume: string; pointsForts: string[]; pointsAttention: string[]; questions: string[]; avis: string }

/** Analyse de la candidature par l'IA : aide à la décision (résumé, points, questions d'entretien). */
function AiAnalyse({ appId, onSaved }: { appId: string; onSaved: () => Promise<unknown> | void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<{ analyse: Analyse; note: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('recrutement-ai', { body: { candidature: appId } });
      if (err) throw new Error(await invokeError(err));
      const d = data as { analyse?: Analyse; note?: string } | null;
      if (!d?.analyse || !d.note) throw new Error('Réponse vide. Réessayez.');
      setRes({ analyse: d.analyse, note: d.note }); setSaved(false);
    } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };
  const list = (t: string, items: string[], ordered = false) => items.length > 0 && (
    <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">{t}</p>
      {ordered ? <ol className="ml-5 list-decimal space-y-0.5">{items.map((i, k) => <li key={k}>{i}</li>)}</ol>
        : <ul className="ml-5 list-disc space-y-0.5">{items.map((i, k) => <li key={k}>{i}</li>)}</ul>}</div>);
  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-2/50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex flex-1 items-center gap-2 font-medium"><Sparkles className="h-4 w-4" /> Analyse par l’IA</p>
        <Button size="sm" variant={res ? 'secondary' : 'primary'} loading={busy} onClick={run}><Sparkles /> {res ? 'Relancer' : 'Analyser la candidature'}</Button>
      </div>
      {!res && !error && <p className="text-xs text-muted">Résumé, points forts, points d’attention et questions d’entretien adaptées au poste. Aide à la décision uniquement : c’est vous qui décidez.</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {res && <div className="space-y-2">
        <p>{res.analyse.resume}</p>
        {list('Points forts', res.analyse.pointsForts)}
        {list('Points d’attention', res.analyse.pointsAttention)}
        {list('Questions d’entretien', res.analyse.questions, true)}
        {res.analyse.avis && <p className="rounded-lg bg-surface px-2 py-1.5"><strong>Avis :</strong> {res.analyse.avis}</p>}
        <Button size="sm" variant="secondary" disabled={saved} onClick={async () => {
          try { unwrap(await supabase.rpc('application_note_add', { p_id: appId, p_body: res.note })); setSaved(true); toast('success', 'Analyse ajoutée aux notes internes'); await onSaved(); }
          catch (e) { toast('danger', errorMessage(e)); }
        }}>{saved ? 'Ajoutée aux notes' : 'Ajouter aux notes internes'}</Button>
      </div>}
    </div>
  );
}

function ApplicationModal({ app, openings, services, grades, onClose, onDone }: { app: Application; openings: Opening[]; services: { id: string; name: string }[]; grades: { id: string; name: string }[]; onClose: () => void; onDone: () => Promise<void> }) {
  const { can } = useAuth();
  const toast = useToast();
  const notes = useQuery(async () => unwrap(await supabase.from('application_notes').select('*').eq('application_id', app.id).order('created_at')) as { id: string; author_name: string; body: string; created_at: string }[], [app.id]);
  const [note, setNote] = useState('');
  const [action, setAction] = useState<'entretien' | 'refus' | 'embauche' | null>(null);
  const [v, setV] = useState({ at: '', time: '21:00', text: '', service: openings.find((o) => o.id === app.opening_id)?.service_id ?? '', grade: '', position: openings.find((o) => o.id === app.opening_id)?.title ?? '' });
  const closed = ['acceptee', 'refusee', 'retiree'].includes(app.status);
  const run = async (fn: () => PromiseLike<{ error: unknown }>, msg: string) => { try { unwrap(await fn() as never); toast('success', msg); await onDone(); } catch (e) { toast('danger', errorMessage(e)); } };
  return (
    <Modal open size="lg" title={`${app.first_name} ${app.last_name.toUpperCase()} — ${app.ref}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2"><Pill tone={APP_STATUS[app.status].t}>{APP_STATUS[app.status].l}</Pill>
          <span className="text-sm text-muted">{openings.find((o) => o.id === app.opening_id)?.title ?? 'Candidature spontanée'} · {formatDate(app.created_at)} · Discord {app.discord_id}</span></div>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted">Naissance</dt><dd>{app.birth_date ? formatDate(app.birth_date) : '—'}</dd></div>
          <div><dt className="text-xs text-muted">Téléphone</dt><dd>{app.phone ?? '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-muted">Disponibilités</dt><dd>{app.availability ?? '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-muted">Motivation</dt><dd className="whitespace-pre-wrap">{app.motivation}</dd></div>
          {app.experience && <div className="sm:col-span-2"><dt className="text-xs text-muted">Expérience</dt><dd className="whitespace-pre-wrap">{app.experience}</dd></div>}
          {app.interview_at && <div className="sm:col-span-2"><dt className="text-xs text-muted">Entretien</dt><dd>{formatDateTime(app.interview_at)} {app.interview_note ? `— ${app.interview_note}` : ''}</dd></div>}
        </dl>
        {!closed && <div className="flex flex-wrap gap-2">
          {app.status === 'nouvelle' && <Button size="sm" variant="secondary" onClick={() => run(() => supabase.rpc('application_set_status', { p_id: app.id, p_status: 'en_examen', p_note: null, p_interview_at: null }), 'Candidature en examen')}>Mettre en examen</Button>}
          <Button size="sm" variant="secondary" onClick={() => setAction('entretien')}>Convoquer en entretien</Button>
          {can({ all: ['rh.write'] }) && <Button size="sm" onClick={() => setAction('embauche')}><UserPlus /> Recruter</Button>}
          <Button size="sm" variant="danger" onClick={() => setAction('refus')}>Ne pas retenir</Button>
        </div>}
        {action === 'entretien' && <div className="grid gap-2 rounded-lg bg-surface-2 p-3 sm:grid-cols-3">
          <TextField label="Date" type="date" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} />
          <TextField label="Heure" type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} />
          <TextField label="Lieu / consignes" value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} />
          <Button className="sm:col-span-3" disabled={!v.at} onClick={() => run(() => supabase.rpc('application_set_status', { p_id: app.id, p_status: 'entretien', p_note: v.text || null, p_interview_at: new Date(`${v.at}T${v.time}:00`).toISOString() }), 'Candidat convoqué')}>Envoyer la convocation</Button>
        </div>}
        {action === 'refus' && <div className="space-y-2 rounded-lg bg-surface-2 p-3">
          <TextArea label="Message au candidat (facultatif)" rows={2} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} />
          <Button variant="danger" onClick={() => run(() => supabase.rpc('application_set_status', { p_id: app.id, p_status: 'refusee', p_note: v.text || null, p_interview_at: null }), 'Candidature non retenue')}>Confirmer</Button>
        </div>}
        {action === 'embauche' && <div className="grid gap-2 rounded-lg bg-surface-2 p-3 sm:grid-cols-3">
          <SelectField label="Service" value={v.service} onChange={(e) => setV({ ...v, service: e.target.value })}><option value="">—</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
          <SelectField label="Grade" value={v.grade} onChange={(e) => setV({ ...v, grade: e.target.value })}><option value="">—</option>{grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</SelectField>
          <TextField label="Poste" value={v.position} onChange={(e) => setV({ ...v, position: e.target.value })} />
          <p className="text-xs text-muted sm:col-span-3">Crée la fiche agent (identité, Discord, arrivée aujourd’hui). Il restera à valider son compte et à établir son contrat.</p>
          <Button className="sm:col-span-3" onClick={() => run(() => supabase.rpc('application_hire', { p_id: app.id, p_service: v.service || null, p_grade: v.grade || null, p_position: v.position || null }), 'Fiche agent créée')}><UserPlus /> Recruter</Button>
        </div>}
        <AiAnalyse appId={app.id} onSaved={() => notes.reload()} />
        <div>
          <p className="field-label">Notes internes</p>
          <ul className="space-y-1 text-sm">{(notes.data ?? []).map((n) => <li key={n.id} className="whitespace-pre-wrap rounded bg-surface-2 px-2 py-1"><span className="text-xs text-muted">{n.author_name} · {formatDateTime(n.created_at)}</span><br />{n.body}</li>)}</ul>
          <div className="mt-2 flex gap-2"><div className="flex-1"><TextField label="Ajouter une note" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <Button className="self-end" disabled={!note.trim()} onClick={async () => { try { unwrap(await supabase.rpc('application_note_add', { p_id: app.id, p_body: note })); setNote(''); await notes.reload(); } catch (e) { toast('danger', errorMessage(e)); } }}>Ajouter</Button></div>
        </div>
      </div>
    </Modal>
  );
}

/** Page de candidature hors du menu : accessible à tout compte connecté, même en attente. */
export function CandidatureStandalone() {
  const { loading, session } = useAuth();
  if (loading) return <FullPageSpinner />;
  if (!session) return <Navigate to="/connexion" replace state={{ from: '/candidature' }} />;
  return (
    <div className="min-h-screen bg-canvas p-4">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-3"><Brand /><Link to="/" className="text-sm text-primary hover:underline">Retour</Link></div>
        <CandidaturePage />
      </div>
    </div>
  );
}
