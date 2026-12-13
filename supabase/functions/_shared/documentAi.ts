// Rédaction de documents officiels de tout type par Gemini, au modèle des
// arrêtés (cadre tricolore, logos) mais avec un gabarit adapté au type demandé :
// intitulé, mentions d'en-tête, préambule, formule, corps et signature.
// Utilisé par l'Edge Function document-ai et par le site (testé avec Vitest).
import { CADRE } from './arreteAi.ts';

/** Contenu éditable d'un document (enregistré tel quel dans ai_documents.content). */
export interface DocContent {
  typeDocument: string;                        // « Note de service », « Convocation »…
  intitule: string;                            // en capitales, sans numéro
  numero: string;                              // facultatif : « n°… » ajouté à l'intitulé
  objet: string;                               // ligne centrée sous l'intitulé (vide = absente)
  meta: { label: string; value: string }[];    // Destinataires, Référence, Objet…
  autorite: string;                            // « Le Préfet de police, » (vide = absente)
  preambule: string;                           // une ligne par paragraphe (VU, CONSIDÉRANT…)
  formule: string;                             // « ARRÊTE : », « DÉCIDE : » (vide = absente)
  sautDePage: boolean;                         // corps sur une nouvelle page
  corps: string;                               // syntaxe du dispositif
  faitA: string;                               // « Paris » ; vide = pas de ligne « Fait à »
  date: string;                                // AAAA-MM-JJ
  signature: string;                           // lignes au-dessus du nom
  signataire: string;
}

export interface DocRequest { type: string; demande: string; brouillon?: DocContent | null }
export interface DocContext {
  context: string; today: string;
  auteur: { nom: string | null; fonction: string | null };
  exemple: { numero: string | null; portant: string; visas: string; dispositif: string } | null;
}

export const DOC_TYPES = ['Arrêté', 'Note de service', 'Décision', 'Circulaire', 'Convocation', 'Attestation', 'Courrier officiel',
  'Communiqué de presse', 'Procès-verbal', 'Compte rendu', 'Rapport', 'Ordre de mission', 'Autorisation', 'Mise en demeure'] as const;

export function systemPrompt(ctx: DocContext): string {
  const ex = ctx.exemple
    ? `\nEXEMPLE DE STYLE (dernier arrêté publié) :\nArrêté n°${ctx.exemple.numero ?? '?'} portant ${ctx.exemple.portant}\n${ctx.exemple.visas}\n${ctx.exemple.dispositif}` : '';
  return `Tu rédiges des documents officiels de la Préfecture de police (Paris), dans un univers de jeu de rôle.
Date du jour : ${ctx.today}.
Rédacteur : ${ctx.auteur.nom ?? 'inconnu'}${ctx.auteur.fonction ? `, ${ctx.auteur.fonction}` : ''}.

${CADRE.replace('tous les arrêtés sont pris par le Préfet de police (« Le Préfet de police, »)', 'les documents émanent de la Préfecture de police')}

CONTEXTE FOURNI PAR LA PRÉFECTURE (à respecter) :
${ctx.context || '(aucun)'}

GABARIT : tous les documents sont imprimés sur le papier officiel des arrêtés (cadre tricolore, logos Préfecture de police et République française, « PRÉFECTURE DE PARIS » en tête). Tu ADAPTES le gabarit au type de document demandé :
- intitule : le nom du document en MAJUSCULES, sans numéro (ARRÊTÉ, NOTE DE SERVICE, DÉCISION, CONVOCATION, ATTESTATION, COMMUNIQUÉ DE PRESSE, PROCÈS-VERBAL…). Pour un courrier, l'intitulé peut être vide.
- objet : l'objet en une ligne, centré sous l'intitulé (« portant … » pour un arrêté ou une décision ; sinon l'objet court). Vide si inutile.
- meta : mentions d'en-tête utiles au type (ex. note de service : Destinataires, Émetteur, Référence ; courrier : Destinataire, Objet, Référence ; convocation : Personne convoquée, Date et heure, Lieu ; procès-verbal : Date, Lieu, Présents). Liste vide si inutile. Pas de mention qui répète l'objet centré.
- autorite : formule d'autorité seulement pour les actes réglementaires (« Le Préfet de police, »). Sinon vide.
- preambule : visas et considérants (« VU … ; », « CONSIDÉRANT … ; ») seulement pour les arrêtés et décisions ; pour un courrier, la formule d'appel (« Madame, Monsieur, ») ; sinon vide. Un élément par paragraphe.
- formule : « ARRÊTE : » (arrêté), « DÉCIDE : » (décision) ; vide pour les autres.
- sautDePage : true uniquement pour un arrêté long (le dispositif commence alors sur une nouvelle page).
- sections : le corps. Types : « article » (numérotés automatiquement ARTICLE 1, 2… : arrêtés, décisions), « titre » (regroupe des articles), « rubrique » (intertitre non numéroté : notes, rapports, comptes rendus), « paragraphe » (texte sans titre : courriers, attestations, convocations, communiqués). Ne numérote rien toi-même. Dans content : paragraphes séparés par une ligne vide, listes avec des lignes « - … ; », **gras** avec parcimonie. Un courrier se termine par une formule de politesse.
- faitA : « Paris » pour les actes signés (arrêté, décision, attestation, convocation, note) → ligne « Fait à Paris, le … ». Vide pour un communiqué de presse ou un compte rendu.
- signature : lignes au-dessus du nom (qualité du signataire, ex. « Pour le préfet de police, » puis la fonction). Utilise le rédacteur et sa fonction si rien d'autre n'est demandé. signataire : nom du signataire (vide pour un communiqué).
- Français administratif soigné, précis et sobre. Dates en toutes lettres dans le texte. Références juridiques réelles uniquement. N'invente pas de personnes nommées hors de la demande et du contexte.
${ex}`;
}

