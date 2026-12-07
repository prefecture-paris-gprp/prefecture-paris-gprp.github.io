import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Fenêtre du jeu (plein écran sur téléphone). */
export function Win({ title, icon, onClose, children, wide }: { title: ReactNode; icon?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="jb-veil" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="jb-win" style={wide === false ? { width: 'min(640px, 100%)' } : undefined}>
        <div className="jb-win-bar">
          {icon && <span className="text-[var(--jb-amber)] [&>svg]:h-5 [&>svg]:w-5">{icon}</span>}
          <span className="jb-win-title">{title}</span>
          <span className="jb-chip hidden sm:inline-flex">CLASSIFIÉ</span>
          <button type="button" className="jb-x" onClick={onClose} aria-label="Fermer"><X className="h-5 w-5" /></button>
        </div>
        <div className="jb-win-body">{children}</div>
      </div>
    </div>
  );
}
