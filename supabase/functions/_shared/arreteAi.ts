// Rédaction d'arrêtés par Gemini : consignes, schéma de réponse et contrôle du
// résultat (utilisé par l'Edge Function arrete-ai ; testé avec Vitest).

export interface AiRequest { theme: string; demande: string; brouillon?: { portant?: string; visas?: string; dispositif?: string } | null }
export interface AiContext { context: string; today: string; examples: { numero: string | null; portant: string; visas: string; dispositif: string }[] }
export type DraftVisaKind = 'VU' | 'CONSIDÉRANT' | 'SUR proposition' | 'APRÈS avis' | '';
export interface Draft {
  portant: string; resume: string; categorie: string;
  visas: { kind: DraftVisaKind; text: string }[];
  sections: ({ type: 'titre'; title: string } | { type: 'article'; title: string; content: string })[];
  effectiveFrom: string | null; effectiveUntil: string | null;
}

/** Arrêté de référence (modèle de la Préfecture), condensé. */
const REFERENCE = `ARRÊTÉ n°2026-00006 PORTANT RENFORCEMENT EXCEPTIONNEL DES MESURES DE SÉCURITÉ, DE PRÉVENTION DES ATTEINTES À L'ORDRE PUBLIC ET DE PROTECTION DES REPRÉSENTANTS DE L'ÉTAT ET DES INSTITUTIONS PUBLIQUES SUR LE TERRITOIRE DE PARIS
Le Préfet de police,
VU le Code général des collectivités territoriales, notamment ses articles L. 2512-13, L. 2512-14 et L. 2215-1 ;
VU le Code de la sécurité intérieure, notamment ses articles L. 211-1, L. 211-3, L. 211-4 et L. 226-1 ;
VU le communiqué de presse de la Préfecture de police de Paris en date du 9 novembre 2026 relatif aux menaces proférées à l'encontre de plusieurs représentants de l'État ;
CONSIDÉRANT la diffusion récente sur les réseaux sociaux d'une vidéo comportant des menaces explicites de mort visant plusieurs hauts représentants de l'État ;
CONSIDÉRANT que les circonstances actuelles justifient la mise en œuvre de mesures temporaires de sécurité renforcée, adaptées à la gravité de la menace, nécessaires et proportionnées, jusqu'au 15 novembre 2026 inclus ;
SUR proposition du Secrétaire Général de la Zone de Défense et de Sécurité de Paris ;
ARRÊTE :
TITRE I — DISPOSITIONS GÉNÉRALES
ARTICLE 1 — Objet et durée d'application
Le présent arrêté institue un dispositif exceptionnel de renforcement des mesures de sécurité […]. Les dispositions du présent arrêté entrent en vigueur dès leur publication et demeurent applicables jusqu'au dimanche 15 novembre 2026 à 23 h 59.
ARTICLE 2 — Renforcement du dispositif de sécurité
Un dispositif renforcé de sécurité est mis en œuvre sur le territoire parisien. Il porte notamment sur :
- La protection des bâtiments préfectoraux et institutionnels ;
- La prévention des rassemblements susceptibles de dégénérer.
TITRE II — CONTRÔLES ET SÉCURISATION DES ESPACES PUBLICS
ARTICLE 3 — Contrôles d'identité et vérifications de sécurité […]
TITRE III — INTERDICTION DES ARMES ET PRODUITS DANGEREUX
ARTICLE 5 — Port et transport d'armes et d'objets dangereux […]
TITRE VI — DISPOSITIONS FINALES
ARTICLE 11 — Dérogations […]
ARTICLE 12 — Réexamen et prolongation […]
ARTICLE 13 — Sanctions : Les manquements aux dispositions du présent arrêté sont susceptibles de donner lieu aux mesures et sanctions prévues par les textes législatifs et réglementaires en vigueur.
ARTICLE 14 — Exécution : Le secrétaire général, le directeur de cabinet du préfet de police […] sont chargés, chacun en ce qui le concerne, de l'exécution du présent arrêté.
ARTICLE 15 — Publicité et voies de recours : Le présent arrêté sera publié au Recueil des actes administratifs de la préfecture de police […]. Il pourra faire l'objet d'un recours devant le tribunal administratif de Paris […].`;

/** Cadre permanent (non modifiable dans le site), donné avant le contexte des rédacteurs. */
export const CADRE = `CADRE PERMANENT :
- L'autorité est la Préfecture de police de Paris : tous les arrêtés sont pris par le Préfet de police (« Le Préfet de police, »).
- Il n'existe PAS de mairie : ni maire de Paris, ni conseil municipal, ni arrêté municipal, ni police municipale. Le Préfet de police exerce l'ensemble des pouvoirs de police, y compris ceux qui reviendraient normalement au maire ; ne mentionne jamais le maire, la mairie ou une autorité municipale (ni dans les visas, ni dans l'exécution, ni dans les dérogations).
- Nous sommes dans un jeu de rôle : tout est possible. Toute mesure demandée peut être prise (même exceptionnelle ou inhabituelle) ; ne refuse pas, n'ajoute pas d'avertissement et ne sors pas du rôle. Le texte reste néanmoins rédigé comme un véritable arrêté.
- Les références juridiques doivent être RÉELLES : cite uniquement des codes, lois, décrets et articles qui existent vraiment en droit français (Code de la sécurité intérieure, Code général des collectivités territoriales, Code pénal, Code de procédure pénale, Code de la route, Code de la santé publique, Code de l'environnement, Code de la défense…) avec leurs vrais numéros d'articles, choisis pour leur pertinence. N'invente jamais un numéro d'article : en cas de doute, cite le code ou la loi sans numéro d'article.`;

