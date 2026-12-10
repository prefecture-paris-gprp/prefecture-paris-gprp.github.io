import { useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Bold, Heading, List, Pilcrow, Plus, ScrollText, Trash2, Type } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/Field';
import { parseSections, parseVisaItems, roman, sectionsText, VISA_KINDS, visasText, type Section, type VisaItem, type VisaKind } from './arreteText';

type Keyed<T> = T & { key: string };
const key = () => Math.random().toString(36).slice(2);
const withKeys = <T,>(xs: T[]): Keyed<T>[] => xs.map((x) => ({ ...x, key: key() }));
const strip = <T,>(xs: Keyed<T>[]): T[] => xs.map(({ key: _k, ...rest }) => rest as T);

const input = 'h-9 w-full min-w-0 rounded-lg border border-border bg-surface px-2.5 text-sm outline-none focus:border-primary';
const area = 'w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-sm leading-relaxed outline-none focus:border-primary';

function Tools({ index, count, onMove, onRemove, label }: { index: number; count: number; onMove: (to: number) => void; onRemove: () => void; label: string }) {
  return (
    <div className="flex shrink-0 gap-0.5">
      <Button size="sm" variant="ghost" aria-label={`Monter ${label}`} disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp /></Button>
      <Button size="sm" variant="ghost" aria-label={`Descendre ${label}`} disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown /></Button>
      <Button size="sm" variant="ghost" className="text-danger" aria-label={`Supprimer ${label}`} onClick={onRemove}><Trash2 /></Button>
    </div>
  );
}

function move<T>(xs: T[], from: number, to: number): T[] {
  const next = [...xs]; const [x] = next.splice(from, 1); next.splice(to, 0, x!); return next;
}

