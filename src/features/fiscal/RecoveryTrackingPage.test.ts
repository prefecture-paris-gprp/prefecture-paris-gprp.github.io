import { describe, expect, it } from 'vitest';
import { since } from './RecoveryTrackingPage';

describe('since', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  it('passé et futur', () => {
    expect(since('2026-12-08T07:00:00Z', now)).toBe('il y a 2 j 5 h');
    expect(since('2026-12-10T14:30:00Z', now)).toBe('dans 2 h 30');
    expect(since('2026-12-10T11:55:00Z', now)).toBe('il y a 5 min');
  });
});
