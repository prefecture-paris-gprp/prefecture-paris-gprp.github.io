import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthProvider';

export function ForbiddenPage() {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const done = useRef(false);
  // Droits accordés depuis l'ouverture du site : on les recharge une fois
  // automatiquement (la page s'affiche d'elle-même si l'accès est désormais permis).
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void refresh?.();
  }, [refresh]);
  return (
    <div className="space-y-3">
      <Alert tone="danger" title="Accès refusé">Vous ne disposez pas des permissions nécessaires pour consulter cette page.
        Si elles viennent de vous être attribuées, actualisez vos droits.</Alert>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" loading={busy} onClick={async () => { setBusy(true); try { await refresh?.(); } finally { setBusy(false); } }}>Actualiser mes droits</Button>
        <Link to="/" className="text-sm text-primary underline">Retour au tableau de bord</Link>
      </div>
    </div>
  );
}
export { NotFoundPage } from './NotFoundPage';
