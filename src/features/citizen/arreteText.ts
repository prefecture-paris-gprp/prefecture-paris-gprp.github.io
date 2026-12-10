// Arrêté préfectoral au modèle officiel (cadre tricolore, logos Préfecture de
// police / République française) composé en PDF dans le navigateur.
//
// Page 1 : « PRÉFECTURE DE PARIS », numéro, objet (« portant… »), « Le Préfet
// de police, », visas et considérants. Le dispositif (« ARRÊTE : ») commence
// sur une nouvelle page, comme dans le modèle ; le bloc de signature termine
// le document. Chaque page reprend le cadre et les logos.
//
// Syntaxe du texte (dispositif) :
//   TITRE I — …         titre (ligne commençant par TITRE)
//   ARTICLE 1 — …       article (ligne commençant par ARTICLE / Article)
//   - élément           liste à puces (« - », « • » ou « * »)
//   **gras**            gras dans le texte
//   ligne vide          nouveau paragraphe ; retour à la ligne simple = ligne suivante
// Visas : un paragraphe par ligne ; le premier mot en capitales (VU,
// CONSIDÉRANT, SUR proposition…) est mis en gras automatiquement.
export interface ArreteDoc {
  numero: string | null;          // null : projet (numéro attribué à la publication)
  portant: string;
  visas: string;
  dispositif: string;
  faitLe: string;                 // AAAA-MM-JJ
  signature: string;              // bloc au-dessus du nom (une ligne par ligne, **gras** possible)
  signataire: string;
  abrogeLe?: string | null;       // AAAA-MM-JJ : mention « ABROGÉ » en filigrane
  projet?: boolean;               // brouillon : filigrane « PROJET »
}

export const DEFAULT_SIGNATURE = 'Pour le préfet de police,\n**SIGNÉ**\nPour le préfet de police,\nLe secrétaire général de la Zone de Défense et de Sécurité de Paris,';

const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
/** 2026-11-09 → « 09 Novembre 2026 » (comme sur les arrêtés). */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`;
}

// -----------------------------------------------------------------------------
// Analyse du texte
// -----------------------------------------------------------------------------
export interface Run { text: string; bold: boolean }
export type Block =
  | { type: 'titre'; text: string; gap: boolean }
  | { type: 'article'; text: string; gap: boolean }
  | { type: 'para'; lines: Run[][]; gap: boolean }
  | { type: 'list'; items: Run[][]; gap: boolean };

/** « **gras** » → segments. */
export function runs(text: string, bold = false): Run[] {
  const out: Run[] = [];
  text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (!part) return;
    const m = /^\*\*([^*]+)\*\*$/.exec(part);
    out.push(m ? { text: m[1]!, bold: true } : { text: part, bold });
  });
  return out;
}

/** Visa : premier(s) mot(s) en capitales en gras (VU, CONSIDÉRANT, SUR proposition, APRÈS avis…). */
export function visaRuns(line: string): Run[] {
  if (line.includes('**')) return runs(line);
  const m = /^((?:[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’-]+\s+)+)(.*)$/.exec(line + ' ');
  if (!m) return runs(line);
  let head = m[1]!; let rest = m[2]!.trimEnd();
  const prop = /^(proposition|avis|rapport)\b(.*)$/s.exec(rest);
  if (/^(SUR|APRÈS)\s+$/.test(head) && prop) { head += prop[1]!; rest = prop[2]!; }
  return [{ text: head.trimEnd(), bold: true }, ...(rest ? runs((rest.startsWith(' ') || rest.startsWith(',') ? '' : ' ') + rest) : [])];
}

const HEADING = /^(TITRE|ARTICLE|Article|CHAPITRE|Chapitre|SECTION|Section)\s+\S/;
const BULLET = /^\s*[-•*]\s+(.*)$/;

export function parseDispositif(text: string): Block[] {
  const blocks: Block[] = [];
  let gap = false;
  let para: Run[][] | null = null; let list: Run[][] | null = null;
  const close = () => { para = null; list = null; };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\t/g, ' ').trimEnd();
    if (!line.trim()) { close(); gap = true; continue; }
    const h = /^#{1,3}\s+(.*)$/.exec(line);
    const head = h ? h[1]!.trim() : HEADING.test(line.trim()) ? line.trim() : null;
    if (head) {
      close();
      const prev = blocks[blocks.length - 1];
      blocks.push({ type: /^(TITRE|CHAPITRE|SECTION)/i.test(head) ? 'titre' as const : 'article' as const, text: head.replace(/\*\*/g, ''),
        gap: gap || (!!prev && prev.type !== 'titre' && prev.type !== 'article') });
      gap = false; continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      if (!list) { para = null; list = []; blocks.push({ type: 'list', items: list, gap: true }); }
      list.push(runs(b[1]!.trim())); gap = false; continue;
    }
    if (!para) { list = null; para = []; blocks.push({ type: 'para', lines: para, gap }); }
    para.push(runs(line.trim())); gap = false;
  }
  return blocks;
}

export const parseVisas = (text: string): Run[][] =>
  text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).map(visaRuns);

/** Données du document à partir d'une publication (aperçu, espace citoyen). */
export function arreteDocOf(p: {
  ref: string | null; title: string; body: string; signed_by: string | null; published_at: string | null; ended_at: string | null;
  status?: string; state?: string; model: { visas?: string; qualite?: string; faitLe?: string; numero?: string } | null;
}, today: string): ArreteDoc {
  const m = p.model ?? {};
  const abroge = p.status === 'abroge' || p.state === 'abroge';
  return {
    numero: p.ref ?? m.numero ?? null,
    projet: !p.ref,
    portant: p.title,
    visas: m.visas ?? '',
    dispositif: p.body,
    faitLe: m.faitLe ?? (p.published_at ? p.published_at.slice(0, 10) : today),
    signature: m.qualite ?? DEFAULT_SIGNATURE,
    signataire: p.signed_by ?? '',
    abrogeLe: abroge ? (p.ended_at?.slice(0, 10) ?? today) : null,
  };
}
