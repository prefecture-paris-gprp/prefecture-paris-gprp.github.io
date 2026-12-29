import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Building2, Clock3, Landmark, LogOut, Pencil, RefreshCw, Send, ShieldCheck, ShieldOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { errorMessage } from '@/lib/errors';
import { TextArea, TextField } from '@/components/ui/Field';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { Avatar } from '@/components/ui/Avatar';
import { Brand } from '@/components/layout/AppShell';
import type { Profile } from '@/types/db';

function Shell({ title, icon, tone, children }: { title: string; icon: React.ReactNode; tone: 'info' | 'danger'; children: React.ReactNode }) {
  const { signOut, profile, refresh } = useAuth();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-canvas p-4">
      <Brand />
      <div className="w-full max-w-lg rounded-xl border border-border bg-surface p-8 shadow-card">
        <span className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full ${tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-primary-soft text-primary'} [&_svg]:h-6 [&_svg]:w-6`}>{icon}</span>
        <h1 className="text-xl font-semibold">{title}</h1>
        <div className="mt-4 space-y-3">{children}</div>
        <div className="mt-6 flex items-center gap-3 rounded-lg bg-surface-2 p-3">
          <Avatar name={profile?.discord_username} fallbackUrl={profile?.avatar_url} size="md" />
          <div className="min-w-0 text-sm leading-tight">
            <p className="truncate font-medium">{profile?.discord_username ?? 'Compte Discord'}</p>
            <p className="truncate font-mono text-xs text-muted">{profile?.discord_id ?? 'identifiant non transmis par Discord'}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void refresh()}><RefreshCw /> Actualiser</Button>
          <Button variant="ghost" onClick={() => void signOut()}><LogOut /> Se déconnecter</Button>
        </div>
      </div>
    </div>
  );
}

export function PendingPage() {
  const { loading, session, profile, companies, associations, budgetAccounts, convoys, refresh } = useAuth();
  const [editing, setEditing] = useState(false);
  const [requesting, setRequesting] = useState(false);
  if (loading) return <FullPageSpinner />;
  if (!session) return <Navigate to="/connexion" replace />;
  if (profile && (profile.status !== 'pending' || companies.length > 0 || associations.length > 0 || budgetAccounts.length > 0 || convoys.length > 0)) return <Navigate to="/" replace />;
  // Citoyen : pas de demande d'accès, l'espace citoyen suffit (contact, démarches, rendez-vous).
  if (profile && profile.access_kind === 'citoyen' && !profile.requested_at && !editing) return <Navigate to="/citoyens" replace />;
  if (profile && !profile.requested_at && !editing && !requesting) {
    return (
      <Shell title="Bienvenue" icon={<Send />} tone="info">
        <p className="text-sm text-muted">Votre compte Discord est reconnu. Que souhaitez-vous faire ?</p>
        <Link to="/citoyens/contact" className="block rounded-xl border-2 border-primary bg-primary-soft/40 p-4 hover:bg-primary-soft">
          <p className="flex items-center gap-2 font-semibold"><Landmark className="h-5 w-5 text-primary" /> Je suis un citoyen</p>
          <p className="mt-1 text-sm text-muted">Écrire à la Préfecture, faire une démarche ou prendre rendez-vous. Aucune demande d’accès : il suffit d’envoyer la carte d’identité de votre personnage.</p>
        </Link>
        <button type="button" onClick={() => setRequesting(true)} className="block w-full rounded-xl border border-border p-4 text-left hover:bg-surface-2">
          <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-muted" /> Personnel, entreprise ou service public</p>
          <p className="mt-1 text-sm text-muted">Agent de la Préfecture, dirigeant d’entreprise ou membre d’un service public : faire une demande d’accès.</p>
        </button>
      </Shell>
    );
  }
  if (profile && (!profile.requested_at || editing)) {
    return (
      <Shell title="Demande d’accès" icon={<Send />} tone="info">
        <RequestForm initial={profile} onDone={async () => { setEditing(false); await refresh(); }} onCancel={profile.requested_at ? () => setEditing(false) : () => setRequesting(false)} />
      </Shell>
    );
  }
  const company = profile?.access_kind === 'entreprise';
  const service = profile?.access_kind === 'service';
  return (
    <Shell title="Demande d’accès en attente" icon={<Clock3 />} tone="info">
      <div className="rounded-lg border border-border p-3 text-sm">
        <p className="font-medium">{profile?.first_name} {profile?.last_name?.toUpperCase()}</p>
        <p className="text-muted">{company ? <>Accès dirigeant d’entreprise — {profile?.company_name}</> : service ? <>Accès service public — {profile?.company_name}</> : 'Accès Préfecture'}</p>
        <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline" onClick={() => setEditing(true)}><Pencil className="h-3 w-3" /> Modifier ma demande</button>
      </div>
      <p className="text-sm text-muted">
        {service
          ? 'Les Finances publiques vont rattacher votre compte à votre service. Vous verrez alors son budget et pourrez faire des demandes de moyens.'
          : company
          ? 'Les Finances publiques vont rattacher votre compte à votre entreprise. Vous accéderez alors à ses informations, à vos déclarations et à votre imposition.'
          : 'Un administrateur doit approuver votre demande ; votre fiche sera alors créée et un grade et un service vous seront attribués.'}
        {' '}Cette page se met à jour dès l’approbation (bouton « Actualiser »).
      </p>
      {!company && !service && <p className="text-sm">Vous souhaitez rejoindre la Préfecture ? <Link to="/candidature" className="font-medium text-primary underline">Déposer une candidature</Link></p>}
      {!profile?.discord_id && (
        <Alert tone="warning">Discord n’a pas transmis votre identifiant : votre compte ne pourra pas être approuvé.
          Reconnectez-vous en autorisant le partage de l’identité.</Alert>)}
    </Shell>
  );
}

