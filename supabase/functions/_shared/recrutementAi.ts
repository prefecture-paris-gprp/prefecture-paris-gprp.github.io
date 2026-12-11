// Rédaction des fiches de poste (recrutement) par Gemini : consignes, schéma de
// réponse et mise en forme du texte (utilisé par l'Edge Function recrutement-ai ;
// testé avec Vitest).

export interface RecrutRequest { titre: string; consignes: string; actuel: string }
export interface RecrutContext {
  today: string;
  service: { name: string; description: string } | null;
  services: string[];
  grades: string[];
  examples: { title: string; description: string }[];
}
export interface Fiche { accroche: string; missions: string[]; profil: string[]; atouts: string[]; conditions: string[] }

/** Longueur maximale d'une description de poste (contrainte de la base). */
export const MAX_DESCRIPTION = 4000;

export const CADRE = `CADRE PERMANENT :
- Employeur : la Préfecture de police de Paris, dans un serveur de jeu de rôle (RP) se déroulant à Paris. Le poste, les missions et le recrutement sont fictifs et ne valent que dans le jeu ; rédige pourtant la fiche comme une vraie offre d'emploi de la fonction publique.
- Il n'existe pas de mairie : ne mentionne ni maire, ni mairie, ni police municipale.
- Tout est possible dans le jeu : ne refuse pas, n'ajoute pas d'avertissement, ne sors pas du rôle.
- N'invente ni salaire chiffré, ni nom de personne, ni numéro de téléphone, ni adresse e-mail.
- Les candidats postulent depuis l'intranet (formulaire de candidature) ; un entretien peut suivre.`;

export function systemPrompt(ctx: RecrutContext): string {
  const ex = ctx.examples.map((e) => `--- ${e.title}\n${e.description}`).join('\n\n');
  return `Tu rédiges des fiches de poste (offres de recrutement) pour la Préfecture de police de Paris, dans un univers de jeu de rôle.
Date du jour : ${ctx.today}.

${CADRE}

ORGANISATION :
- Services : ${ctx.services.join(', ') || '(non précisés)'}.
- Grades (du plus élevé au plus bas) : ${ctx.grades.join(', ') || '(non précisés)'}.
${ctx.service ? `- Service qui recrute : ${ctx.service.name}${ctx.service.description ? ` — ${ctx.service.description}` : ''}.` : '- Service qui recrute : non précisé (tous services).'}

RÈGLES DE RÉDACTION :
- Français administratif clair, vivant et attractif ; vouvoiement des candidats.
- Adapte précisément les missions et le profil à l'intitulé du poste et au service.
- « accroche » : 1 à 3 phrases présentant le poste et son intérêt.
- « missions » : 4 à 7 missions concrètes, une phrase chacune, sans puce ni numéro.
- « profil » : 3 à 6 qualités ou compétences attendues.
- « atouts » : 0 à 3 éléments appréciés mais non obligatoires.
- « conditions » : 2 à 4 éléments (disponibilités, tenue, discrétion, conditions d'accès, déroulé du recrutement…), sans chiffre de salaire.
- La fiche entière doit rester courte (moins de 3 000 caractères).
- Si un texte actuel est fourni, améliore-le en conservant les informations utiles.${ex ? `\n\nFICHES DÉJÀ PUBLIÉES (exemples de style, ne pas recopier) :\n${ex}` : ''}`;
}

export function userPrompt(r: RecrutRequest): string {
  return [`INTITULÉ DU POSTE : ${r.titre || '(non précisé)'}`,
    r.consignes ? `CONSIGNES : ${r.consignes}` : '',
    r.actuel ? `TEXTE ACTUEL À AMÉLIORER :\n${r.actuel}` : ''].filter(Boolean).join('\n\n');
}

export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    accroche: { type: 'STRING' },
    missions: { type: 'ARRAY', items: { type: 'STRING' } },
    profil: { type: 'ARRAY', items: { type: 'STRING' } },
    atouts: { type: 'ARRAY', items: { type: 'STRING' } },
    conditions: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['accroche', 'missions', 'profil', 'conditions'],
  propertyOrdering: ['accroche', 'missions', 'profil', 'atouts', 'conditions'],
};

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (v: unknown, n: number) => (Array.isArray(v) ? v : [])
  .map((x) => clean(x, 300).replace(/^([-•*·–—]|\d+[.)])\s*/, '').replace(/\s*;$/, ''))
  .filter(Boolean).slice(0, n);

export function normalizeFiche(raw: unknown): Fiche {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { accroche: clean(o.accroche, 600), missions: list(o.missions, 8), profil: list(o.profil, 7), atouts: list(o.atouts, 4), conditions: list(o.conditions, 5) };
}

/** Texte de la description (affichée telle quelle, retours à la ligne conservés). */
export function ficheText(f: Fiche): string {
  const part = (t: string, items: string[]) => (items.length ? `${t}\n${items.map((i) => `• ${i}`).join('\n')}` : '');
  const full = [f.accroche, part('Vos missions', f.missions), part('Profil recherché', f.profil),
    part('Atouts appréciés', f.atouts), part('Conditions', f.conditions)].filter(Boolean).join('\n\n');
  if (full.length <= MAX_DESCRIPTION) return full;
  const cut = full.slice(0, MAX_DESCRIPTION);
  return cut.slice(0, Math.max(cut.lastIndexOf('\n'), MAX_DESCRIPTION - 200)).trimEnd();
}
