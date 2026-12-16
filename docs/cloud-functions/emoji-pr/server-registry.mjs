import { fail } from './catalogue.mjs';

export const REGISTRY_URL = 'https://raw.githubusercontent.com/pvme/pvme-settings/refs/heads/master/emojis/emojis_v2.json';
export const REGISTRY_UNAVAILABLE = 'Production emoji server registry is temporarily unavailable.';
const TTL = 5 * 60 * 1000;
const caches = new WeakMap();

function parseRegistry(catalogue) {
  if (!Array.isArray(catalogue?.servers) || !catalogue.servers.length) throw new Error('Missing servers');
  const numbers = new Set();
  const mapping = new Map();
  const guilds = new Set();
  for (const entry of catalogue.servers) {
    const number = entry?.server;
    if (typeof number !== 'string' || !/^[1-9]\d*$/.test(number) ||
        !Number.isSafeInteger(Number(number)) || numbers.has(number)) throw new Error('Invalid server number');
    numbers.add(number);
    // Invite-only rows are valid catalogue entries with no authorised upload destination.
    if (!Object.hasOwn(entry, 'guild_id')) continue;
    const guild = entry.guild_id;
    if (typeof guild !== 'string' || !/^[1-9]\d{16,19}$/.test(guild) ||
        BigInt(guild) > 0xffffffffffffffffn || guilds.has(guild)) throw new Error('Invalid guild ID');
    guilds.add(guild);
    mapping.set(number, guild);
  }
  if (!mapping.size) throw new Error('Missing guild IDs');
  return mapping;
}

export async function loadServerRegistry(request = fetch) {
  let cache = caches.get(request);
  if (!cache) {
    cache = { mapping: null, expiresAt: 0, pending: null };
    caches.set(request, cache);
  }
  if (Date.now() < cache.expiresAt) return cache.mapping;
  if (!cache.pending) {
    cache.pending = (async () => {
      try {
        const response = await request(REGISTRY_URL, {
          redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(10_000)
        });
        if (!response.ok) throw new Error('Registry HTTP request failed');
        const mapping = parseRegistry(await response.json());
        cache.mapping = mapping;
        cache.expiresAt = Date.now() + TTL;
        return mapping;
      } catch {
        fail(503, REGISTRY_UNAVAILABLE);
      }
    })().finally(() => { cache.pending = null; });
  }
  return cache.pending;
}
