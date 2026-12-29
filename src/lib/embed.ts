// Contenu intégré (iframe) dans les textes : vidéo, carte, document partagé…
// Accepte le code <iframe> fourni par le site (« Intégrer », « Partager ») ou une
// adresse YouTube. Seules les adresses https d'un autre site sont acceptées ; l'iframe
// est isolée (sandbox) et ne peut ni lire le site ni s'y substituer.

export interface Embed { src: string; height: number }

const MIN_H = 120, MAX_H = 1200, DEFAULT_H = 400;

function youtube(u: URL): string | null {
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' && u.pathname === '/watch') id = u.searchParams.get('v');
  else if (host === 'youtube.com' && /^\/(shorts|live)\//.test(u.pathname)) id = u.pathname.split('/')[2] ?? null;
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const t = Number.parseInt(u.searchParams.get('t') ?? '', 10);
  return `https://www.youtube-nocookie.com/embed/${id}${t > 0 ? `?start=${t}` : ''}`;
}

/** Iframe à afficher pour ce texte (code <iframe> ou adresse), ou null. */
export function parseEmbed(input: string, ownOrigin = typeof window !== 'undefined' ? window.location.origin : ''): Embed | null {
  const raw = input.trim();
  let src: string | null = null; let height = DEFAULT_H;
  const tag = /^<iframe\b([^>]*)>\s*(<\/iframe>)?$/i.exec(raw);
  if (tag) {
    const attrs = tag[1]!;
    src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? null;
    const h = Number.parseInt(/\bheight\s*=\s*["']?(\d{2,4})/i.exec(attrs)?.[1] ?? '', 10);
    if (h) height = h;
    if (src) src = src.replace(/&amp;/g, '&');
  } else if (/^https:\/\/\S+$/i.test(raw)) {
    src = raw;
  }
  if (!src) return null;
  let u: URL;
  try { u = new URL(src); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (ownOrigin && u.origin === ownOrigin) return null;
  const yt = youtube(u);
  if (!tag && !yt) return null;  // une adresse seule n'est intégrée que pour YouTube (sinon c'est un lien)
  return { src: yt ?? u.toString(), height: Math.min(MAX_H, Math.max(MIN_H, height)) };
}

/** Attributs de l'iframe : isolée, sans accès au site. */
export const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation';
export const EMBED_ALLOW = 'fullscreen; picture-in-picture; encrypted-media; clipboard-write';
