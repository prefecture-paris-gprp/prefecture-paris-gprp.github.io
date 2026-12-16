import { useEffect, useRef, type ReactNode } from 'react';
import { Bot, Headset } from 'lucide-react';
import type { ChatMessage } from './api';
import { ChatText } from './ChatText';
import { AttachmentLinks } from '@/components/ui/Attachments';

const hour = (s: string) => new Date(s).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

/** Fil de messages. « mine » : messages alignés à droite (la personne côté bulle, le conseiller côté Espace chatbot). */
export function MessageList({ messages, mine, userName, onNavigate, after, empty, renderAction }: {
  messages: ChatMessage[]; mine: 'user' | 'staff'; userName?: string; onNavigate?: () => void; after?: ReactNode; empty?: ReactNode;
  /** Carte d'action proposée par l'assistant (sous son message). */
  renderAction?: (m: ChatMessage) => ReactNode;
}) {
  const end = useRef<HTMLDivElement>(null);
  const last = `${messages.at(-1)?.id}:${messages.at(-1)?.action_status ?? ''}`;
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [last, after]);
  return (
    <div className="space-y-2.5">
      {messages.length === 0 && empty}
      {messages.map((m) => {
        if (m.sender === 'systeme') return <p key={m.id} className="px-2 text-center text-xs text-muted"><ChatText body={m.body} onNavigate={onNavigate} /></p>;
        const right = mine === 'user' ? m.sender === 'user' : m.sender === 'conseiller';
        const label = m.sender === 'bot' ? 'Assistant' : m.sender === 'conseiller' ? `Conseiller${m.author_name ? ` · ${m.author_name}` : ''}`
          : mine === 'staff' ? (userName ?? m.author_name ?? 'Utilisateur') : 'Vous';
        return (
          <div key={m.id} className={`flex flex-col ${right ? 'items-end' : 'items-start'}`}>
            <span className="mb-0.5 flex items-center gap-1 px-1 text-[11px] text-muted">
              {m.sender === 'bot' && <Bot className="h-3 w-3" aria-hidden />}
              {m.sender === 'conseiller' && <Headset className="h-3 w-3" aria-hidden />}
              {label} · {hour(m.created_at)}
            </span>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${right ? 'rounded-br-md bg-primary text-primary-ink' : 'rounded-bl-md bg-surface-2 text-ink'}`}>
              <ChatText body={m.body} onNavigate={onNavigate} inverse={right} />
              <AttachmentLinks items={m.attachments} />
            </div>
            {m.action && renderAction?.(m)}
          </div>
        );
      })}
      {after}
      <div ref={end} />
    </div>
  );
}
