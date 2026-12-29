import { useEffect, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Eraser, Heading1, Heading2, Heading3, Frame, Highlighter, Italic, Link2, List, ListOrdered,
  Minus, Quote, Redo2, Strikethrough, Underline as UnderlineIcon, Undo2,
} from 'lucide-react';
import { COLORS, FONTS, HIGHLIGHTS, richExtensions, sanitizeDoc, SIZES } from './extensions';
import { parseEmbed } from '@/lib/embed';

function Btn({ on, label, onClick, children, disabled }: { on?: boolean; label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-ink [&>svg]:h-4 [&>svg]:w-4 disabled:opacity-40 ${on ? 'bg-primary-soft text-primary' : 'hover:bg-surface-2'}`}>{children}</button>
  );
}
const Sep = () => <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />;

function Toolbar({ editor }: { editor: Editor }) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); editor.on('transaction', f); return () => { editor.off('transaction', f); }; }, [editor]);
  const style = editor.getAttributes('textStyle') as { fontFamily?: string; fontSize?: string; color?: string };
  const c = () => editor.chain().focus();
  const [panel, setPanel] = useState<'couleur' | 'surligner' | null>(null);
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 border-b border-border bg-surface px-2 py-1.5">
      <select aria-label="Police" className="h-8 max-w-[150px] rounded-md border border-border bg-surface px-1 text-sm" value={style.fontFamily ?? ''}
        onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}>
        {FONTS.map((f) => <option key={f.label} value={f.value ?? ''} style={{ fontFamily: f.value ?? undefined }}>{f.label}</option>)}
      </select>
      <select aria-label="Taille" className="h-8 w-[74px] rounded-md border border-border bg-surface px-1 text-sm" value={style.fontSize ?? ''}
        onChange={(e) => c().setMark('textStyle', { fontSize: e.target.value || null }).removeEmptyTextStyle().run()}>
        <option value="">Taille</option>{SIZES.map((s) => <option key={s} value={s}>{parseInt(s)}</option>)}
      </select>
      <Sep />
      <Btn label="Gras" on={editor.isActive('bold')} onClick={() => c().toggleBold().run()}><Bold /></Btn>
      <Btn label="Italique" on={editor.isActive('italic')} onClick={() => c().toggleItalic().run()}><Italic /></Btn>
      <Btn label="Souligné" on={editor.isActive('underline')} onClick={() => c().toggleUnderline().run()}><UnderlineIcon /></Btn>
      <Btn label="Barré" on={editor.isActive('strike')} onClick={() => c().toggleStrike().run()}><Strikethrough /></Btn>
      <span className="relative">
        <Btn label="Couleur du texte" on={panel === 'couleur'} onClick={() => setPanel(panel === 'couleur' ? null : 'couleur')}>
          <span className="flex flex-col items-center text-sm font-bold leading-none">A<span className="mt-0.5 h-1 w-4 rounded" style={{ background: style.color ?? '#111827' }} /></span>
        </Btn>
        {panel === 'couleur' && <Palette colors={COLORS} onPick={(v) => { (v ? c().setColor(v) : c().unsetColor()).run(); setPanel(null); }} custom />}
      </span>
      <span className="relative">
        <Btn label="Surligner" on={editor.isActive('highlight') || panel === 'surligner'} onClick={() => setPanel(panel === 'surligner' ? null : 'surligner')}><Highlighter /></Btn>
        {panel === 'surligner' && <Palette colors={HIGHLIGHTS} onPick={(v) => { (v ? c().setHighlight({ color: v }) : c().unsetHighlight()).run(); setPanel(null); }} />}
      </span>
      <Sep />
      <Btn label="Titre 1" on={editor.isActive('heading', { level: 1 })} onClick={() => c().toggleHeading({ level: 1 }).run()}><Heading1 /></Btn>
      <Btn label="Titre 2" on={editor.isActive('heading', { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 /></Btn>
      <Btn label="Titre 3" on={editor.isActive('heading', { level: 3 })} onClick={() => c().toggleHeading({ level: 3 }).run()}><Heading3 /></Btn>
      <Sep />
      <Btn label="Liste à puces" on={editor.isActive('bulletList')} onClick={() => c().toggleBulletList().run()}><List /></Btn>
      <Btn label="Liste numérotée" on={editor.isActive('orderedList')} onClick={() => c().toggleOrderedList().run()}><ListOrdered /></Btn>
      <Btn label="Citation" on={editor.isActive('blockquote')} onClick={() => c().toggleBlockquote().run()}><Quote /></Btn>
      <Btn label="Ligne de séparation" onClick={() => c().setHorizontalRule().run()}><Minus /></Btn>
      <Sep />
      <Btn label="Aligner à gauche" on={editor.isActive({ textAlign: 'left' })} onClick={() => c().setTextAlign('left').run()}><AlignLeft /></Btn>
      <Btn label="Centrer" on={editor.isActive({ textAlign: 'center' })} onClick={() => c().setTextAlign('center').run()}><AlignCenter /></Btn>
      <Btn label="Aligner à droite" on={editor.isActive({ textAlign: 'right' })} onClick={() => c().setTextAlign('right').run()}><AlignRight /></Btn>
      <Btn label="Justifier" on={editor.isActive({ textAlign: 'justify' })} onClick={() => c().setTextAlign('justify').run()}><AlignJustify /></Btn>
      <Sep />
      <Btn label="Lien" on={editor.isActive('link')} onClick={() => {
        const prev = editor.getAttributes('link').href as string | undefined;
        const url = window.prompt('Adresse du lien (https://…), vide pour retirer', prev ?? 'https://');
        if (url === null) return;
        if (!url.trim() || url.trim() === 'https://') c().extendMarkRange('link').unsetLink().run();
        else if (/^(https?:\/\/|mailto:)/i.test(url.trim())) c().extendMarkRange('link').setLink({ href: url.trim() }).run();
      }}><Link2 /></Btn>
      <Btn label="Intégrer une vidéo, une carte ou un document (iframe)" onClick={() => {
        const code = window.prompt('Collez le code <iframe> fourni par le site (bouton « Intégrer » ou « Partager ») ou une adresse YouTube');
        if (code === null) return;
        const e = parseEmbed(code);
        if (!e) { window.alert('Code non reconnu : il faut un code <iframe> avec une adresse https, ou une adresse YouTube.'); return; }
        c().insertContent({ type: 'embed', attrs: { src: e.src, height: e.height } }).run();
      }}><Frame /></Btn>
      <Btn label="Effacer la mise en forme" onClick={() => c().unsetAllMarks().clearNodes().run()}><Eraser /></Btn>
      <Sep />
      <Btn label="Annuler" disabled={!editor.can().undo()} onClick={() => c().undo().run()}><Undo2 /></Btn>
      <Btn label="Rétablir" disabled={!editor.can().redo()} onClick={() => c().redo().run()}><Redo2 /></Btn>
    </div>
  );
}

function Palette({ colors, onPick, custom }: { colors: string[]; onPick: (v: string | null) => void; custom?: boolean }) {
  return (
    <div className="absolute left-0 top-9 z-20 w-[196px] rounded-lg border border-border bg-surface p-2 shadow-lg">
      <div className="grid grid-cols-6 gap-1.5">
        {colors.map((v) => <button key={v} type="button" aria-label={`Appliquer ${v}`} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(v)}
          className="h-6 w-6 rounded-full ring-1 ring-border" style={{ background: v }} />)}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <button type="button" className="text-primary underline" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(null)}>Aucune</button>
        {custom && <label className="flex items-center gap-1">Autre <input type="color" className="h-6 w-8" onChange={(e) => onPick(e.target.value)} /></label>}
      </div>
    </div>
  );
}

/** Zone de saisie mise en forme ; `onChange` reçoit le document JSON. */
export function RichEditor({ value, onChange, placeholder }: { value: JSONContent; onChange: (doc: JSONContent) => void; placeholder?: string }) {
  const editor = useEditor({
    extensions: richExtensions(),
    content: sanitizeDoc(value),
    editorProps: { attributes: { class: 'rich-content min-h-[260px] px-4 py-3 outline-none', 'aria-label': placeholder ?? 'Texte' } },
    onUpdate: ({ editor: e }) => onChange(e.getJSON()),
  });
  if (!editor) return null;
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface focus-within:ring-2 focus-within:ring-primary/30">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}

/** Affichage en lecture seule (mêmes règles que la saisie). */
export function RichView({ value }: { value: JSONContent }) {
  const editor = useEditor({ extensions: richExtensions(), content: sanitizeDoc(value), editable: false, editorProps: { attributes: { class: 'rich-content' } } }, [JSON.stringify(value)]);
  return editor ? <EditorContent editor={editor} /> : null;
}
