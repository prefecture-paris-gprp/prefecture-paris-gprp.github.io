import { Archive, BookOpen, FolderOpen, Map as MapIcon, Monitor, NotebookTabs, PhoneCall, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import { useHunt } from './ctx';

const ICONS: Record<string, typeof Archive> = { archive: Archive, monitor: Monitor, smartphone: Smartphone, book: BookOpen, map: MapIcon, folder: FolderOpen, 'phone-call': PhoneCall };

/** Barre de l'opération : quitter, journal, objets, son. */
export function Hud() {
  const h = useHunt();
  const nodes = h.state.nodes ?? [];
  const items = nodes.filter((n) => n.kind === 'objet' && n.open);
  const fresh = (key: string) => nodes.some((n) => n.content.parent === key && n.open && !n.done && (n.kind === 'document' || n.kind === 'puzzle'));
  return (
    <nav className="jb-hud" aria-label="Opération Jean Binocle">
      <button type="button" className="jb-hbtn jb-hbtn-quit" onClick={h.quit} title="Quitter l'opération (progression conservée)">
        <X /><span className="hidden sm:inline">QUITTER L’OPÉRATION</span><span className="sm:hidden">QUITTER</span>
      </button>
      <div className="jb-hud-scroll">
        <button type="button" className="jb-hbtn" onClick={() => h.open({ type: 'journal' })} title="Journal d'enquête"><NotebookTabs /><span className="hidden md:inline">Journal</span></button>
        {items.map((o) => {
          const I = ICONS[String(o.content.icon)] ?? Archive;
          return (
            <button key={o.key} type="button" className="jb-hbtn jb-new" onClick={() => h.open({ type: 'object', key: o.key })} title={o.title} aria-label={o.title}>
              <I />{fresh(o.key) && <span className="jb-dot" />}
            </button>
          );
        })}
        <button type="button" className="jb-hbtn" onClick={() => h.setSound(!h.sound)} aria-label={h.sound ? 'Couper les sons' : 'Activer les sons'} title="Sons">
          {h.sound ? <Volume2 /> : <VolumeX />}
        </button>
      </div>
    </nav>
  );
}
