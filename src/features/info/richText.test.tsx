import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { RichText } from './api';

describe('mise en forme des informations', () => {
  it('gras, italique, titres, listes, liens ; aucun HTML interprété', () => {
    const { container } = render(<RichText text={'# Objet\nRappel : **tenue** *obligatoire*.\n- badge\n- arme\n\nVoir https://exemple.fr/doc. <script>alert(1)</script>'} />);
    expect(container.querySelector('h3')?.textContent).toBe('Objet');
    expect(container.querySelector('strong')?.textContent).toBe('tenue');
    expect(container.querySelector('em')?.textContent).toBe('obligatoire');
    expect([...container.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['badge', 'arme']);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://exemple.fr/doc');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });
});

describe('contenu intégré dans une information', () => {
  it('code <iframe> seul sur sa ligne : cadre isolé ; ailleurs : texte', () => {
    const { container } = render(<RichText text={'Plan :\n\n<iframe src="https://www.google.com/maps/embed?pb=1" height="300"></iframe>\n\nFin <iframe src="https://x.fr"></iframe>'} />);
    const frames = container.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    expect(frames[0]!.getAttribute('src')).toBe('https://www.google.com/maps/embed?pb=1');
    expect(frames[0]!.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frames[0]!.style.height).toBe('300px');
  });
});
