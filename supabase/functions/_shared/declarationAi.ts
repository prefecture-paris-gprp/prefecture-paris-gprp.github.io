// Analyse d'une déclaration fiscale par l'IA : consignes, schéma de réponse et
// nettoyage du résultat. Le contexte vient de private.declaration_ai_context.

export interface AiAnomalie { titre: string; explication: string; niveau: 1 | 2 | 3 }
export interface AiAnalyse { resume: string; risque: 0 | 1 | 2 | 3; anomalies: AiAnomalie[] }

export const ANALYSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    resume: { type: 'STRING' },
    risque: { type: 'INTEGER' },
    anomalies: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      titre: { type: 'STRING' }, explication: { type: 'STRING' }, niveau: { type: 'INTEGER' } }, required: ['titre', 'explication', 'niveau'] } },
  },
  required: ['resume', 'risque', 'anomalies'],
  propertyOrdering: ['resume', 'risque', 'anomalies'],
};

export const SYSTEM_PROMPT = [
  'Tu es contrôleur des Finances publiques d’une préfecture dans un jeu de rôle (serveur GTA RP).',
  'Tu reçois en JSON une déclaration fiscale hebdomadaire d’une entreprise, son historique, ses registres (salariés, charges),',
  'les alertes déjà levées par les contrôles automatiques et les médianes des entreprises du même secteur.',
  'Ton rôle : signaler UNIQUEMENT ce qui ressemble vraiment à une fraude ou à une erreur de déclaration. Tu n’es pas là pour commenter.',
  'Contexte du jeu, à NE PAS signaler :',
  '- L’économie RP manipule de gros montants : des salaires hebdomadaires jusqu’à 120 000 €, des chiffres d’affaires de plusieurs millions, des charges importantes sont normaux.',
  '- Les salaires élevés des dirigeants, une masse salariale concentrée sur quelques personnes, des salariés à 0 € (absents, non payés cette semaine) sont normaux.',
  '- Les salaires peuvent être versés la semaine suivante : une paie qui apparaît la semaine d’après (ou un salarié payé deux fois une semaine, rien la suivante) est normale.',
  '- Les variations d’une semaine à l’autre, même fortes (hausse ou baisse de 50 % ou plus), sont normales : activité des joueurs irrégulière.',
  '- Un écart avec la médiane du secteur n’est pas une anomalie : le secteur compte peu d’entreprises et les tailles varient beaucoup.',
  '- Un déficit, des charges proches ou supérieures au CA, un résultat négatif ne sont pas suspects en soi.',
  '- Les retards de dépôt et les rectificatives sont déjà gérés par le site : ne les mentionne pas.',
  '- Ne répète pas les alertes des contrôles automatiques.',
  'À signaler (exemples) : CA ou charges sans rapport avec l’historique ET sans explication (par ex. 20 fois plus que d’habitude), registre de salariés',
  'contredisant nettement les salaires déclarés, charges du registre très différentes des charges déclarées, solde du compte incompatible avec l’activité,',
  'mêmes montants copiés semaine après semaine, rectificative qui fait baisser fortement l’impôt sans justification, note contradictoire avec les chiffres.',
  'Règles :',
  '- Dans le doute, ne signale rien. Une liste vide et risque 0 est la réponse attendue pour la plupart des déclarations.',
  '- Niveau : 1 = simple remarque, 2 = à vérifier, 3 = fraude ou erreur probable avec un élément chiffré net. Réserve le 3 aux cas flagrants.',
  '- risque : 0 = rien à signaler, 1 = faible, 2 = moyen, 3 = élevé. Mets 2 ou 3 seulement si tu as au moins une anomalie de niveau 3.',
  '- Au plus 3 anomalies, triées de la plus grave à la moins grave.',
  '- titre : 3 à 8 mots ; explication : 1 à 2 phrases avec les chiffres en cause.',
  '- resume : 1 à 2 phrases pour l’agent qui valide la déclaration.',
  '- Montants en euros (entiers). Réponds en français, sans markdown.',
].join('\n');

export function userPrompt(context: unknown): string {
  return `Analyse cette déclaration :\n${JSON.stringify(context)}`;
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const bound = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === 'number' ? Math.round(v) : Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

export function normalizeAnalyse(raw: unknown): AiAnalyse {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(o.anomalies) ? o.anomalies : [];
  const anomalies = list.map((a) => {
    const x = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
    return { titre: clean(x.titre, 160), explication: clean(x.explication, 700), niveau: bound(x.niveau, 1, 3, 1) as 1 | 2 | 3 };
  }).filter((a) => a.titre).sort((a, b) => b.niveau - a.niveau).slice(0, 8);
  return { resume: clean(o.resume, 1500), risque: bound(o.risque, 0, 3, anomalies.length ? 1 : 0) as AiAnalyse['risque'], anomalies };
}
