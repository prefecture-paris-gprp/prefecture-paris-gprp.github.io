// Relevé bancaire collé depuis Excel (ou un tableau Markdown / CSV) comparé à
// une déclaration hebdomadaire. Tout est calculé dans le navigateur : rien
// n'est envoyé ni enregistré.

export type Classe = 'ca' | 'charges' | 'salaires' | 'retrait' | 'impots' | 'ignore';
export const CLASSES: { value: Classe; label: string; help: string }[] = [
  { value: 'ca', label: 'Chiffre d’affaires', help: 'Encaissements de l’activité (factures, compensations…)' },
  { value: 'charges', label: 'Charges', help: 'Dépenses déductibles (achats, fournitures…)' },
  { value: 'salaires', label: 'Salaires', help: 'Paies versées aux salariés' },
  { value: 'retrait', label: 'Retrait (informatif)', help: 'Retraits d’espèces : affichés à part, comptés nulle part' },
  { value: 'impots', label: 'Impôts payés', help: 'Paiement des impôts : ni CA ni charge' },
  { value: 'ignore', label: 'Ignorer', help: 'Ligne sans rapport avec l’activité' },
];

export interface Ligne {
  n: number;                  // numéro de ligne (ordre du collage)
  date: string | null;        // AAAA-MM-JJ
  heure: string;
  sens: 'entree' | 'sortie';
  categorie: string;
  libelle: string;
  contrepartie: string;
  montant: number;            // signé (sortie négative)
  prisEnCompte: boolean;
  groupe: string;             // clé de regroupement pour le classement
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** « -1 234,50 € », « 1.234 », « (500) » → nombre (NaN si illisible). */
export function parseMontant(raw: string): number {
  let s = raw.replace(/[\s\u00a0\u202f\u20ac$]/g, '').replace(/[\u2212\u2013]/g, '-');
  if (/^\(.*\)$/.test(s)) s = `-${s.slice(1, -1)}`;
  if (!s || !/\d/.test(s)) return Number.NaN;
  // Séparateur décimal : la virgule (format français) ; le point seul suivi de 3 chiffres est un séparateur de milliers.
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const v = Number(s);
  return Number.isFinite(v) ? v : Number.NaN;
}

/** « 13/12/2026 22:24 », « 2026-12-13 », nombre de série Excel → date AAAA-MM-JJ. */
export function parseDate(raw: string): { date: string | null; heure: string } {
  const s = raw.trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ T]+(\d{1,2})[:h](\d{2}))?/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return { date: `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`, heure: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : '' };
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, heure: m[4] ? `${m[4]}:${m[5]}` : '' };
  if (/^\d{5}(\.\d+)?$/.test(s)) {           // date Excel (jours depuis le 30/12/1899)
    const n = Number(s); const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
    const min = Math.round((n % 1) * 1440);
    return { date: d.toISOString().slice(0, 10), heure: min ? `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` : '' };
  }
  return { date: null, heure: '' };
}

type Col = 'date' | 'sens' | 'source' | 'categorie' | 'libelle' | 'contrepartie' | 'montant' | 'pris' | 'entree' | 'sortie';
const HEADERS: [Col, RegExp][] = [
  ['date', /^date/], ['sens', /^sens|^type$/], ['source', /^source|^compte/], ['categorie', /^categ/], ['libelle', /^libel|^motif|^objet|^description/],
  ['contrepartie', /^contrepartie|^tiers|^beneficiaire|^emetteur|^de \/ a/], ['montant', /^montant|^somme|^valeur/], ['pris', /^pris en compte|^valide|^statut/],
  ['entree', /^entree|^credit|^recette/], ['sortie', /^sortie|^debit|^depense/],
];
/** Colonnes de l'export bancaire du jeu, utilisées quand le collage n'a pas d'en-tête. */
const DEFAULT_ORDER: Col[] = ['date', 'sens', 'source', 'categorie', 'libelle', 'contrepartie', 'montant', 'pris'];

function splitRow(line: string): string[] {
  if (line.includes('\t')) return line.split('\t');
  if (/^\s*\|/.test(line)) return line.trim().replace(/^\||\|$/g, '').split('|');
  if (line.includes(';')) return line.split(';');
  return line.split(',');
}

/** Valeur de groupe : la contrepartie (personne) est retirée, le reste décrit le type d'opération. */
function groupOf(sens: Ligne['sens'], categorie: string, libelle: string): string {
  const lib = libelle.replace(/\s+/g, ' ').trim();
  return `${sens === 'entree' ? 'Entrée' : 'Sortie'} · ${categorie || '—'}${lib ? ` · ${lib}` : ''}`;
}

