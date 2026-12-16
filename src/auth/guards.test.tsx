import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { Profile } from '@/types/db';
import { satisfies } from './permissions';

const state: { profile: Profile | null; perms: Set<string>; companies: unknown[]; session: unknown } = {
  profile: null, perms: new Set(), companies: [], session: null,
};
vi.mock('./AuthProvider', () => ({
  useAuth: () => ({
    loading: false, session: state.session, profile: state.profile, permissions: state.perms, companies: state.companies, associations: [], budgetAccounts: [], convoys: [],
    can: (c: Parameters<typeof satisfies>[1]) => state.profile?.status === 'approved' && satisfies(state.perms, c),
  }),
}));
const { RequirePermission, RequireSession } = await import('./guards');

const profile = (status: Profile['status']): Profile => ({
  id: 'u', discord_id: '123456789', discord_username: 'x', avatar_url: null, photo_path: null, rp_name: 'X', status,
  grade_id: null, service_id: null, approved_at: null, created_at: '2026-01-01',
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/connexion" element={<p>page connexion</p>} />
        <Route path="/en-attente" element={<p>page attente</p>} />
        <Route path="/acces-bloque" element={<p>page bloquée</p>} />
        <Route element={<RequireSession />}>
          <Route path="/" element={<p>tableau de bord</p>} />
          <Route path="/entreprise/:id" element={<p>espace entreprise</p>} />
          <Route element={<RequirePermission check={{ any: ['admin.users'] }} />}>
            <Route path="/admin/comptes" element={<p>gestion des comptes</p>} />
          </Route>
          <Route element={<RequirePermission check={{ any: ['finance.read'] }} />}>
            <Route path="/entreprises" element={<p>liste des entreprises</p>} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('gardes de routes', () => {
  beforeEach(() => { state.session = { user: { id: 'u' } }; state.perms = new Set(); state.companies = []; });

  it('sans session : redirection vers la connexion', () => {
    state.session = null; state.profile = null;
    renderAt('/admin/comptes');
    expect(screen.getByText('page connexion')).toBeInTheDocument();
  });
  it('compte en attente : écran d’attente', () => {
    state.profile = profile('pending');
    renderAt('/');
    expect(screen.getByText('page attente')).toBeInTheDocument();
  });
  it('compte suspendu : écran explicite', () => {
    state.profile = profile('suspended');
    renderAt('/entreprises');
    expect(screen.getByText('page bloquée')).toBeInTheDocument();
  });
  it('accès direct à une route interdite : refus', () => {
    state.profile = profile('approved'); state.perms = new Set(['rh.read']);
    renderAt('/admin/comptes');
    expect(screen.getByText('Accès refusé')).toBeInTheDocument();
    expect(screen.queryByText('gestion des comptes')).not.toBeInTheDocument();
  });
  it('données financières refusées sans permission financière', () => {
    state.profile = profile('approved'); state.perms = new Set(['admin.users']);
    renderAt('/entreprises');
    expect(screen.queryByText('liste des entreprises')).not.toBeInTheDocument();
  });
  it('permission accordée : accès', () => {
    state.profile = profile('approved'); state.perms = new Set(['admin.users']);
    renderAt('/admin/comptes');
    expect(screen.getByText('gestion des comptes')).toBeInTheDocument();
  });
  it('dirigeant en attente côté Préfecture : accès à son espace entreprise uniquement', () => {
    state.profile = profile('pending'); state.companies = [{ company_id: 'c1' }];
    renderAt('/entreprise/c1');
    expect(screen.getByText('espace entreprise')).toBeInTheDocument();
  });
});
