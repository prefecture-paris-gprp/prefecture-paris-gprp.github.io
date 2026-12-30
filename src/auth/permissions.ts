/** Codes de permission — miroir du catalogue SQL (table public.permissions). */
export const PERMISSIONS = [
  'admin.users', 'admin.permissions', 'admin.settings', 'audit.read', 'discord.manage',
  'dossiers.read', 'dossiers.create', 'dossiers.update', 'dossiers.archive', 'dossiers.delete',
  'rh.read', 'rh.write', 'rh.contracts', 'rh.countersign', 'rh.sanctions', 'rh.absences',
  'paie.hours', 'paie.read', 'paie.validate', 'paie.pay', 'paie.rules',
  'finance.read', 'finance.declarations', 'finance.payments', 'finance.rules',
  'companies.manage', 'companies.sanctions',
  'calendar.read', 'calendar.write', 'calendar.override',
  'security.visitors', 'security.items', 'security.notes', 'security.watchlist', 'security.watchlist_write',
  'documents.read', 'documents.write', 'documents.archive',
  'messages.services',
  'budget.read', 'budget.manage', 'budget.decide', 'budget.decide_alone',
  'docgen.use', 'docgen.manage',
  'org.manage',
  'info.publish', 'info.companies',
  'reglement.manage',
  'direction.read', 'tasks.manage', 'rh.recruit', 'rh.trainings', 'rh.evaluations', 'licences.manage', 'finance.controls', 'admin.backup', 'convoy.manage', 'admin.activity', 'citizens.publish', 'citizens.identities', 'crise.read', 'crise.manage', 'admin.view_as', 'citizens.requests', 'chat.conseiller', 'chat.admin', 'gallery.manage', 'contact.manage', 'associations.manage', 'permis.read', 'permis.write', 'permis.decide', 'radiations.read', 'radiations.manage', 'portable.access',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export interface PermissionCheck {
  /** Toutes les permissions requises. */
  all?: Permission[];
  /** Au moins une de ces permissions. */
  any?: Permission[];
}

export function satisfies(granted: ReadonlySet<string>, check: PermissionCheck | undefined): boolean {
  if (!check) return true;
  if (check.all && !check.all.every((p) => granted.has(p))) return false;
  if (check.any && check.any.length > 0 && !check.any.some((p) => granted.has(p))) return false;
  return true;
}