/** Texte collé → lignes du relevé (en-têtes répétés, séparateurs Markdown et lignes vides ignorés). */
export function parseReleve(text: string): { lignes: Ligne[]; ignorees: number } {
  const rows = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim()).map((l) => splitRow(l).map((c) => c.trim().replace(/^"|"$/g, '')));
  let cols: Col[] | null = null;
  const lignes: Ligne[] = []; let ignorees = 0;
  for (const r of rows) {
    if (r.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;
    const mapped = r.map((c) => HEADERS.find(([, re]) => re.test(norm(c)))?.[0] ?? null);
    if (mapped.includes('date') && (mapped.includes('montant') || mapped.includes('entree'))) { cols = mapped as Col[]; continue; }
    const use = cols ?? DEFAULT_ORDER;
    const get = (k: Col) => { const i = use.indexOf(k); return i >= 0 ? (r[i] ?? '') : ''; };
    const { date, heure } = parseDate(get('date'));
    let montant = parseMontant(get('montant'));
    if (Number.isNaN(montant) && (use.includes('entree') || use.includes('sortie'))) {
      const e = parseMontant(get('entree')); const s = parseMontant(get('sortie'));
      montant = (Number.isNaN(e) ? 0 : Math.abs(e)) - (Number.isNaN(s) ? 0 : Math.abs(s));
      if (Number.isNaN(e) && Number.isNaN(s)) montant = Number.NaN;
    }
    if (!date || Number.isNaN(montant)) { ignorees += 1; continue; }
    const sensTxt = norm(get('sens'));
    const sens: Ligne['sens'] = sensTxt.startsWith('sort') || sensTxt.startsWith('deb') ? 'sortie' : sensTxt.startsWith('entr') || sensTxt.startsWith('cred') ? 'entree' : montant < 0 ? 'sortie' : 'entree';
    montant = sens === 'sortie' ? -Math.abs(montant) : Math.abs(montant);
    const pris = norm(get('pris'));
    const categorie = get('categorie'); const libelle = get('libelle');
    lignes.push({ n: lignes.length + 1, date, heure, sens, categorie, libelle, contrepartie: get('contrepartie').replace(/\s+/g, ' '),
      montant, prisEnCompte: !(pris.startsWith('non') || pris === 'false' || pris === '0'), groupe: groupOf(sens, categorie, libelle) });
  }
  return { lignes, ignorees };
}

/** Classement proposé pour un groupe d'opérations (modifiable par l'agent). */
export function defaultClasse(l: Pick<Ligne, 'sens' | 'categorie' | 'libelle'>): Classe {
  const t = norm(`${l.categorie} ${l.libelle}`);
  if (/impot|impots|taxe|amende|sac d.impot/.test(t)) return 'impots';
  if (/paie|salaire|prime|remuneration/.test(t)) return 'salaires';
  if (l.sens === 'entree') return 'ca';
  if (/retrait|especes/.test(t)) return 'retrait';
  return 'charges';
}

export interface Totaux { ca: number; charges: number; salaires: number; retrait: number; impots: number; ignore: number }
export interface Comparaison {
  dansPeriode: Ligne[]; horsPeriode: Ligne[]; nonPrises: Ligne[];
  /** Salaires versés après la semaine (date de versement indiquée), comptés pour la semaine déclarée. */
  salairesHorsSemaine: Ligne[];
  totaux: Totaux;
  groupes: { groupe: string; classe: Classe; nombre: number; total: number }[];
  salaries: { nom: string; declare: number | null; verse: number; lignes: number }[];
}

/** Clé de comparaison des noms : « DELPORTE Hugo » = « Hugo Delporte ». */
export const nameKey = (s: string) => norm(s).replace(/[^a-z ]/g, ' ').split(' ').filter(Boolean).sort().join(' ');

export const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Lignes de la semaine (lundi → dimanche) classées, totaux et paies par salarié.
 *  salairesLe : date à laquelle l'entreprise a versé les salaires de cette semaine (la semaine même
 *  ou la suivante) ; seules les paies de ce jour comptent alors comme salaires de la semaine. */
