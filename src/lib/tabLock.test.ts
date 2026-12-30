import { describe, expect, it, vi } from 'vitest';
import { tabLock } from './supabase';

describe('verrou de session propre à l’onglet', () => {
  it('exécute les opérations l’une après l’autre', async () => {
    const order: string[] = [];
    const a = tabLock('k1', -1, async () => { order.push('a1'); await new Promise((r) => setTimeout(r, 20)); order.push('a2'); return 1; });
    const b = tabLock('k1', -1, async () => { order.push('b'); return 2; });
    expect(await Promise.all([a, b])).toEqual([1, 2]);
    expect(order).toEqual(['a1', 'a2', 'b']);
  });

  it('une opération en échec libère le verrou', async () => {
    await expect(tabLock('k2', -1, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await tabLock('k2', -1, async () => 'ok')).toBe('ok');
  });

  it('une opération bloquée (appli suspendue) ne bloque pas les suivantes au-delà de 15 s', async () => {
    vi.useFakeTimers();
    void tabLock('k3', -1, () => new Promise(() => undefined));
    const next = tabLock('k3', -1, async () => 'repris');
    await vi.advanceTimersByTimeAsync(15_001);
    expect(await next).toBe('repris');
    vi.useRealTimers();
  });
});
