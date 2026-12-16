import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import type { PermissionCheck } from './permissions';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { ForbiddenPage } from '@/pages/ForbiddenPage';

/** Exige une session. Redirige vers l'écran adapté au statut du compte. */
export function RequireSession() {
  const { loading, session, profile, companies, associations, budgetAccounts, convoys } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!session) return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  if (!profile) return <FullPageSpinner />;
  if (['suspended', 'refused', 'revoked'].includes(profile.status)) return <Navigate to="/acces-bloque" replace />;
  // Un compte en attente sans espace entreprise, service public ni convoyage attend l'approbation.
  if (profile.status === 'pending' && companies.length === 0 && associations.length === 0 && budgetAccounts.length === 0 && convoys.length === 0) return <Navigate to="/en-attente" replace />;
  return <Outlet />;
}

/** Exige un compte Préfecture approuvé (+ permissions). Défense en profondeur :
 *  la base de données refuse de toute façon les données non autorisées. */
export function RequirePermission({ check }: { check?: PermissionCheck }) {
  const { profile, can } = useAuth();
  if (profile?.status !== 'approved') return <ForbiddenPage />;
  if (check && !can(check)) return <ForbiddenPage />;
  return <Outlet />;
}
