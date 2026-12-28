import { describe, expect, it, vi } from 'vitest';
import { buildPayload, safeEqual, sendToDiscord, type OutboxItem } from './discord';

const item: OutboxItem = { id: '1', event_type: 'bulletin_emis', company_id: 'c', message: 'Bulletin disponible. @everyone <@&123456789>',
  link: '/entreprise/c', attempts: 1, recipient_discord_id: '500000000000000001', company_name: 'Garage *Test*' };
const cfg = { guild_id: '111111', channel_id: '222222', site_url: 'https://exemple.github.io/' };

describe('buildPayload', () => {
  it('mentionne uniquement le dirigeant actuel et interdit les mentions globales', () => {
    const p = buildPayload(item, cfg);
    expect(p.content.startsWith('<@500000000000000001> ')).toBe(true);
    expect(p.allowed_mentions).toEqual({ parse: [], users: ['500000000000000001'], roles: [] });
    expect(p.content).not.toMatch(/@everyone/);
    expect(p.content).not.toMatch(/<@&/);
    expect(p.content).toContain('https://exemple.github.io/entreprise/c');
  });
  it('sans dirigeant actuel : aucune mention', () => {
    const p = buildPayload({ ...item, recipient_discord_id: null }, cfg);
    expect(p.allowed_mentions.users).toEqual([]);
    expect(p.content.startsWith('<@')).toBe(false);
  });
  it('message groupé : chaque destinataire est mentionné, une seule fois', () => {
    const p = buildPayload({ ...item, event_type: 'bulletin_paie', company_name: null, template: '{mention} Votre bulletin de paie {periode} est disponible.\\n{lien}',
      payload: { periode: '2026-S49', mentions: ['500000000000000001', '500000000000000002', '500000000000000002', '@everyone'], keys: ['a', 'b'] } }, cfg);
    expect(p.allowed_mentions.users).toEqual(['500000000000000001', '500000000000000002']);
    expect(p.content.startsWith('<@500000000000000001> <@500000000000000002> Votre bulletin de paie 2026-S49 est disponible.')).toBe(true);
  });
});

describe('sendToDiscord', () => {
  const payload = buildPayload(item, cfg);
  it('succès', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: '999' }), { status: 200 }));
    expect(await sendToDiscord(payload, cfg, 'TOKEN', f)).toEqual({ ok: true, messageId: '999' });
    expect(f.mock.calls[0]![0]).toBe('https://discord.com/api/v10/channels/222222/messages');
  });
  it('panne Discord (503) : échec retentable, sans fuite du token', async () => {
    const f = vi.fn().mockResolvedValue(new Response('Service Unavailable', { status: 503 }));
    const r = await sendToDiscord(payload, cfg, 'SECRET-TOKEN', f);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.permanent).toBe(false); expect(r.error).not.toContain('SECRET-TOKEN'); }
  });
  it('limite de débit (429) : respecte retry-after', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 429, headers: { 'retry-after': '2.5' } }));
    const r = await sendToDiscord(payload, cfg, 'T', f);
    expect(r).toMatchObject({ ok: false, retryAfterSeconds: 3 });
  });
  it('erreur réseau : échec retentable', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    expect(await sendToDiscord(payload, cfg, 'T', f)).toMatchObject({ ok: false });
  });
});

it('safeEqual', () => { expect(safeEqual('Bearer a', 'Bearer a')).toBe(true); expect(safeEqual('Bearer a', 'Bearer b')).toBe(false); });

