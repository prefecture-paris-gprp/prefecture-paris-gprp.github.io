// Opération Jean Binocle : accès serveur. Toute la progression est validée par
// les fonctions jb_* (aucune écriture directe, aucune réponse côté navigateur).
import { supabase } from '@/lib/supabase';

export type Block = { t: string; x?: string; [k: string]: unknown };
export interface Doc { style?: string; title?: string; ref?: string; parent?: string; file?: string; blocks?: Block[]; [k: string]: unknown }
export interface JbNode {
  key: string; kind: 'chapitre' | 'trace' | 'objet' | 'document' | 'puzzle' | 'lieu'; chapter: number; title: string; route: string | null;
  open: boolean; done?: boolean; content: Record<string, unknown>; hints?: string[]; hints_total?: number; solve_text?: string | null;
}
export interface Progress {
  status: 'en_cours' | 'termine'; chapter: number; chapters_done: number[]; found: string[]; items: string[]; codes: string[]; solved: string[]; viewed: string[];
  hints_used: number; wrong: number; false_leads: number; badge: 'or' | 'argent' | 'bronze' | null; started_at: string; updated_at: string; finished_at: string | null;
  log: { at: string; x: string }[]; total_traces: number; total_documents: number;
}
export interface JbState { active: boolean; eligible: boolean; progress?: Progress; nodes?: JbNode[] }
export interface SolveResult { ok: boolean; message?: string | null; false_lead?: boolean; state?: JbState }

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const jb = {
  state: () => call<JbState>('jb_state'),
  activate: (code: string) => call<{ ok: boolean; message?: string; state?: JbState }>('jb_activate', { p_code: code }),
  discover: (key: string) => call<JbState>('jb_discover', { p_key: key }),
  view: (key: string) => call<JbState>('jb_view', { p_key: key }),
  solve: (key: string, answer: string) => call<SolveResult>('jb_solve', { p_key: key, p_answer: answer }),
  hint: (key: string) => call<JbState>('jb_hint', { p_key: key }),
  reset: () => call<JbState>('jb_reset'),
  badge: () => call<{ badge: 'or' | 'argent' | 'bronze'; finished_at: string; seconds: number } | null>('jb_badge'),
};

/** Mode chasse : drapeau local par personne (aucune requête quand il est coupé). */
const modeKey = (uid: string) => `jb-mode:${uid}`;
export function readMode(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try { return localStorage.getItem(modeKey(uid)) === '1'; } catch { return false; }
}
export function writeMode(uid: string, on: boolean) {
  try { if (on) localStorage.setItem(modeKey(uid), '1'); else localStorage.removeItem(modeKey(uid)); } catch { /* stockage indisponible */ }
}
export function readNum(key: string): number {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
export function writeNum(key: string, n: number) {
  try { localStorage.setItem(key, String(n)); } catch { /* stockage indisponible */ }
}

export const BADGES = {
  or: { label: "Binocle d'Or", tone: 'from-amber-300 to-amber-500 text-amber-950' },
  argent: { label: "Binocle d'Argent", tone: 'from-slate-200 to-slate-400 text-slate-900' },
  bronze: { label: 'Binocle de Bronze', tone: 'from-orange-300 to-orange-500 text-orange-950' },
} as const;

export function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60);
  if (h >= 48) return `${Math.floor(h / 24)} jours`;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min ${String(s).padStart(2, '0')} s`;
}
