// Badge cosmétique de l'Opération Jean Binocle sur « Mon espace » (seule trace
// permanente prévue, visible uniquement si l'opération a été terminée).
import { useEffect, useState } from 'react';
import { Award } from 'lucide-react';
import { BADGES, duration, jb } from './api';

export function JbProfileBadge() {
  const [b, setB] = useState<Awaited<ReturnType<typeof jb.badge>>>(null);
  useEffect(() => { let alive = true; jb.badge().then((x) => { if (alive) setB(x); }).catch(() => undefined); return () => { alive = false; }; }, []);
  if (!b) return null;
  const meta = BADGES[b.badge];
  return (
    <span title={`Opération Jean Binocle terminée en ${duration(b.seconds)}`}
      className={`inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br px-2.5 py-1 text-xs font-bold shadow-sm ${meta.tone}`}>
      <Award className="h-3.5 w-3.5" />{meta.label}
    </span>
  );
}
