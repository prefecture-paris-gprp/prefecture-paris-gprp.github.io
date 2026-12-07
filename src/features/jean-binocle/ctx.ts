import { createContext, useContext } from 'react';
import type { JbNode, JbState, SolveResult } from './api';

export type Win = { type: 'journal'; tab?: string } | { type: 'object'; key: string } | { type: 'doc'; key: string } | { type: 'trace'; key: string } | { type: 'epilogue' };

export interface HuntCtx {
  uid: string;
  state: JbState;
  node: (key: string) => JbNode | undefined;
  children: (parent: string) => JbNode[];
  isDone: (key: string) => boolean;
  open: (w: Win | null) => void;
  notify: (text: string, tone?: 'item' | 'clue' | 'info' | 'error') => void;
  discover: (key: string) => Promise<void>;
  view: (key: string) => void;
  solve: (key: string, answer: string) => Promise<SolveResult>;
  hint: (key: string) => Promise<void>;
  reset: () => Promise<void>;
  sound: boolean;
  setSound: (on: boolean) => void;
  quit: () => void;
}

export const Ctx = createContext<HuntCtx | null>(null);
export function useHunt(): HuntCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('Opération Jean Binocle inactive');
  return c;
}
