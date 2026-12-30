import { useEffect, useState } from 'react';
import { loaderHtml } from '@/loader/loader';

// Les styles (.pl, .pl-mini…) sont insérés dans index.html au build (src/loader/loader.ts).

/** Petit chargement en ligne : anneau tricolore et texte qui scintille. */
export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <span role="status" className="pl-mini">
      <i aria-hidden />
      <em>{label}</em>
    </span>
  );
}

const FULL = loaderHtml(import.meta.env.BASE_URL);

/** Écran de chargement plein écran (le même que celui affiché avant le démarrage du site). */
export function FullPageSpinner() {
  // Après 15 s, un bouton permet de relancer (connexion mobile coupée, appli reprise d'arrière-plan…).
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSlow(true), 15_000); return () => window.clearTimeout(t); }, []);
  return (
    <>
      {/* Balisage constant, sans aucune donnée extérieure. */}
      <div className="contents" dangerouslySetInnerHTML={{ __html: FULL }} />
      {slow && (
        <div className="fixed inset-x-0 bottom-8 z-[1000] flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-lg">
            <span>Le chargement est plus long que d’habitude.</span>
            <button type="button" className="rounded-lg bg-primary px-3 py-1.5 font-medium text-white" onClick={() => window.location.reload()}>Recharger</button>
          </div>
        </div>
      )}
    </>
  );
}
