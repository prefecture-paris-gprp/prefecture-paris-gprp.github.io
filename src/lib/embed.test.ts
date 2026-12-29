import { parseEmbed } from './embed';

const own = 'https://prefecture-paris-gprp.github.io';
describe('contenu intégré (iframe)', () => {
  it('code <iframe> d’un site : adresse et hauteur', () => {
    expect(parseEmbed('<iframe src="https://www.google.com/maps/embed?pb=1&amp;x=2" width="600" height="450" style="border:0;" allowfullscreen=""></iframe>', own))
      .toEqual({ src: 'https://www.google.com/maps/embed?pb=1&x=2', height: 450 });
    expect(parseEmbed('<iframe src="https://docs.google.com/document/d/abc/pub?embedded=true"></iframe>', own)?.height).toBe(400);
    expect(parseEmbed('<iframe src="https://x.fr/a" height="9999"></iframe>', own)?.height).toBe(1200);
  });
  it('adresse YouTube → lecteur intégré', () => {
    expect(parseEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42', own)?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42');
    expect(parseEmbed('https://youtu.be/dQw4w9WgXcQ', own)?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });
  it('refusé : http, javascript, le site lui-même, adresse ordinaire, code incomplet', () => {
    expect(parseEmbed('<iframe src="http://x.fr/a"></iframe>', own)).toBeNull();
    expect(parseEmbed('<iframe src="javascript:alert(1)"></iframe>', own)).toBeNull();
    expect(parseEmbed(`<iframe src="${own}/admin"></iframe>`, own)).toBeNull();
    expect(parseEmbed('https://exemple.fr/page', own)).toBeNull();
    expect(parseEmbed('Voir <iframe src="https://x.fr"></iframe> ici', own)).toBeNull();
  });
});