export function userPrompt(req: DocRequest): string {
  const b = req.brouillon;
  const draft = b && (b.corps || b.preambule || b.objet)
    ? `\n\nDOCUMENT ACTUEL À REPRENDRE (conserve ce qui convient, applique la demande) :\n${JSON.stringify({
      intitule: b.intitule, objet: b.objet, meta: b.meta, autorite: b.autorite, preambule: b.preambule, formule: b.formule,
      corps: b.corps, signature: b.signature, signataire: b.signataire })}`
    : '';
  return `Type de document : ${req.type || '(à déduire de la demande)'}\n\nCe qui est demandé :\n${req.demande || '(non précisé)'}${draft}`;
}

export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    typeDocument: { type: 'STRING' },
    intitule: { type: 'STRING' },
    objet: { type: 'STRING' },
    meta: { type: 'ARRAY', items: { type: 'OBJECT', properties: { label: { type: 'STRING' }, value: { type: 'STRING' } }, required: ['label', 'value'] } },
    autorite: { type: 'STRING' },
    preambule: { type: 'ARRAY', items: { type: 'STRING' } },
    formule: { type: 'STRING' },
    sautDePage: { type: 'BOOLEAN' },
    sections: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      type: { type: 'STRING', enum: ['titre', 'article', 'rubrique', 'paragraphe'] }, title: { type: 'STRING' }, content: { type: 'STRING' } }, required: ['type'] } },
    faitA: { type: 'STRING' },
    signature: { type: 'ARRAY', items: { type: 'STRING' } },
    signataire: { type: 'STRING' },
  },
  required: ['typeDocument', 'intitule', 'sections'],
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const line = (v: unknown, max: number) => str(v, max).replace(/\s*\n\s*/g, ' ');
const ROMAN: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const roman = (n: number) => { let o = ''; for (const [v, r] of ROMAN) while (n >= v) { o += r; n -= v; } return o; };

/** Sections de l'IA → texte du corps (numérotation automatique, syntaxe du dispositif). */
export function sectionsToCorps(sections: { type: string; title: string; content: string }[]): string {
  let t = 0; let a = 0;
  return sections.map((s) => {
    const title = s.title.replace(/^(TITRE\s+[IVXLC\d]+|ARTICLE\s+(\d+|1er|premier))\s*[—–:.-]?\s*/i, '').trim();
    const body = s.content.replace(/\s+$/, '');
    if (s.type === 'titre') { t += 1; return `TITRE ${roman(t)}${title ? ` — ${title.toLocaleUpperCase('fr-FR')}` : ''}`; }
    if (s.type === 'article') { a += 1; return `ARTICLE ${a}${title ? ` — ${title}` : ''}${body ? `\n${body}` : ''}`; }
    if (s.type === 'rubrique' && title) return `# ${title}${body ? `\n${body}` : ''}`;
    return title && !body ? `# ${title}` : body;
  }).filter(Boolean).join('\n\n');
}

/** Résultat de l'IA → contenu sûr (types, longueurs, numéros retirés). */
export function normalizeDoc(raw: unknown, today: string, fallback: { numero?: string; signataire?: string | null } = {}): DocContent {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const sections = arr(r.sections).slice(0, 80).map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    const type = ['titre', 'article', 'rubrique', 'paragraphe'].includes(o.type as string) ? o.type as string : 'paragraphe';
    return { type, title: line(o.title, 200), content: str(o.content, 8000) };
  }).filter((s) => s.title || s.content);
  const intitule = line(r.intitule, 120).replace(/\s+n°\s*\S*$/i, '').toLocaleUpperCase('fr-FR');
  return {
    typeDocument: line(r.typeDocument, 80) || 'Document',
    intitule, numero: fallback.numero ?? '',
    objet: line(r.objet, 300),
    meta: arr(r.meta).slice(0, 12).map((m) => {
      const o = (m ?? {}) as Record<string, unknown>;
      return { label: line(o.label, 60).replace(/\s*:\s*$/, ''), value: line(o.value, 600) };
    }).filter((m) => m.label || m.value),
    autorite: line(r.autorite, 120),
    preambule: arr(r.preambule).slice(0, 40).map((p) => line(p, 2000)).filter(Boolean).join('\n'),
    formule: line(r.formule, 60),
    sautDePage: r.sautDePage === true,
    corps: sectionsToCorps(sections),
    faitA: line(r.faitA, 60).replace(/^fait\s+à\s+/i, '').replace(/[,.]\s*$/, ''),
    date: today,
    signature: arr(r.signature).slice(0, 8).map((l) => line(l, 200)).filter(Boolean).join('\n'),
    signataire: line(r.signataire, 120) || (fallback.signataire ?? ''),
  };
}
