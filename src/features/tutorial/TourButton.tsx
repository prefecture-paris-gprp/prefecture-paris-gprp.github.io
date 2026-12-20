import { GraduationCap } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useTour } from './TourProvider';

/** Bouton « Tutoriel » de l'en-tête, visible pour les comptes rattachés à une entreprise.
 *  Il pulse tant que le tutoriel n'a jamais été suivi. */
export function TourButton() {
  const { start, available, seen } = useTour();
  const location = useLocation();
  if (!available) return null;
  const current = /^\/entreprise\/([0-9a-f-]{36})/.exec(location.pathname)?.[1];
  return (
    <button type="button" data-tour="tour-start" onClick={() => start(current)} title="Lancer le tutoriel de l’espace entreprise"
      className="relative inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary-soft px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary hover:text-white sm:px-3">
      <GraduationCap className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden />
      <span className="hidden sm:inline">Tutoriel</span>
      {!seen && <span className="absolute -right-1 -top-1 flex h-3 w-3" aria-hidden>
        <span className="fx-ping absolute inline-flex h-full w-full rounded-full bg-tricolor" />
        <span className="relative inline-flex h-3 w-3 rounded-full bg-tricolor" /></span>}
    </button>
  );
}
