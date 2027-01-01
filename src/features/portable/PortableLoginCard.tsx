import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Alert } from '@/components/ui/Feedback';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/errors';

/** Identifiant et mot de passe de la version portable, pour se reconnecter après un redémarrage du serveur. */
export function PortableLoginCard() {
  const toast = useToast();
  const q = useQuery(async () => unwrap(await supabase.rpc('portable_login_status')) as { login: string | null; locked_until: string | null }, []);
  const [edit, setEdit] = useState(false);
  const [login, setLogin] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const current = q.data?.login ?? null;
  const open = () => { setLogin(current ?? ''); setPass(''); setPass2(''); setError(null); setEdit(true); };
  const save = async () => {
    if (pass !== pass2) { setError('Les deux mots de passe ne sont pas identiques.'); return; }
    setBusy(true); setError(null);
    try { unwrap(await supabase.rpc('portable_login_set', { p_login: login, p_password: pass })); toast('success', 'Identifiant enregistré'); setEdit(false); await q.reload(); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Identifiant de connexion" description="Pour se reconnecter sur le téléphone sans nouveau code, même après un redémarrage du serveur." icon={<UserRound />}>
      {q.data?.locked_until && <div className="mb-3"><Alert tone="warning">Connexion bloquée jusqu’à {formatDateTime(q.data.locked_until)} après plusieurs mots de passe erronés.</Alert></div>}
      {!edit ? (
        <div className="space-y-3 text-sm">
          {current ? <p>Identifiant : <span className="font-mono font-semibold">{current}</span></p>
            : <p className="text-muted">Aucun identifiant. Créez-en un : sur le téléphone, choisissez « Identifiant » et saisissez-le avec votre mot de passe.</p>}
          <div className="flex flex-wrap gap-2">
            <Button onClick={open}>{current ? 'Modifier' : 'Créer mon identifiant'}</Button>
            {current && <Button variant="secondary" onClick={() => setDel(true)}>Supprimer</Button>}
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <TextField label="Identifiant" value={login} maxLength={32} autoComplete="username" placeholder="ex. agent.martin"
            hint="3 à 32 caractères : lettres, chiffres, point, tiret, tiret bas." onChange={(e) => setLogin(e.target.value.toLowerCase())} />
          <TextField label="Mot de passe" type="password" value={pass} maxLength={72} autoComplete="new-password" hint="8 caractères minimum. Ne réutilisez pas un mot de passe d’un autre site." onChange={(e) => setPass(e.target.value)} />
          <TextField label="Confirmer le mot de passe" type="password" value={pass2} maxLength={72} autoComplete="new-password" onChange={(e) => setPass2(e.target.value)} />
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={login.length < 3 || pass.length < 8}>Enregistrer</Button>
            <Button type="button" variant="secondary" onClick={() => setEdit(false)}>Annuler</Button>
          </div>
        </form>
      )}
      <ConfirmDialog open={del} title="Supprimer l’identifiant" message="Vous ne pourrez plus vous connecter au téléphone avec cet identifiant. Les appareils déjà connectés le restent."
        confirmLabel="Supprimer" tone="danger" onClose={() => setDel(false)}
        onConfirm={async () => { unwrap(await supabase.rpc('portable_login_delete')); toast('success', 'Identifiant supprimé'); await q.reload(); }} />
    </Card>
  );
}
