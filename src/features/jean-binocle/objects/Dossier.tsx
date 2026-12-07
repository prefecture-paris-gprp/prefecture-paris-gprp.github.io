import { useHunt } from '../ctx';
import { Paper } from '../DocView';
import { Puzzle } from '../Puzzle';
import { useViewed } from '../useViewed';
import type { Doc } from '../api';

/** Dossier d'intervention : dernier message de Jean, personnes en cause, dossier final. */
export function Dossier() {
  const h = useHunt();
  const msg = h.node('d_dernier_message');
  const dossier = h.node('d_dossier');
  useViewed('d_dernier_message');
  useViewed(dossier?.open ? 'd_dossier' : null);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {msg?.open && <Paper doc={msg.content as Doc} />}
      <Puzzle k="p_suspects" />
      {dossier?.open && (
        <>
          <Paper doc={dossier.content as Doc} />
          {!h.isDone('p_appel') && <button type="button" className="jb-btn jb-btn-red jb-glow self-center" onClick={() => h.open({ type: 'object', key: 'o_appel' })}>Appeler les forces de l’ordre (simulation)</button>}
        </>
      )}
    </div>
  );
}
