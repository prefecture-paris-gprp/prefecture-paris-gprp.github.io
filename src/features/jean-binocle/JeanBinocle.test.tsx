import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const auth = { session: { user: { id: 'u1' } } as unknown, isStaff: true, viewAs: null as unknown, profile: { rp_name: 'Test' } };
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth }));
const { JeanBinocle } = await import('./JeanBinocle');

const STATE = {
  active: true, eligible: true,
  progress: { status: 'en_cours', chapter: 1, chapters_done: [], found: [], items: [], codes: [], solved: [], viewed: [], hints_used: 0, wrong: 0, false_leads: 0,
    badge: null, started_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', finished_at: null, log: [], total_traces: 9, total_documents: 17 },
  nodes: [{ key: 'c1', kind: 'chapitre', chapter: 1, title: 'Le signal de détresse', route: null, open: true, done: false, content: { goal: 'But', intro: 'Intro' } },
    { key: 't_note', kind: 'trace', chapter: 1, title: 'Note', route: '/informations', open: true, done: false, content: { art: 'postit' } }],
};

function setup(path = '/') {
  return render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <img src="/logo.png" alt="logo" /><JeanBinocle /></MemoryRouter>);
}

describe('Opération Jean Binocle', () => {
  beforeEach(() => { rpc.mockReset(); localStorage.clear(); auth.isStaff = true; auth.viewAs = null; });

  it('mode coupé : rien affiché, aucune requête', () => {
    const { container } = setup();
    expect(container.querySelector('.jb-root, [data-jb]')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('7 touches rapides sur le logo ouvrent le signal (sans requête)', async () => {
    setup();
    const logo = screen.getByAltText('logo');
    for (let i = 0; i < 6; i++) fireEvent.click(logo);
    expect(screen.queryByText(/Canal 404/)).toBeNull();
    fireEvent.click(logo);
    expect(await screen.findByText(/Canal 404/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('hors personnel ou en « voir comme » : désactivé', () => {
    auth.isStaff = false;
    setup();
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByAltText('logo'));
    expect(document.querySelector('.jb-term')).toBeNull();
  });

  it('mode actif : indice affiché sur sa page, quitter retire tout et conserve la progression', async () => {
    localStorage.setItem('jb-mode:u1', '1');
    localStorage.setItem('jb-seen:u1', '1');
    rpc.mockResolvedValue({ data: STATE, error: null });
    setup('/informations');
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('jb_state', undefined));
    expect(await screen.findByLabelText('Objet suspect')).toBeTruthy();
    expect(document.querySelector('style[data-jb]')).not.toBeNull();
    await act(async () => { fireEvent.click(screen.getAllByText(/QUITTER/)[0]!); });
    expect(document.querySelector('.jb-root')).toBeNull();
    expect(document.querySelector('style[data-jb]')).toBeNull();
    expect(localStorage.getItem('jb-mode:u1')).toBeNull();
    expect(rpc).not.toHaveBeenCalledWith('jb_reset', undefined);
  });
});
