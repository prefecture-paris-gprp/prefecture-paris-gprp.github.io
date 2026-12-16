import { describe, expect, it } from 'vitest';
import { safeName } from './Attachments';
import { formatSiren } from '@/lib/format';

describe('pièces jointes et identifiants', () => {
  it('nettoie les noms de fichier', () => {
    expect(safeName('Relevé de compte (mars).pdf')).toBe('Releve_de_compte_mars_.pdf');
    expect(safeName('../../x.png')).toBe('.._.._x.png');
    expect(safeName('###')).toBe('fichier');
  });
  it('met en forme SIREN et SIRET', () => {
    expect(formatSiren('732829320')).toBe('732 829 320');
    expect(formatSiren('73282932000074')).toBe('732 829 320 00074');
    expect(formatSiren(null)).toBe('—');
  });
});
