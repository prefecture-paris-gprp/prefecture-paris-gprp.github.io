import { Check, Sparkles, X } from 'lucide-react';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import type { ChatMessage } from './api';

const STATUS = { fait: ['Effectuée', 'success'], annule: ['Annulée', 'neutral'], echec: ['Non effectuée', 'danger'] } as const;

/** Action proposée par l'assistant : détails exacts de ce qui sera fait, puis Confirmer / Annuler. */
export function ActionCard({ m, busy, onConfirm, onCancel }: {
  m: ChatMessage; busy?: boolean; onConfirm?: () => void; onCancel?: () => void;
}) {
  const a = m.action!;
  const st = m.action_status && m.action_status !== 'propose' ? STATUS[m.action_status] : null;
  return (
    <div className="mt-1.5 w-full max-w-[85%] rounded-xl border border-primary/40 bg-primary-soft/40 p-2.5 text-sm">
      <p className="flex items-start gap-1.5 font-medium"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{a.titre}</p>
      <dl className="mt-1.5 space-y-1 text-xs">{a.details.map(([k, v], i) => (
        <div key={i}><dt className="inline text-muted">{k} : </dt><dd className="inline whitespace-pre-wrap break-words">{v}</dd></div>))}</dl>
      {st ? <p className="mt-2"><Badge tone={st[1]}>{st[0]}</Badge></p>
        : onConfirm && <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" loading={busy} onClick={onConfirm}><Check /> Confirmer</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}><X /> Annuler</Button>
        </div>}
    </div>
  );
}
