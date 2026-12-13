// Documents rédigés avec l'IA : contenu éditable → document officiel (PDF).
import type { DocContent } from '@shared/documentAi.ts';
import type { OfficialDoc } from '@/features/citizen/arretePdf';
import { longDate } from '@/features/citizen/arreteText';

export type { DocContent };
export { DOC_TYPES } from '@shared/documentAi.ts';

export interface AiDocument {
  id: string; ref: string; doc_type: string; title: string; content: DocContent;
  created_by: string; created_by_name: string | null; created_at: string; updated_at: string; updated_by_name: string | null;
}

/** Document vide (gabarit « note ») daté du jour. */
export function emptyContent(today: string, signataire = ''): DocContent {
  return {
    typeDocument: 'Note de service', intitule: 'NOTE DE SERVICE', numero: '', objet: '', meta: [], autorite: '', preambule: '',
    formule: '', sautDePage: false, corps: '', faitA: 'Paris', date: today, signature: '', signataire,
  };
}

/** Contenu (éventuellement incomplet, ex. ancien enregistrement) → contenu complet. */
export function withDefaults(c: Partial<DocContent> | null | undefined, today: string): DocContent {
  const base = emptyContent(today);
  const out = { ...base, ...(c ?? {}) } as DocContent;
  out.meta = Array.isArray(out.meta) ? out.meta.filter((m) => m && typeof m === 'object').map((m) => ({ label: String(m.label ?? ''), value: String(m.value ?? '') })) : [];
  return out;
}

/** Contenu → document au modèle officiel (papier des arrêtés, gabarit adapté). */
export function officialOf(c: DocContent, opts: { projet?: boolean } = {}): OfficialDoc {
  const intitule = [c.intitule.trim(), c.numero.trim() ? `n°${c.numero.trim()}` : ''].filter(Boolean).join(' ');
  return {
    title: [intitule || c.typeDocument, c.objet].filter(Boolean).join(' — ') || 'Document',
    intitule, objet: c.objet, meta: c.meta,
    autorite: c.autorite || null, preambule: c.preambule, formule: c.formule || null, sautDePage: c.sautDePage,
    corps: c.corps,
    lieuDate: c.faitA.trim() ? `Fait à ${c.faitA.trim()}, le ${longDate(c.date)}.` : null,
    signature: c.signature, signataire: c.signataire,
    watermark: opts.projet ? { text: 'PROJET', color: [0.2, 0.2, 0.2] } : null,
  };
}

/** Nom de fichier lisible : « Note-de-service-12 ». */
export function fileBase(c: DocContent, ref?: string): string {
  const base = `${c.typeDocument || 'Document'}${c.numero.trim() ? `-${c.numero.trim()}` : ref ? `-${ref}` : ''}`;
  return base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'Document';
}
