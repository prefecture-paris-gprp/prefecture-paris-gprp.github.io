import type { ReactNode } from 'react';
import type { AutreImpot } from '@/features/fiscal/rules';

export interface PeriodInfo { period: string; start: string; end: string; deadline: string; open: boolean }
export interface Tranche0 { taux: number; jusqua: number | null; libelle?: string }
export interface TaxRules { version: number; baremeIS: Tranche0[]; baremeCot: Tranche0[]; baremeCotBase: string; majoration: number; delaiJours: number; delaiPaiementJours: number; autresImpots?: AutreImpot[] }
export interface TaxOverview {
  period: string; deadline: string; declared: boolean; amountDue: number; activeEmployees: number; weeklyPayroll: number;
  exemption: null | { rang: number; sur: number; exoIS: number; exoCot: number; degressif: boolean; fin: string };
  rules: TaxRules | null;
}

/** Ce que le corps d'une étape peut faire (sommaire). */
export interface TourApi { goTo: (index: number) => void; chapters: { name: string; index: number; count: number }[]; current: number }

export interface TourStep {
  title: string;
  body: ReactNode | ((api: TourApi) => ReactNode);
  icon?: ReactNode;
  chapter?: string;
  /** Page (et onglet) à afficher pendant l'étape. */
  route?: string;
  /** Valeur de l'attribut data-tour de l'élément à mettre en lumière. */
  target?: string;
  /** Élément de repli si la cible n'est pas affichée (bouton réservé, onglet masqué…). */
  fallback?: string;
  /** Étape « sommaire » : la bulle s'élargit. */
  wide?: boolean;
}

export interface TourData { companyId: string; companyName: string; leader: boolean; info: PeriodInfo | null; overview: TaxOverview | null }
