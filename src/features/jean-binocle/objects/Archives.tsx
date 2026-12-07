import { FileText, FolderLock, Folder, Receipt } from 'lucide-react';
import { useHunt } from '../ctx';

const ICON: Record<string, typeof FileText> = { pdf: FileText, folder: Folder, invoice: Receipt };

/** Archives S-2 : cartons de documents. */
export function Archives() {
  const h = useHunt();
  const docs = h.children('o_archives').filter((n) => n.kind === 'document');
  return (
    <div>
      <p className="mb-4 text-sm text-[var(--jb-muted)]">Rayonnage S-2, carton « LAVOIR DORÉ — NE PAS OUVRIR ». Évidemment, vous l’ouvrez.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {docs.map((d) => {
          const I = d.open ? ICON[String(d.content.file)] ?? FileText : FolderLock;
          return (
            <button key={d.key} type="button" disabled={!d.open} onClick={() => h.open({ type: 'doc', key: d.key })}
              className="jb-card relative flex flex-col items-center gap-2 py-5 text-center text-sm transition hover:border-[var(--jb-amber)] disabled:opacity-50">
              {d.open && !d.done && <span className="jb-dot" />}
              <I className="h-9 w-9 text-[#e0c07a]" /><span className="leading-tight">{d.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
