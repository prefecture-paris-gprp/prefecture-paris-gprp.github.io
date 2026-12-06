import { Fragment } from 'react';
import { Link } from 'react-router-dom';

/** Texte d'un message : retours à la ligne conservés, chemins du site (/mes-contrats) cliquables. */
export function ChatText({ body, onNavigate, inverse = false }: { body: string; onNavigate?: () => void; inverse?: boolean }) {
  const parts = body.split(/((?:^|(?<=[\s(«]))\/[a-z0-9][a-z0-9\-/]*(?:\?[a-z0-9=&-]+)?)/gi);
  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((p, i) => /^\/[a-z0-9]/i.test(p)
        ? <Link key={i} to={p.replace(/[.,;:!?)]+$/, '')} onClick={onNavigate} className={`font-medium underline ${inverse ? 'text-inherit' : 'text-primary'}`}>{p}</Link>
        : <Fragment key={i}>{p}</Fragment>)}
    </span>
  );
}