export function compare(lignes: Ligne[], semaine: { debut: string; fin: string } | null, classes: Record<string, Classe>,
  declares: { nom: string; salaire: number }[], salairesLe: string | null = null): Comparaison {
  const nonPrises = lignes.filter((l) => !l.prisEnCompte);
  const prises = lignes.filter((l) => l.prisEnCompte);
  const classeOf = (l: Ligne) => classes[l.groupe] ?? defaultClasse(l);
  const enSemaine = (l: Ligne) => !semaine || (l.date! >= semaine.debut && l.date! <= semaine.fin);
  const jourPaie = semaine && salairesLe && salairesLe >= semaine.debut && salairesLe <= addDays(semaine.fin, 7) ? salairesLe : null;
  const retenue = (l: Ligne) => (jourPaie && classeOf(l) === 'salaires' ? l.date === jourPaie : enSemaine(l));
  const dans = prises.filter(retenue);
  const hors = semaine ? prises.filter((l) => !retenue(l)) : [];
  const salairesHorsSemaine = dans.filter((l) => !enSemaine(l));
  const totaux: Totaux = { ca: 0, charges: 0, salaires: 0, retrait: 0, impots: 0, ignore: 0 };
  const groupes = new Map<string, { groupe: string; classe: Classe; nombre: number; total: number }>();
  const verse = new Map<string, { nom: string; verse: number; lignes: number }>();
  for (const l of dans) {
    const c = classes[l.groupe] ?? defaultClasse(l);
    // CA : entrées comptées positivement (un remboursement sortant le diminue) ; dépenses en valeur absolue.
    totaux[c] += c === 'ca' ? l.montant : -l.montant;
    const g = groupes.get(l.groupe) ?? { groupe: l.groupe, classe: c, nombre: 0, total: 0 };
    g.nombre += 1; g.total += l.montant; groupes.set(l.groupe, g);
    if (c === 'salaires') {
      const k = nameKey(l.contrepartie || '?');
      const v = verse.get(k) ?? { nom: l.contrepartie || '(sans nom)', verse: 0, lignes: 0 };
      v.verse += -l.montant; v.lignes += 1; verse.set(k, v);
    }
  }
  const salaries: Comparaison['salaries'] = [];
  const vus = new Set<string>();
  for (const d of declares) {
    const k = nameKey(d.nom); vus.add(k);
    const v = verse.get(k);
    salaries.push({ nom: d.nom, declare: d.salaire, verse: v?.verse ?? 0, lignes: v?.lignes ?? 0 });
  }
  for (const [k, v] of verse) if (!vus.has(k)) salaries.push({ nom: v.nom, declare: null, verse: v.verse, lignes: v.lignes });
  return { dansPeriode: dans, horsPeriode: hors, nonPrises, salairesHorsSemaine, totaux, groupes: [...groupes.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total)), salaries };
}

/** Valeurs d'une déclaration rectificative établie d'après le relevé :
 *  CA et charges de la semaine, salariés réellement payés (montants versés). */
export interface ReleveApply { ca: number; charges: number; salaries: { nom: string; salaire: number }[]; note: string }
export function applyValues(cmp: Comparaison, debut: string | null, fin: string | null, kind: 'rectification' | 'declaration' = 'rectification', salairesLe: string | null = null): ReleveApply {
  const salaries = cmp.salaries.filter((s) => s.verse > 0).map((s) => ({ nom: s.nom, salaire: Math.round(s.verse) }));
  const ecart = cmp.totaux.salaires - salaries.reduce((t, s) => t + s.salaire, 0);
  if (ecart > 0) salaries.push({ nom: '(paies sans bénéficiaire)', salaire: Math.round(ecart) });
  const p = debut && fin ? ` du ${debut.split('-').reverse().join('/')} au ${fin.split('-').reverse().join('/')}` : '';
  return { ca: Math.round(cmp.totaux.ca), charges: Math.max(0, Math.round(cmp.totaux.charges)), salaries,
    note: `${kind === 'declaration' ? 'Déclaration' : 'Rectification'} établie d’après le relevé bancaire${p}.${salairesLe ? ` Salaires versés le ${salairesLe.split('-').reverse().join('/')}.` : ''}` };
}

/** Date de versement des salaires notée dans une déclaration (« Salaires versés le 15/12/2026 »). */
export function salairesLeDeNote(note: string | null | undefined): string | null {
  const m = /Salaires versés le (\d{2})\/(\d{2})\/(\d{4})/.exec(note ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Jours de paie trouvés dans le relevé, de la semaine déclarée aux 7 jours qui suivent. */
export function joursDePaie(lignes: Ligne[], semaine: { debut: string; fin: string }, classes: Record<string, Classe>): { date: string; nombre: number; total: number }[] {
  const fin = addDays(semaine.fin, 7);
  const m = new Map<string, { date: string; nombre: number; total: number }>();
  for (const l of lignes) {
    if (!l.prisEnCompte || !l.date || l.date < semaine.debut || l.date > fin) continue;
    if ((classes[l.groupe] ?? defaultClasse(l)) !== 'salaires') continue;
    const j = m.get(l.date) ?? { date: l.date, nombre: 0, total: 0 };
    j.nombre += 1; j.total += -l.montant; m.set(l.date, j);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Date proposée : le seul jour de paie trouvé ; plusieurs jours (paie de la semaine précédente
 *  et de celle-ci) : aucun choix automatique, l'entreprise choisit. */
export function datePaieProposee(jours: { date: string }[]): string | null {
  return jours.length === 1 ? jours[0]!.date : null;
}
