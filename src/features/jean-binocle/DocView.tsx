// Rendu des documents fictifs du jeu (déclarations, factures, mails, notes…).
import { Fragment, useState, type ReactNode } from 'react';
import type { Block, Doc } from './api';
import { Art } from './Art';

/** [[x]] = lettre surlignée ; **x** = gras. */
export function Rich({ x }: { x: string }) {
  const parts = x.split(/(\[\[[^\]]+\]\]|\*\*[^*]+\*\*)/g);
  return <>{parts.map((p, i) => p.startsWith('[[') ? <mark key={i} className="jb-hl">{p.slice(2, -2)}</mark>
    : p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>)}</>;
}

export function Blocks({ blocks, render }: { blocks: Block[]; render?: (b: Block) => ReactNode }) {
  return <>{blocks.map((b, i) => <Fragment key={i}>{render?.(b) ?? <BlockView b={b} />}</Fragment>)}</>;
}

function Reveal({ label, x }: { label: string; x: string }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" className={`jb-reveal jb-hand my-2 block w-full text-left ${on ? 'jb-reveal-on' : ''}`} onClick={() => setOn(true)} aria-label={on ? x : label}>
      {on ? x : <span className="text-[13px] text-white [text-shadow:0_1px_2px_#000]">{label}</span>}
    </button>
  );
}

function Redact({ x }: { x: string }) {
  const [peek, setPeek] = useState(false);
  return <div className="jb-redact" title={x} onClick={() => setPeek((v) => !v)}>{peek ? <span className="px-2 text-[11px] text-[#999]">{x}</span> : ' '.repeat(40)}</div>;
}

export function BlockView({ b }: { b: Block }) {
  const x = String(b.x ?? '');
  switch (b.t) {
    case 'h': return <h4 className="mb-1 mt-4 text-sm font-bold uppercase tracking-wide">{x}</h4>;
    case 'p': return <p className="my-2 leading-relaxed"><Rich x={x} /></p>;
    case 'hand': return <p className="jb-hand my-2 text-[16px] leading-[26px]"><Rich x={x} /></p>;
    case 'margin': return <p className="jb-hand jb-margin">{x}</p>;
    case 'sign': return <p className="jb-hand mt-4 text-right text-xl">{x}</p>;
    case 'stamp': return <div><span className={`jb-stamp ${b.tone === 'blue' ? 'jb-stamp-blue' : 'jb-stamp-red'}`}>{x}</span></div>;
    case 'redact': return <Redact x={x} />;
    case 'kv': return <dl className="jb-kv">{(b.rows as string[][]).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>;
    case 'list': return <ul className="my-2 list-disc pl-5">{(b.items as string[]).map((it) => <li key={it}>{it}</li>)}</ul>;
    case 'table': return (
      <div className="overflow-x-auto"><table className="jb-table">
        <thead><tr>{(b.head as string[]).map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{(b.rows as string[][]).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={r[0] === 'TOTAL' || r[0] === 'NET À PAYER' ? 'font-bold' : ''}>{c}</td>)}</tr>)}</tbody>
      </table></div>);
    case 'mail': return (
      <div className="jb-mail text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3"><strong>{String(b.subject)}</strong><span className="text-xs text-gray-500">{String(b.date)}</span></div>
        <div className="mb-2 text-xs text-gray-500">De : {String(b.from)} · À : {String(b.to)}</div>
        <p className="whitespace-pre-line">{x}</p>
      </div>);
    case 'reveal': return <Reveal label={String(b.label)} x={x} />;
    case 'cipher': return <p className="jb-cipher my-3">{x}</p>;
    case 'doodle': return <div className="mx-auto my-4 w-40 opacity-80"><Art art={String(b.art)} /></div>;
    case 'img': return <figure className="my-3"><Art art={String(b.art)} /><figcaption className="mt-1 text-xs text-gray-500">{String(b.caption ?? '')}</figcaption></figure>;
    default: return null;
  }
}

/** Document « papier » complet. */
export function Paper({ doc, children }: { doc: Doc; children?: ReactNode }) {
  const style = doc.style ?? 'officiel';
  const paperStyle = style === 'mails' || style === 'navigateur' || style === 'note' ? 'officiel' : style;
  return (
    <article className={`jb-paper jb-paper-${paperStyle} ${style === 'manuscrit' || style === 'postit' ? '' : 'jb-type'} mx-auto max-w-2xl text-[14px]`}>
      {(doc.title || doc.ref) && (
        <header className={style === 'postit' || style === 'manuscrit' ? 'mb-3' : 'jb-paper-head'}>
          {doc.ref && <p className="jb-ref">{doc.ref}</p>}
          {doc.title && <h3 className={style === 'postit' || style === 'manuscrit' ? 'jb-hand text-lg' : 'text-base sm:text-lg'}>{doc.title}</h3>}
        </header>
      )}
      <Blocks blocks={doc.blocks ?? []} />
      {children}
    </article>
  );
}