export function RequestForm({ initial, onDone, onCancel, extra = false }: { initial: Profile; onDone: () => Promise<void>; onCancel?: () => void; extra?: boolean }) {
  const [v, setV] = useState(extra
    ? { first: initial.first_name ?? '', last: initial.last_name ?? '', kind: initial.extra_kind ?? '', company: initial.extra_company ?? '', note: initial.extra_note ?? '' }
    : { first: initial.first_name ?? '', last: initial.last_name ?? '', kind: initial.access_kind ?? '', company: initial.company_name ?? '', note: initial.request_note ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = v.first.trim() && v.last.trim() && v.kind && (v.kind === 'prefecture' || v.company.trim().length >= 2);
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try {
        unwrap(await supabase.rpc('request_access', { p_first_name: v.first, p_last_name: v.last, p_kind: v.kind,
          p_company: v.kind !== 'prefecture' ? v.company : null, p_note: v.note || null }));
        await onDone();
      } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
    }}>
      <p className="text-sm text-muted">Votre compte Discord est reconnu. Indiquez votre identité en jeu et le type d’accès demandé.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Prénom" required autoComplete="given-name" value={v.first} onChange={(e) => setV({ ...v, first: e.target.value })} maxLength={80} />
        <TextField label="Nom" required autoComplete="family-name" value={v.last} onChange={(e) => setV({ ...v, last: e.target.value })} maxLength={80} />
      </div>
      <fieldset>
        <legend className="field-label">Accès demandé <span className="text-danger">*</span></legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {([['prefecture', 'Préfecture', 'Agent ou personnel de la Préfecture', <ShieldCheck key="p" />], ['entreprise', 'Entreprise', 'Dirigeant d’une entreprise', <Building2 key="e" />],
            ['service', 'Service public', 'Police, gendarmerie, SAMU, pompiers…', <Landmark key="s" />]] as const).map(([k, label, hint, icon]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm [&_svg]:h-5 [&_svg]:w-5 ${v.kind === k ? 'border-primary bg-primary-soft' : 'border-border'}`}>
              <input type="radio" name="kind" className="sr-only" checked={v.kind === k} onChange={() => setV({ ...v, kind: k })} />
              <span className="text-primary">{icon}</span>
              <span><span className="block font-medium">{label}</span><span className="text-xs text-muted">{hint}</span></span>
            </label>))}
        </div>
      </fieldset>
      {v.kind === 'entreprise' && <TextField label="Nom de l’entreprise" required value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} maxLength={120} />}
      {v.kind === 'service' && <TextField label="Service public" required value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} maxLength={120} placeholder="Police nationale, SAMU…" />}
      <TextArea label="Message (facultatif)" rows={2} maxLength={500} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })}
        placeholder={v.kind === 'entreprise' ? 'Activité, numéro d’entreprise…' : 'Service souhaité, recruteur…'} />
      {err && <Alert tone="danger">{err}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={!valid}><Send /> {(extra ? initial.extra_requested_at : initial.requested_at) ? 'Mettre à jour ma demande' : 'Envoyer ma demande'}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  );
}

const LABELS: Record<string, { title: string; text: string }> = {
  suspended: { title: 'Compte suspendu', text: 'Votre accès a été suspendu par l’administration. Rapprochez-vous de la Direction.' },
  refused: { title: 'Demande refusée', text: 'Votre demande d’accès a été refusée.' },
  revoked: { title: 'Accès révoqué', text: 'Votre accès a été révoqué. Les données vous concernant sont conservées.' },
};

export function BlockedPage() {
  const { loading, session, profile } = useAuth();
  if (loading) return <FullPageSpinner />;
  if (!session) return <Navigate to="/connexion" replace />;
  const info = profile ? LABELS[profile.status] : undefined;
  if (!info) return <Navigate to="/" replace />;
  return <Shell title={info.title} icon={<ShieldOff />} tone="danger"><p className="text-sm text-muted">{info.text}</p></Shell>;
}

/** Demande d'accès complémentaire d'un compte déjà approuvé par son rôle Discord. */
export function ExtraRequestPage() {
  const { profile, refresh } = useAuth();
  const [done, setDone] = useState(false);
  if (!profile) return <FullPageSpinner />;
  if (!profile.approved_by_role) return <Navigate to="/" replace />;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Demande d’accès</h1>
      <Alert tone="info">Votre compte a été validé grâce à votre rôle Discord. Si vous avez besoin d’un autre accès (Préfecture, entreprise, service public), faites-en la demande ici :
        votre accès actuel reste inchangé en attendant la réponse.</Alert>
      {profile.extra_requested_at && !done && <Alert tone="success">Demande envoyée le {new Date(profile.extra_requested_at).toLocaleString('fr-FR')}. Vous pouvez la modifier ci-dessous.</Alert>}
      {done ? <Alert tone="success" title="Demande envoyée">L’administration a été prévenue.</Alert>
        : <div className="rounded-xl border border-border bg-surface p-5"><RequestForm extra initial={profile} onDone={async () => { await refresh(); setDone(true); }} /></div>}
    </div>
  );
}

/** Première arrivée d'un compte approuvé par son rôle Discord : prénom, nom et grade obligatoires. */
export function RoleIdentityForm() {
  const { profile, refresh } = useAuth();
  const [v, setV] = useState({ first: profile?.first_name ?? '', last: profile?.last_name ?? '', grade: profile?.external_grade ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = v.first.trim() && v.last.trim() && v.grade.trim().length >= 2;
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-border bg-surface p-6 shadow-card">
      <h1 className="mb-1 text-xl font-semibold">Bienvenue{profile?.company_name ? ` — ${profile.company_name}` : ''}</h1>
      <p className="mb-4 text-sm text-muted">Votre accès a été validé grâce à votre rôle Discord. Indiquez votre identité en jeu et votre grade pour continuer.</p>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { unwrap(await supabase.rpc('role_identity_save', { p_first_name: v.first, p_last_name: v.last, p_grade: v.grade })); await refresh(); }
        catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Prénom" required autoComplete="given-name" value={v.first} onChange={(e) => setV({ ...v, first: e.target.value })} maxLength={80} />
          <TextField label="Nom" required autoComplete="family-name" value={v.last} onChange={(e) => setV({ ...v, last: e.target.value })} maxLength={80} />
        </div>
        <TextField label="Grade" required value={v.grade} onChange={(e) => setV({ ...v, grade: e.target.value })} maxLength={80} placeholder="Ex. : Brigadier-chef, Lieutenant…" />
        {err && <Alert tone="danger">{err}</Alert>}
        <Button type="submit" loading={busy} disabled={!valid}><Send /> Continuer</Button>
      </form>
    </div>
  );
}
