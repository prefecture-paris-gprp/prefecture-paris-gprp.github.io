import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { parisInstant } from '@/features/calendar/dates';

/** Action proposée par l'assistant (construite et vérifiée par l'Edge Function chatbot). */
export interface ChatAction {
  type: 'ouvrir_page' | 'contacter_prefecture' | 'creer_tache' | 'envoyer_message' | 'declarer_indisponibilite';
  titre: string; details: [string, string][]; params: Record<string, string | null>;
}

const str = (v: string | null | undefined) => (typeof v === 'string' ? v : null);
const at = (v: string | null | undefined) => { const s = str(v) ?? ''; return parisInstant(s.slice(0, 10), s.slice(11, 16)).toISOString(); };

/** Exécute l'action confirmée avec les droits de la personne (la base vérifie tout).
 *  Renvoie une note (avec un lien vers le résultat) et, le cas échéant, la page à ouvrir. */
export async function runChatAction(a: ChatAction, citizen: boolean): Promise<{ note: string; goto?: string }> {
  const p = a.params ?? {};
  switch (a.type) {
    case 'ouvrir_page': {
      const chemin = str(p.chemin) ?? '/';
      if (!chemin.startsWith('/') || chemin.startsWith('//')) throw new Error('Chemin invalide');
      return { note: chemin, goto: chemin };
    }
    case 'contacter_prefecture': {
      const id = unwrap(await supabase.rpc('contact_send', { p_kind: 'citoyen', p_org: null, p_service: str(p.service_id), p_subject: str(p.objet), p_body: str(p.message) })) as string;
      return { note: `suivi : ${citizen ? '/citoyens/contact' : '/contact'}?id=${id}` };
    }
    case 'creer_tache':
      unwrap(await supabase.rpc('task_save', { p_id: null, p_title: str(p.titre), p_description: str(p.description), p_assignee_profile: str(p.personne_id),
        p_assignee_service: null, p_due: str(p.echeance), p_priority: str(p.priorite) ?? 'normale', p_link: null }));
      return { note: 'voir /taches' };
    case 'envoyer_message': {
      const conv = unwrap(await supabase.rpc('conversation_open_direct', { p_other: str(p.personne_id) })) as string;
      unwrap(await supabase.rpc('message_send', { p_conv: conv, p_body: str(p.message) }));
      return { note: `voir /messagerie/${conv}` };
    }
    case 'declarer_indisponibilite':
      unwrap(await supabase.rpc('availability_exception_add', { p_agent: str(p.agent_id), p_kind: str(p.nature) === 'conge' ? 'conge' : 'indisponible',
        p_starts: at(p.debut), p_ends: at(p.fin), p_reason: str(p.motif) }));
      return { note: 'voir /disponibilites' };
    default:
      throw new Error('Action inconnue');
  }
}
