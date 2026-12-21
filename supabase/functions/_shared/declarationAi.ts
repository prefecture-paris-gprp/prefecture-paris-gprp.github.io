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
  'Repère les anomalies et incohérences qui méritent une vérification : chiffre d’affaires anormal par rapport à l’historique ou au secteur,',
  'salaires ou salariés incohérents avec le registre, charges disproportionnées ou suspectes, solde du compte incompatible avec les revenus,',
  'chiffres trop ronds ou répétés, rectificative suspecte, note contradictoire, activité incompatible avec les montants, etc.',
  'Règles :',
  '- Montants en euros (entiers). Ne compte pas comme anomalie ce que les données expliquent clairement.',
  '- Ne répète pas mot pour mot les alertes des contrôles automatiques : complète-les, confirme-les ou nuance-les si utile.',
  '- Niveau : 1 = information, 2 = à vérifier, 3 = grave (fraude probable). Sois mesuré : pas de niveau 3 sans élément net.',
  '- risque : 0 = rien à signaler, 1 = faible, 2 = moyen, 3 = élevé.',
  '- Au plus 6 anomalies, triées de la plus grave à la moins grave. Liste vide si tout est cohérent.',
  '- titre : 3 à 8 mots ; explication : 1 à 2 phrases avec les chiffres en cause.',
  '- resume : 1 à 3 phrases pour l’agent qui valide la déclaration.',
  '- Réponds en français, sans markdown.',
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
