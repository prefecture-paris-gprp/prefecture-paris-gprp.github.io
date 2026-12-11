/** Traduit les erreurs Supabase/PostgREST en messages compréhensibles. */
export interface AppError { message: string; code?: string }

interface MaybePgError { message?: string; code?: string; details?: string; hint?: string }

export function toAppError(err: unknown): AppError {
  if (!err) return { message: 'Erreur inconnue' };
  if (err instanceof TypeError && /fetch/i.test(err.message)) {
    return { message: 'Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.', code: 'network' };
  }
  const e = err as MaybePgError;
  const code = e.code;
  const msg = e.message ?? String(err);
  switch (code) {
    case '25006':
      return { message: 'Aperçu en lecture seule : aucune modification n’est possible en voyant le site comme un autre compte.', code };
    case '42501':
      // Les fonctions serveur renvoient déjà un message français explicite.
      return { message: /permission denied/i.test(msg) ? 'Accès refusé.' : msg, code };
    case '28000':
    case 'PGRST301':
      return { message: 'Votre session a expiré. Reconnectez-vous.', code };
    case '23505':
      return { message: /duplicate key/i.test(msg) ? 'Cet élément existe déjà.' : msg, code };
    case '23503':
      return { message: 'Opération impossible : des éléments liés existent.', code };
    case '22023':
    case 'P0002':
    case '55000':
      return { message: msg, code };
    default:
      return { message: msg || 'Une erreur est survenue.', code };
  }
}

export function errorMessage(err: unknown): string {
  return toAppError(err).message;
}

/** Message d'erreur renvoyé par l'Edge Function (corps JSON { error }). */
export async function invokeError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    const b = await ctx.json().catch(() => null) as { error?: string } | null;
    if (b?.error) return b.error;
  }
  return errorMessage(error);
}
