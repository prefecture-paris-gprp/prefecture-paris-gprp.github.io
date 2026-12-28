// Logique d'envoi Discord, sans dépendance Deno (testée sous Node/Vitest).

export interface OutboxItem {
  id: string;
  event_type: string;
  company_id: string | null;
  message: string;
  link: string | null;
  attempts: number;
  recipient_discord_id: string | null;
  company_name: string | null;
  /** Variables de l'événement, modèle de message, webhook et mention configurés. */
  payload?: Record<string, unknown> | null;
  template?: string | null;
  webhook_url?: string | null;
  mention_mode?: 'aucune' | 'destinataire' | 'role' | null;
  role_id?: string | null;
  /** Rôle Discord du service concerné (mention « personne concernée » d'un service). */
  mention_role_id?: string | null;
}

export interface DiscordConfig { guild_id?: string; channel_id?: string; enabled?: boolean; site_url?: string }

export interface DiscordPayload {
  content: string;
  allowed_mentions: { parse: never[]; users: string[]; roles: string[] };
}

const SNOWFLAKE = /^[0-9]{5,25}$/;
export const WEBHOOK_RE = /^https:\/\/(ptb\.|canary\.)?(discord|discordapp)\.com\/api\/webhooks\/[0-9]{5,25}\/[A-Za-z0-9_-]{20,200}$/;

/** Neutralise les mentions et le balisage injectés par les données. */
function clean(v: unknown): string {
  return String(v ?? '').replace(/@(everyone|here)/gi, '@\u200b$1').replace(/<@[!&]?\d+>/g, '').replace(/<#\d+>/g, '');
}

/** Remplace {variable} dans un modèle ; {mention} et {lien} sont fournis par l'envoi. */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (all, k: string) => (k in vars ? vars[k]! : all));
}

/** Construit le message. Seule la mention choisie est autorisée (allowed_mentions),
 *  aucune mention globale possible même si un modèle ou une donnée en contient. */
export function buildPayload(item: OutboxItem, cfg: DiscordConfig): DiscordPayload {
  const mode = item.mention_mode ?? 'destinataire';
  // Message groupé : chaque destinataire est mentionné (payload.mentions), sinon la personne concernée.
  const grouped = Array.isArray(item.payload?.mentions) ? (item.payload.mentions as unknown[]).map(String).filter((u) => SNOWFLAKE.test(u)) : [];
  // Déjà annoncé au rôle : seule la personne concernée est mentionnée (pas de nouvelle mention du rôle).
  const personOnly = item.payload?.personne_seule === true;
  const users = mode !== 'destinataire' && !personOnly ? []
    : grouped.length ? [...new Set(grouped)].slice(0, 100)
    : item.recipient_discord_id && SNOWFLAKE.test(item.recipient_discord_id) ? [item.recipient_discord_id] : [];
  const roleId = personOnly ? null : mode === 'role' ? item.role_id : mode === 'destinataire' && users.length === 0 ? item.mention_role_id : null;
  const roles = roleId && SNOWFLAKE.test(roleId) ? [roleId] : [];
  // Rôles mentionnés en plus (ex. Finances publiques sur une nouvelle demande de moyens).
  const extra = Array.isArray(item.payload?.extra_roles) ? (item.payload.extra_roles as unknown[]).map(String) : [];
  for (const r of extra) if (SNOWFLAKE.test(r) && !roles.includes(r)) roles.push(r);
  const mention = [...users.map((u) => `<@${u}>`), ...roles.map((r) => `<@&${r}>`)].join(' ');
  const link = item.link && cfg.site_url ? `${cfg.site_url.replace(/\/$/, '')}${item.link}` : '';
  let content: string;
  if (item.template) {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(item.payload ?? {})) if (typeof v !== 'object' || v === null) vars[k] = clean(v);
    vars.message ??= clean(item.message);
    if (item.company_name) vars.entreprise = clean(item.company_name).replace(/[*_`~|]/g, '');
    // Le modèle (saisi par un administrateur) est lui aussi nettoyé des mentions globales.
    content = renderTemplate(clean(item.template).replace(/\\n/g, '\n'), { ...vars, mention, lien: link });
    content = content.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } else {
    const header = item.company_name ? `**${item.company_name.replace(/[*_`~|]/g, '')}** — ` : '';
    content = `${mention ? mention + ' ' : ''}${header}${clean(item.message)}${link ? '\n' + link : ''}`;
  }
  return { content: content.slice(0, 1900), allowed_mentions: { parse: [], users, roles } };
}

export type SendResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string; retryAfterSeconds?: number; permanent?: boolean };

/** Envoie via le webhook de l'événement s'il existe, sinon au salon du bot.
 *  `fetchImpl` est injecté pour les tests. */
export async function sendToDiscord(
  payload: DiscordPayload, cfg: DiscordConfig, botToken: string | undefined, fetchImpl: typeof fetch = fetch, webhookUrl?: string | null,
  attachment?: { name: string; bytes: Uint8Array; type: string } | null,
): Promise<SendResult> {
  let url: string;
  const headers: Record<string, string> = attachment ? {} : { 'Content-Type': 'application/json' };
  if (webhookUrl) {
    if (!WEBHOOK_RE.test(webhookUrl)) return { ok: false, error: 'Webhook invalide', permanent: true };
    url = `${webhookUrl}?wait=true`;
  } else {
    if (!cfg.channel_id || !SNOWFLAKE.test(cfg.channel_id)) return { ok: false, error: 'Ni webhook ni salon Discord configuré', permanent: true };
    if (!botToken) return { ok: false, error: 'Jeton du bot absent', permanent: true };
    url = `https://discord.com/api/v10/channels/${cfg.channel_id}/messages`;
    headers.Authorization = `Bot ${botToken}`;
  }
  let res: Response;
  try {
    let body: BodyInit = JSON.stringify(payload);
    if (attachment) {
      // Image jointe (bulletin) : multipart, l'image s'affiche dans le message.
      const form = new FormData();
      form.append('payload_json', JSON.stringify({ ...payload, attachments: [{ id: 0, filename: attachment.name }] }));
      form.append('files[0]', new Blob([attachment.bytes as unknown as BlobPart], { type: attachment.type }), attachment.name);
      body = form;
    }
    res = await fetchImpl(url, { method: 'POST', headers, body });
  } catch (e) {
    return { ok: false, error: `Réseau : ${(e as Error).message}` };
  }
  if (res.ok) {
    const body = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, messageId: body.id ?? '' };
  }
  // Ne jamais journaliser le token, l'URL du webhook ni l'en-tête d'autorisation.
  const text = (await res.text().catch(() => '')).slice(0, 300);
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after') ?? '5');
    return { ok: false, error: 'HTTP 429 (limite de débit)', retryAfterSeconds: Math.ceil(Number.isFinite(retry) ? retry : 5) };
  }
  return { ok: false, error: `HTTP ${res.status} ${text}`, permanent: res.status === 400 || res.status === 403 || res.status === 404 };
}

/** Compare deux chaînes en temps constant (secret d'appel planifié). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
