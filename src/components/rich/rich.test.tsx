import { describe, expect, it } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { RichView } from './RichEditor';
import { isEmptyDoc } from './extensions';

const doc = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 2, textAlign: 'center' }, content: [{ type: 'text', text: 'Article 1' }] },
  { type: 'paragraph', content: [
    { type: 'text', text: 'Rouge', marks: [{ type: 'bold' }, { type: 'underline' }, { type: 'textStyle', attrs: { color: '#b91c1c', fontFamily: 'Georgia, serif', fontSize: '20px' } }] },
    { type: 'text', text: ' piège', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
    { type: 'text', text: ' lien', marks: [{ type: 'link', attrs: { href: 'https://exemple.fr' } }] },
  ] },
  { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Badge' }] }] }] },
  { type: 'script', content: [{ type: 'text', text: 'x' }] },
] };

describe('texte mis en forme', () => {
  it('affiche titres, gras, souligné, couleur, police, taille, puces ; bloque les liens dangereux', async () => {
    const { container } = render(<RichView value={doc} />);
    await waitFor(() => expect(container.querySelector('h2')).not.toBeNull());
    expect(container.querySelector('h2')?.getAttribute('style')).toContain('text-align: center');
    const span = container.querySelector('strong u span, u strong span, strong span, span[style*="color"]') as HTMLElement;
    expect(container.innerHTML).toMatch(/color: (#b91c1c|rgb\(185, 28, 28\))/);
    expect(container.innerHTML).toContain('font-family: Georgia');
    expect(container.innerHTML).toContain('font-size: 20px');
    expect(span).not.toBeNull();
    expect(container.querySelector('u')).not.toBeNull();
    expect(container.querySelector('ul li')?.textContent).toBe('Badge');
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://exemple.fr']);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });
  it('document vide', () => {
    expect(isEmptyDoc({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(true);
    expect(isEmptyDoc(doc)).toBe(false);
  });
});

describe('contenu intégré dans le texte mis en forme', () => {
  it('iframe https gardée et isolée ; adresse non https retirée', async () => {
    const d = { type: 'doc', content: [
      { type: 'embed', attrs: { src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', height: 360 } },
      { type: 'embed', attrs: { src: 'javascript:alert(1)', height: 360 } },
      { type: 'paragraph', content: [{ type: 'text', text: 'Fin' }] },
    ] };
    const { container } = render(<RichView value={d} />);
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    const frames = container.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    expect(frames[0]!.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frames[0]!.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });
});
