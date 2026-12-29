// Éditeur de texte mis en forme (TipTap) : mêmes extensions pour la saisie et
// l'affichage. Le contenu est enregistré en JSON (jamais en HTML) : seuls les
// éléments connus ci-dessous peuvent apparaître.
import { Extension, Node, mergeAttributes, type JSONContent } from '@tiptap/core';
import { EMBED_ALLOW, EMBED_SANDBOX, parseEmbed } from '@/lib/embed';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import TextAlign from '@tiptap/extension-text-align';
import Link from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';

/** Taille du texte (attribut du style de texte). */
export const FontSize = Extension.create({
  name: 'fontSize',
  addGlobalAttributes() {
    return [{
      types: ['textStyle'],
      attributes: {
        fontSize: {
          default: null,
          parseHTML: (el) => (/^\d{1,2}px$/.test(el.style.fontSize) ? el.style.fontSize : null),
          renderHTML: (attrs) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
        },
      },
    }];
  },
});

export const FONTS: { label: string; value: string | null }[] = [
  { label: 'Police par défaut', value: null },
  { label: 'Serif (Georgia)', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", serif' },
  { label: 'Arial', value: 'Arial, sans-serif' },
  { label: 'Verdana', value: 'Verdana, sans-serif' },
  { label: 'Courier (machine à écrire)', value: '"Courier New", monospace' },
  { label: 'Manuscrite', value: '"Dancing Script", cursive' },
];
export const SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'];
export const COLORS = ['#111827', '#4b5563', '#1f3a8a', '#2563eb', '#0e7490', '#047857', '#4d7c0f', '#b45309', '#c2410c', '#b91c1c', '#be185d', '#7c3aed'];
export const HIGHLIGHTS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fecaca', '#e9d5ff', '#fed7aa'];

const safeHref = (href: string) => /^(https?:\/\/|mailto:)/i.test(href);

/** Contenu intégré (iframe isolée) : seule une adresse https d'un autre site est gardée. */
export const EmbedNode = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  addAttributes() {
    return { src: { default: null }, height: { default: 400 } };
  },
  parseHTML() { return [{ tag: 'iframe[src]', getAttrs: (el) => { const e = parseEmbed((el as HTMLElement).outerHTML); return e ? { src: e.src, height: e.height } : false; } }]; },
  renderHTML({ HTMLAttributes }) {
    const e = parseEmbed(`<iframe src="${String(HTMLAttributes.src ?? '')}" height="${Number(HTMLAttributes.height) || 400}"></iframe>`);
    if (!e) return ['p', {}, ''];
    return ['iframe', mergeAttributes({ src: e.src, title: 'Contenu intégré', loading: 'lazy', sandbox: EMBED_SANDBOX, allow: EMBED_ALLOW, allowfullscreen: 'true',
      referrerpolicy: 'strict-origin-when-cross-origin', class: 'rich-embed', style: `width: 100%; height: ${e.height}px` })];
  },
});

export function richExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
    Underline, TextStyle, Color, FontFamily, FontSize,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Highlight.configure({ multicolor: true }),
    Link.configure({ openOnClick: false, autolink: true, protocols: ['https', 'http', 'mailto'], validate: safeHref,
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } }),
    EmbedNode,
  ];
}

export const EMPTY_DOC: JSONContent = { type: 'doc', content: [] };
export const isEmptyDoc = (d: JSONContent | null | undefined) => !d?.content?.some((n) => (n.content?.length ?? 0) > 0 || n.type === 'horizontalRule');

const NODES = new Set(['doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule', 'hardBreak', 'codeBlock', 'embed']);
const MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'textStyle', 'highlight', 'link']);
/** Retire tout élément inconnu (et les liens non https/mailto) avant affichage. */
export function sanitizeDoc(doc: JSONContent | null | undefined): JSONContent {
  const clean = (n: JSONContent): JSONContent | null => {
    if (!n || typeof n !== 'object' || !n.type || !NODES.has(n.type)) return null;
    if (n.type === 'embed') {
      const e = parseEmbed(`<iframe src="${String(n.attrs?.src ?? '').replace(/"/g, '')}" height="${Number(n.attrs?.height) || 400}"></iframe>`);
      return e ? { type: 'embed', attrs: { src: e.src, height: e.height } } : null;
    }
    const out: JSONContent = { ...n };
    if (n.marks) out.marks = n.marks.filter((m) => MARKS.has(m.type) && (m.type !== 'link' || safeHref(String(m.attrs?.href ?? ''))));
    if (n.content) out.content = n.content.map(clean).filter((x): x is JSONContent => x !== null);
    return out;
  };
  return (doc && doc.type === 'doc' ? clean(doc) : null) ?? EMPTY_DOC;
}