describe('événements configurés', () => {
  const base: OutboxItem = { id: '2', event_type: 'visiteur_arrive', company_id: null, message: 'x', link: '/calendrier', attempts: 1,
    recipient_discord_id: '400000000000000005', company_name: null, payload: { visiteur: 'Jean <@&999999> @here', heure: '21h05' },
    template: '{mention} Votre visiteur {visiteur} est arrivé à {heure}.\\n{lien}', mention_mode: 'destinataire' };
  it('applique le modèle et ses variables, neutralise les mentions injectées', () => {
    const p = buildPayload(base, cfg);
    expect(p.content).toBe('<@400000000000000005> Votre visiteur Jean  @​here est arrivé à 21h05.\nhttps://exemple.github.io/calendrier');
    expect(p.allowed_mentions).toEqual({ parse: [], users: ['400000000000000005'], roles: [] });
  });
  it('sans mention : personne n’est notifié', () => {
    const p = buildPayload({ ...base, mention_mode: 'aucune' }, cfg);
    expect(p.content.startsWith('Votre visiteur')).toBe(true);
    expect(p.allowed_mentions.users).toEqual([]);
  });
  it('mention de rôle', () => {
    const p = buildPayload({ ...base, mention_mode: 'role', role_id: '777777777' }, cfg);
    expect(p.content.startsWith('<@&777777777>')).toBe(true);
    expect(p.allowed_mentions).toEqual({ parse: [], users: [], roles: ['777777777'] });
  });
  it('déjà annoncé au rôle : mentionne seulement la personne concernée', () => {
    const p = buildPayload({ ...base, mention_mode: 'role', role_id: '777777777', payload: { ...base.payload, personne_seule: true, mentions: ['400000000000000005'] } }, cfg);
    expect(p.allowed_mentions).toEqual({ parse: [], users: ['400000000000000005'], roles: [] });
    expect(p.content).not.toContain('<@&');
  });
  it('envoi par webhook, sans jeton de bot', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: '5' }), { status: 200 }));
    const hook = 'https://discord.com/api/webhooks/123456789012/AbCdEfGhIjKlMnOpQrStUvWxYz';
    expect(await sendToDiscord(buildPayload(base, cfg), {}, undefined, f, hook)).toEqual({ ok: true, messageId: '5' });
    expect(f.mock.calls[0]![0]).toBe(`${hook}?wait=true`);
    expect((f.mock.calls[0]![1] as RequestInit).headers).not.toHaveProperty('Authorization');
  });
  it('webhook invalide refusé sans appel', async () => {
    const f = vi.fn();
    expect(await sendToDiscord(buildPayload(base, cfg), {}, undefined, f, 'https://evil.example/hook')).toMatchObject({ ok: false, permanent: true });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('budget : rôle du service et image jointe', () => {
  const item: OutboxItem = { id: '3', event_type: 'budget_decision', company_id: null, message: 'x', link: '/budget', attempts: 1, recipient_discord_id: null,
    company_name: null, payload: { ref: 'DM-ABC', attachment: { bucket: 'b', path: 'p' } as unknown as string }, template: '{mention} {ref}', mention_mode: 'destinataire', mention_role_id: '1205629589515276359' };
  it('mention du rôle du service', () => {
    const p = buildPayload(item, cfg);
    expect(p.content).toBe('<@&1205629589515276359> DM-ABC');
    expect(p.allowed_mentions.roles).toEqual(['1205629589515276359']);
  });
  it('nouvelle demande : rôle du service et rôle des Finances publiques', () => {
    const p = buildPayload({ ...item, event_type: 'budget_demande', payload: { ref: 'DM-ABC', extra_roles: ['1300000000000000001', 'pas-un-id'] } }, cfg);
    expect(p.content).toBe('<@&1205629589515276359> <@&1300000000000000001> DM-ABC');
    expect(p.allowed_mentions.roles).toEqual(['1205629589515276359', '1300000000000000001']);
  });
  it('finances seules si le service n’a pas de rôle', () => {
    const p = buildPayload({ ...item, mention_role_id: null, payload: { ref: 'DM-ABC', extra_roles: ['1300000000000000001'] } }, cfg);
    expect(p.content).toBe('<@&1300000000000000001> DM-ABC');
  });
  it('envoi multipart avec le bulletin', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: '7' }), { status: 200 }));
    const hook = 'https://discord.com/api/webhooks/123456789012/AbCdEfGhIjKlMnOpQrStUvWxYz';
    const r = await sendToDiscord(buildPayload(item, cfg), {}, undefined, f, hook, { name: 'DM-ABC.png', bytes: new Uint8Array([1, 2]), type: 'image/png' });
    expect(r).toEqual({ ok: true, messageId: '7' });
    const body = (f.mock.calls[0]![1] as RequestInit).body as FormData;
    expect(body.get('payload_json')).toContain('DM-ABC.png');
    expect(body.get('files[0]')).toBeInstanceOf(Blob);
  });
});
