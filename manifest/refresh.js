import { readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { manifestPath, loadManifest, walkManifest, validate, types, isThread, validId, assertPublishingPreserved } from './manifest.js';

const root = fileURLToPath(new URL('./', import.meta.url));
// Match Discord ordering, with numeric IDs as a stable tie-breaker.
const compareId = (a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0;
const order = (a, b) => Number([2, 13].includes(a.type)) - Number([2, 13].includes(b.type))
  || (a.position ?? 0) - (b.position ?? 0) || compareId(a, b);
// Keep property order, indentation and compact channel/thread lines consistent.
export function formatManifest(manifest) {
  const keys = ['schemaVersion', 'guildId', 'categories', 'uncategorised', 'unresolvedMappings', 'id', 'name', 'type', 'publisherManaged', 'files', 'channels', 'threads', 'reason'];
  const ordered = node => Object.keys(node).sort((a, b) => keys.indexOf(a) - keys.indexOf(b));
  function line(node, depth) {
    const indent = '  '.repeat(depth), child = ordered(node).find(key => key === 'channels' || key === 'threads');
    const fields = ordered(node).filter(key => key !== child).map(key => `${JSON.stringify(key)}: ${JSON.stringify(node[key])}`);
    if (!child) return `${indent}{ ${fields.join(', ')} }`;
    const prefix = `${indent}{ ${fields.join(', ')}, ${JSON.stringify(child)}: [`;
    return prefix + (node[child].length ? '\n' + node[child].map(node => line(node, depth + 1)).join(',\n') + `\n${indent}] }` : '] }');
  }
  return '{\n' + ordered(manifest).map(key => {
    const value = manifest[key];
    if (!Array.isArray(value) || !value.length) return `  "${key}": ${JSON.stringify(value)}`;
    return `  "${key}": [\n` + value.map(node => line(node, 2)).join(key === 'categories' ? ',\n\n' : ',\n') + '\n  ]';
  }).join(',\n') + '\n}\n';
}
// Rebuild the hierarchy from Discord while carrying forward manual publishing settings.
export function rebuild(previous, channels) {
  if (!Array.isArray(channels) || !channels.length) throw new Error('Empty/invalid Discord inventory; no candidate written');
  // Index the existing manifest, raw Discord responses and rebuilt nodes by ID.
  const old = new Map([...walkManifest(previous)].map(({ node }) => [node.id, node])), raw = new Map(), nodes = new Map();
  for (const channel of channels) {
    if (!validId(channel.id) || raw.has(channel.id) || !types[channel.type] || !channel.name
      || (!isThread(types[channel.type]) && !Number.isInteger(channel.position))) throw new Error(`Invalid/duplicate channel: ${channel.id}`);
    raw.set(channel.id, channel);
  }
  const missing = [...old.keys()].filter(id => !raw.has(id));
  if (missing.length) throw new Error(`Previously known channels inaccessible/missing: ${missing.join(', ')}`);
  for (const channel of [...raw.values()].sort(order)) {
    const prior = old.get(channel.id), type = types[channel.type];
    if (isThread(type) && !prior) continue; // Never catalogue ordinary community conversations.
    const name = channel.id === '1091508088684687380' && prior ? prior.name : channel.name;
    nodes.set(channel.id, type === 'category' ? { id: channel.id, name, channels: [] }
      : { id: channel.id, name, type, publisherManaged: prior?.publisherManaged ?? false,
        ...(prior?.files ? { files: [...prior.files] } : {}), ...(['forum', 'media'].includes(type) ? { threads: [] } : {}) });
  }
  const next = { schemaVersion: previous.schemaVersion, guildId: previous.guildId, categories: [], uncategorised: [], unresolvedMappings: structuredClone(previous.unresolvedMappings) };
  for (const channel of [...raw.values()].sort(order)) {
    const node = nodes.get(channel.id); if (!node) continue;
    const parent = nodes.get(channel.parent_id);
    if (channel.type === 4) {
      if (channel.parent_id != null) throw new Error(`Invalid category parent: ${channel.id}`);
      next.categories.push(node);
    }
    else if (isThread(node.type) && parent && ['text', 'announcement', 'forum', 'media'].includes(parent.type)) (parent.threads ||= []).push(node);
    else if (!isThread(node.type) && parent?.channels) parent.channels.push(node);
    else if (!isThread(node.type) && channel.parent_id == null && channel.type !== 4) next.uncategorised.push(node);
    else throw new Error(`Missing/invalid parent: ${channel.id}`);
  }
  const errors = validate(next);
  if (errors.length) throw new Error(errors.join('\n'));
  assertPublishingPreserved(previous, next);
  return next;
}
// Fetch visible structure, then resolve known destinations omitted from the guild list.
export async function fetchStructure(previous, get, excluded = []) {
  const known = new Map([...walkManifest(previous)].map(({ node }) => [node.id, node]));
  if (!Array.isArray(excluded) || excluded.some(id => !validId(id) || known.has(id))) throw new Error('Exclusions must be new, confirmed temporary channel IDs');
  const channels = await get(`/guilds/${previous.guildId}/channels`);
  if (!Array.isArray(channels) || !channels.length || channels.some(c => isThread(types[c.type]))) throw new Error('Empty/invalid guild inventory');
  if (channels.some(c => c.type === 4 && excluded.includes(c.id))) throw new Error('Cannot exclude a category');
  const result = channels.filter(channel => !excluded.includes(channel.id));
  for (const id of known.keys()) if (!result.some(channel => channel.id === id)) {
    const channel = await get(`/channels/${id}`); // GET resolves archived guide posts too.
    if (channel.id !== id || channel.guild_id !== previous.guildId) throw new Error(`Invalid destination response: ${id}`);
    result.push(channel);
  }
  return result;
}
// Read-only Discord requests with bounded retries for rate limits and server errors.
function discordClient(token) {
  if (!token) throw new Error('Set DISCORD_TOKEN or configure the existing publisher .env');
  return async route => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await fetch(`https://discord.com/api/v10${route}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(30000) });
      if (response.ok) return response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(`Discord GET ${route}: HTTP ${response.status}`);
      const delay = response.status === 429 ? Number((await response.json()).retry_after) : 2 ** attempt;
      if (!Number.isFinite(delay) || delay < 0 || delay > 60) throw new Error('Invalid/excessive Discord retry delay');
      await new Promise(resolve => setTimeout(resolve, Math.ceil(delay * 1000) + 100));
    }
    throw new Error(`Discord GET ${route}: retries exhausted`);
  };
}
async function optionalFile(path) {
  try { return await readFile(path, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; return ''; }
}
// CLI: resolve credentials, refresh structure and write a separate candidate for review.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const original = await readFile(manifestPath), previous = await loadManifest();
    const local = parseEnv(await optionalFile(resolve(root, '.env')));
    const publisher = parseEnv(await optionalFile(resolve(process.env.PUBLISHER_ROOT || local.PUBLISHER_ROOT || resolve(root, '../../pvme-bot-guide-publisher'), '.env')));
    const token = process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN || local.DISCORD_TOKEN || local.DISCORD_BOT_TOKEN || publisher.DISCORD_TOKEN || publisher.DISCORD_BOT_TOKEN;
    const excluded = JSON.parse(process.env.MANIFEST_EXCLUDED_CHANNEL_IDS || local.MANIFEST_EXCLUDED_CHANNEL_IDS || await optionalFile(resolve(root, 'data/excluded-channels.json')) || '[]');
    const next = rebuild(previous, await fetchStructure(previous, discordClient(token), excluded));
    if (!(await readFile(manifestPath)).equals(original)) throw new Error('Manifest changed during refresh; retry before reviewing a candidate');
    const candidate = resolve(root, 'manifest.next.json');
    await writeFile(candidate + '.tmp', formatManifest(next));
    await rename(candidate + '.tmp', candidate);
    console.log('Wrote manifest.next.json. Review its diff before replacing manifest.json.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