/** Bascule « blocs » / « texte brut » (pour coller un arrêté entier). */
function Frame({ label, raw, onRaw, children, rawEditor }: { label: string; raw: boolean; onRaw: (v: boolean) => void; children: ReactNode; rawEditor: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="field-label">{label}</p>
        <button type="button" className="inline-flex items-center gap-1 text-xs text-primary" onClick={() => onRaw(!raw)}>
          {raw ? <><ScrollText className="h-3.5 w-3.5" /> Éditer par blocs</> : <><Type className="h-3.5 w-3.5" /> Coller un texte</>}
        </button>
      </div>
      {raw ? rawEditor : children}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Visas et considérants
// -----------------------------------------------------------------------------
const KIND_LABEL: Record<VisaKind, string> = { VU: 'VU', CONSIDÉRANT: 'CONSIDÉRANT', 'SUR proposition': 'SUR proposition', 'APRÈS avis': 'APRÈS avis', '': 'Texte libre' };
const KIND_PLACEHOLDER: Record<VisaKind, string> = {
  VU: 'le Code de la sécurité intérieure, notamment ses articles L. 211-1 et suivants ;',
  CONSIDÉRANT: 'que … ;', 'SUR proposition': 'du Secrétaire général de la Zone de Défense et de Sécurité de Paris ;',
  'APRÈS avis': 'de … ;', '': 'Texte du visa',
};

export function VisasEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [items, setItems] = useState<Keyed<VisaItem>[]>(() => withKeys(parseVisaItems(value)));
  const [raw, setRaw] = useState(false);
  const last = useRef<HTMLTextAreaElement | null>(null);
  const update = (next: Keyed<VisaItem>[]) => { setItems(next); onChange(visasText(strip(next))); };
  const add = (kind: VisaKind) => {
    // Les VU avant les CONSIDÉRANT, « SUR proposition » en dernier
    const order = (k: VisaKind) => (k === 'VU' ? 0 : k === 'CONSIDÉRANT' ? 1 : k === 'SUR proposition' || k === 'APRÈS avis' ? 2 : 1);
    let at = items.length;
    while (at > 0 && order(items[at - 1]!.kind) > order(kind)) at -= 1;
    const next = [...items]; next.splice(at, 0, { kind, text: '', key: key() });
    update(next);
    window.setTimeout(() => last.current?.focus(), 0);
  };
  return (
    <Frame label="Visas et considérants" raw={raw} onRaw={(r) => { if (!r) setItems(withKeys(parseVisaItems(value))); setRaw(r); }}
      rawEditor={<TextArea label="Visas (un par ligne)" rows={8} maxLength={20000} value={value} onChange={(e) => onChange(e.target.value)} />}>
      <p className="text-xs text-muted">Sous « Le Préfet de police, ». Le mot d’introduction est mis en gras.</p>
      {items.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted">Aucun visa : ajoutez-en avec les boutons ci-dessous.</p>}
      <ol className="space-y-2">{items.map((v, i) => (
        <li key={v.key} className="rounded-lg border border-border bg-surface-2/40 p-2">
          <div className="flex items-center gap-2">
            <select aria-label="Type de visa" className={`${input} w-auto font-semibold`} value={v.kind}
              onChange={(e) => update(items.map((x) => (x.key === v.key ? { ...x, kind: e.target.value as VisaKind } : x)))}>
              {VISA_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            <span className="flex-1" />
            <Tools index={i} count={items.length} label="le visa" onMove={(to) => update(move(items, i, to))} onRemove={() => update(items.filter((x) => x.key !== v.key))} />
          </div>
          <textarea aria-label={`Visa ${i + 1}`} rows={2} className={`${area} mt-2`} value={v.text} placeholder={KIND_PLACEHOLDER[v.kind]}
            ref={(el) => { if (i === items.length - 1 || !v.text) last.current = el; }}
            onChange={(e) => update(items.map((x) => (x.key === v.key ? { ...x, text: e.target.value } : x)))} />
        </li>))}</ol>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => add('VU')}><Plus /> VU</Button>
        <Button size="sm" variant="secondary" onClick={() => add('CONSIDÉRANT')}><Plus /> CONSIDÉRANT</Button>
        <Button size="sm" variant="secondary" onClick={() => add('SUR proposition')}><Plus /> SUR proposition</Button>
        <Button size="sm" variant="ghost" onClick={() => add('')}><Plus /> Autre</Button>
      </div>
    </Frame>
  );
}

// -----------------------------------------------------------------------------
// Dispositif : titres, articles, paragraphes
// -----------------------------------------------------------------------------
function ContentArea({ value, onChange, label, placeholder, focus }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; focus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  /** Insère à la position du curseur (nouvelle ligne si besoin). */
  const insert = (before: string, after = '', line = false) => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length; const end = el?.selectionEnd ?? value.length;
    const sel = value.slice(start, end);
    const pre = line && start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    const next = value.slice(0, start) + pre + before + sel + after + value.slice(end);
    onChange(next);
    const pos = start + pre.length + before.length + sel.length;
    window.setTimeout(() => { el?.focus(); el?.setSelectionRange(pos, pos); }, 0);
  };
  return (
    <div className="mt-2">
      <div className="mb-1 flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onClick={() => insert('- ', '', true)}><List /> Puce</Button>
        <Button size="sm" variant="ghost" onClick={() => insert('\n\n')}><Pilcrow /> Paragraphe</Button>
        <Button size="sm" variant="ghost" onClick={() => insert('**', '**')}><Bold /> Gras</Button>
      </div>
      <textarea ref={ref} aria-label={label} rows={Math.min(14, Math.max(3, value.split('\n').length + 1))} className={area} value={value}
        placeholder={placeholder} autoFocus={focus} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function DispositifEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [items, setItems] = useState<Keyed<Section>[]>(() => withKeys(parseSections(value)));
  const [raw, setRaw] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const update = (next: Keyed<Section>[]) => { setItems(next); onChange(sectionsText(strip(next))); };
  const patch = (k: string, p: Partial<Section>) => update(items.map((x) => (x.key === k ? ({ ...x, ...p } as Keyed<Section>) : x)));
  const add = (s: Section) => { const k = key(); setFresh(k); update([...items, { ...s, key: k }]); };

  let t = 0; let a = 0;
  return (
    <Frame label="Dispositif (après « ARRÊTE : »)" raw={raw} onRaw={(r) => { if (!r) setItems(withKeys(parseSections(value))); setRaw(r); }}
      rawEditor={<TextArea label="Texte du dispositif" rows={16} maxLength={40000} value={value} onChange={(e) => onChange(e.target.value)}
        hint={<>Lignes <code>TITRE …</code> et <code>ARTICLE …</code> : intitulés ; <code>- élément</code> : puces ; <code>**gras**</code>.</>} />}>
      <p className="text-xs text-muted">Commence sur une nouvelle page. Titres et articles sont numérotés automatiquement.</p>
      {items.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted">Ajoutez un titre ou directement un article.</p>}
      <ol className="space-y-2">{items.map((s, i) => {
        const tools = <Tools index={i} count={items.length} label={s.type === 'titre' ? 'le titre' : s.type === 'article' ? 'l’article' : 'le paragraphe'}
          onMove={(to) => update(move(items, i, to))} onRemove={() => update(items.filter((x) => x.key !== s.key))} />;
        if (s.type === 'titre') {
          t += 1;
          return (
            <li key={s.key} className="rounded-lg border border-primary/40 bg-primary-soft/40 p-2">
              <div className="flex items-center gap-2">
                <span className="shrink-0 font-serif text-sm font-bold">TITRE {roman(t)} —</span>
                <input aria-label={`Intitulé du titre ${roman(t)}`} className={`${input} font-serif font-semibold uppercase`} value={s.title} autoFocus={fresh === s.key}
                  placeholder="DISPOSITIONS GÉNÉRALES" onChange={(e) => patch(s.key, { title: e.target.value })} />
                {tools}
              </div>
            </li>);
        }
        if (s.type === 'article') {
          a += 1;
          return (
            <li key={s.key} className="rounded-lg border border-border p-2 sm:ml-3">
              <div className="flex items-center gap-2">
                <span className="shrink-0 font-serif text-sm font-bold">ARTICLE {a} —</span>
                <input aria-label={`Intitulé de l’article ${a}`} className={`${input} font-serif font-semibold`} value={s.title} autoFocus={fresh === s.key}
                  placeholder="Objet et durée d’application" onChange={(e) => patch(s.key, { title: e.target.value })} />
                {tools}
              </div>
              <ContentArea label={`Texte de l’article ${a}`} value={s.content} onChange={(c) => patch(s.key, { content: c })}
                placeholder="Le présent arrêté …" />
            </li>);
        }
        return (
          <li key={s.key} className="rounded-lg border border-dashed border-border p-2 sm:ml-3">
            <div className="flex items-center gap-2"><span className="flex-1 text-xs font-semibold text-muted">Paragraphe libre</span>{tools}</div>
            <ContentArea label="Paragraphe libre" value={s.content} onChange={(c) => patch(s.key, { content: c })} placeholder="Texte" focus={fresh === s.key} />
          </li>);
      })}</ol>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => add({ type: 'titre', title: '' })}><Heading /> Titre</Button>
        <Button size="sm" onClick={() => add({ type: 'article', title: '', content: '' })}><Plus /> Article</Button>
        <Button size="sm" variant="ghost" onClick={() => add({ type: 'texte', content: '' })}><Pilcrow /> Paragraphe libre</Button>
      </div>
    </Frame>
  );
}