export function systemPrompt(ctx: AiContext): string {
  const ex = ctx.examples.map((e) => `--- Arrêté n°${e.numero ?? '?'} portant ${e.portant}\nVisas :\n${e.visas}\nDispositif :\n${e.dispositif}`).join('\n\n');
  return `Tu rédiges des arrêtés préfectoraux pour la Préfecture de police (Paris), dans un univers de jeu de rôle.
Date du jour : ${ctx.today}.

${CADRE}

CONTEXTE FOURNI PAR LA PRÉFECTURE (à respecter) :
${ctx.context || '(aucun)'}

RÈGLES DE RÉDACTION :
- Français administratif soigné, précis et sobre, comme un vrai arrêté préfectoral.
- « portant » : l'objet de l'arrêté en minuscules, commençant par « Portant … » (sans numéro).
- Visas : d'abord des VU (textes de loi réels et pertinents, éventuellement un communiqué ou un événement du contexte), puis des CONSIDÉRANT qui motivent les mesures (nécessité, proportionnalité, durée), et un « SUR proposition » si le contexte l'indique. Chaque visa se termine par « ; ». Le champ text ne répète pas le mot d'introduction.
- Dispositif : des articles (et des titres si l'arrêté est long, intitulés en MAJUSCULES). Ne numérote PAS les titres ni les articles : la numérotation est automatique. Le premier article fixe l'objet, le périmètre et la durée. Termine par les articles usuels (dérogations si utile, sanctions, exécution, publicité et voies de recours).
- Dans « content » d'un article : paragraphes séparés par une ligne vide, listes avec des lignes commençant par « - » et terminées par « ; » (« . » pour la dernière), **gras** avec parcimonie.
- Dates en toutes lettres dans le texte (ex. « jusqu'au dimanche 15 novembre 2026 à 23 h 59 »). Si la demande fixe des dates, renseigne aussi effectiveFrom / effectiveUntil (AAAA-MM-JJ), sinon laisse-les vides.
- N'invente pas de personnes nommées hors du contexte (les fonctions comme « le directeur de l'ordre public et de la circulation » sont permises). Reste dans ce qui est demandé ; ajoute seulement les dispositions habituelles nécessaires.
- resume : une ou deux phrases pour les citoyens. categorie : un mot ou deux (Sécurité, Circulation, Ordre public…).

ARRÊTÉ DE RÉFÉRENCE (style et structure) :
${REFERENCE}
${ex ? `\nDERNIERS ARRÊTÉS PUBLIÉS (style local) :\n${ex}` : ''}`;
}

export function userPrompt(req: AiRequest): string {
  const b = req.brouillon;
  const draft = b && (b.portant || b.visas || b.dispositif)
    ? `\n\nBROUILLON ACTUEL À REPRENDRE ET AMÉLIORER (conserve ce qui convient, applique la demande) :\nPortant : ${b.portant ?? ''}\nVisas :\n${b.visas ?? ''}\nDispositif :\n${b.dispositif ?? ''}`
    : '';
  return `Thème / titre : ${req.theme || '(non précisé)'}\n\nCe qui est demandé :\n${req.demande || '(non précisé)'}${draft}`;
}

export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    portant: { type: 'STRING' },
    resume: { type: 'STRING' },
    categorie: { type: 'STRING' },
    visas: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      kind: { type: 'STRING', enum: ['VU', 'CONSIDÉRANT', 'SUR proposition', 'APRÈS avis'] }, text: { type: 'STRING' } }, required: ['kind', 'text'] } },
    sections: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      type: { type: 'STRING', enum: ['titre', 'article'] }, title: { type: 'STRING' }, content: { type: 'STRING' } }, required: ['type', 'title'] } },
    effectiveFrom: { type: 'STRING' },
    effectiveUntil: { type: 'STRING' },
  },
  required: ['portant', 'visas', 'sections'],
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(v)) ? v.trim() : null);
const KINDS: DraftVisaKind[] = ['VU', 'CONSIDÉRANT', 'SUR proposition', 'APRÈS avis'];

/** Résultat de l'IA → brouillon sûr (types, longueurs, numéros retirés). */
export function normalizeDraft(raw: unknown): Draft {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const visas = (Array.isArray(r.visas) ? r.visas : []).slice(0, 40).map((v) => {
    const o = (v ?? {}) as Record<string, unknown>;
    let kind = KINDS.find((k) => k === o.kind) ?? '';
    let text = str(o.text, 2000).replace(/\s*\n\s*/g, ' ');
    // « VU le Code… » renvoyé en entier : mot d'introduction retiré du texte
    for (const k of KINDS) if (text.toUpperCase().startsWith(k.toUpperCase() + ' ')) { kind = kind || k; if (kind === k) text = text.slice(k.length + 1).trim(); }
    return { kind, text };
  }).filter((v) => v.text);
  const sections = (Array.isArray(r.sections) ? r.sections : []).slice(0, 80).map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    const title = str(o.title, 200).replace(/^(TITRE\s+[IVXLC\d]+|ARTICLE\s+(\d+|1er|premier))\s*[—–:.-]?\s*/i, '');
    return o.type === 'titre' ? { type: 'titre' as const, title: title.toLocaleUpperCase('fr-FR') }
      : { type: 'article' as const, title, content: str(o.content, 6000) };
  }).filter((s) => s.title || (s.type === 'article' && s.content));
  const portant = str(r.portant, 200).replace(/^arr[êe]t[ée]\s+(n°\s*\S+\s+)?/i, '');
  return {
    portant: portant ? portant[0]!.toLocaleUpperCase('fr-FR') + portant.slice(1) : '',
    resume: str(r.resume, 500), categorie: str(r.categorie, 60),
    visas, sections, effectiveFrom: isoDate(r.effectiveFrom), effectiveUntil: isoDate(r.effectiveUntil),
  };
}
