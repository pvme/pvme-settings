import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Manifest location and Discord channel types used by validation and planning.
export const manifestPath = new URL('./manifest.json', import.meta.url);
export const types = { 0: 'text', 2: 'voice', 4: 'category', 5: 'announcement', 10: 'announcement_thread',
  11: 'public_thread', 12: 'private_thread', 13: 'stage', 14: 'directory', 15: 'forum', 16: 'media' };
export const isThread = type => ['announcement_thread', 'public_thread', 'private_thread'].includes(type);
export const validId = id => typeof id === 'string' && /^\d{17,20}$/.test(id);
// Visit categories, channels and threads with their immediate parent.
export function* walkManifest(manifest) {
  function* visit(node, parent = null) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error('Invalid hierarchy node');
    yield { node, parent };
    for (const key of ['channels', 'threads']) {
      if (node[key] !== undefined && !Array.isArray(node[key])) throw new Error(`Invalid ${key}: ${node.id}`);
      for (const child of node[key] || []) yield* visit(child, node);
    }
  }
  for (const node of [...manifest.categories, ...manifest.uncategorised]) yield* visit(node);
}
// Look up publisher destinations and their guide mappings.
export const publisherDestinations = manifest => [...walkManifest(manifest)].map(({ node }) => node).filter(node => node.publisherManaged);
export const findDestination = (manifest, id) => [...walkManifest(manifest)].find(({ node }) => node.id === id)?.node
  ?? manifest.unresolvedMappings.find(node => node.id === id);
export const findDestinationsForFile = (manifest, file) => publisherDestinations(manifest).filter(node => node.files.includes(file));
export const mappings = manifest => publisherDestinations(manifest).concat(manifest.unresolvedMappings)
  .flatMap(node => (node.files || []).map(file => ({ channelId: node.id, file })));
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

// Check the schema and hierarchy; optionally check guide paths against a file set.
export function validate(manifest, paths) {
  const errors = [], fail = message => errors.push(message);
  try {
    if (manifest.schemaVersion !== 1 || !validId(manifest.guildId)
      || !['categories', 'uncategorised', 'unresolvedMappings'].every(key => Array.isArray(manifest[key]))) throw new Error('Invalid manifest root');
    const allowed = (node, keys) => {
      for (const key of Object.keys(node)) if (!keys.includes(key)) fail(`Unexpected ${key} on ${node.id || 'manifest'}`);
    };
    allowed(manifest, ['schemaVersion', 'guildId', 'categories', 'uncategorised', 'unresolvedMappings']);
    const ids = new Set();
    for (const { node, parent } of walkManifest(manifest)) {
      if (!validId(node.id) || ids.has(node.id)) fail(`Invalid/duplicate ID: ${node.id}`);
      ids.add(node.id);
      if (typeof node.name !== 'string' || !node.name) fail(`Invalid name: ${node.id}`);
      if (manifest.categories.includes(node)) {
        allowed(node, ['id', 'name', 'channels']);
        if (parent || !Array.isArray(node.channels)) fail(`Invalid category: ${node.id}`);
        continue;
      }
      allowed(node, ['id', 'name', 'type', 'publisherManaged', 'files', 'threads']);
      if (!Object.values(types).includes(node.type) || node.type === 'category') fail(`Invalid type: ${node.id}`);
      if (typeof node.publisherManaged !== 'boolean') fail(`Invalid publisherManaged: ${node.id}`);
      if (isThread(node.type) ? !['text', 'announcement', 'forum', 'media'].includes(parent?.type)
        : parent && !manifest.categories.includes(parent)) fail(`Invalid parent: ${node.id}`);
      if (['forum', 'media'].includes(node.type) && !Array.isArray(node.threads)) fail(`Missing threads: ${node.id}`);
      if (node.threads && !['text', 'announcement', 'forum', 'media'].includes(node.type)) fail(`Invalid threads: ${node.id}`);
      if (node.publisherManaged) {
        if (!['text', 'announcement'].includes(node.type) && !isThread(node.type)) fail(`Unsupported publisher type: ${node.id}`);
        if (!Array.isArray(node.files) || node.files.length !== 1) fail(`Expected one guide per managed destination: ${node.id}`);
      } else if (node.files !== undefined) fail(`Unmanaged destination has files: ${node.id}`);
      for (const file of Array.isArray(node.files) ? node.files : []) {
        if (typeof file !== 'string' || !file || /[\\\0]/.test(file) || /^(\/|[a-z]:)/i.test(file)
          || file.split('/').some(part => !part || part === '.' || part === '..')) fail(`Invalid guide path: ${node.id}`);
        else if (paths && !paths.has(file)) fail(`Guide file missing: ${file}`);
      }
    }
    if (manifest.unresolvedMappings.length) fail(`${manifest.unresolvedMappings.length} unresolved publishing destinations`);
  } catch (error) { fail(error.message); }
  return errors;
}
export async function loadManifest(path = manifestPath) {
  const manifest = JSON.parse(await readFile(path, 'utf8')), errors = validate(manifest);
  if (errors.length) throw new Error(errors.join('\n'));
  return manifest;
}
// Fetch current guide paths, rejecting incomplete GitHub trees.
export async function guidePaths(fetchImpl = fetch, { token = process.env.GITHUB_TOKEN } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'PvME-Manifest',
    ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const response = await fetchImpl('https://api.github.com/repos/pvme/pvme-guides/git/trees/master?recursive=1',
    { headers, signal: AbortSignal.timeout(30000) });
  if (!response.ok) {
    let message;
    try { message = (await response.json()).message; } catch { /* Keep the HTTP status when no JSON error is available. */ }
    const detail = typeof message === 'string' ? (token ? message.replaceAll(token, '[redacted]') : message).slice(0, 500) : '';
    throw new Error(`Guide tree HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  const tree = await response.json();
  if (tree.truncated || !Array.isArray(tree.tree) || !tree.tree.some(entry => entry.type === 'blob' && entry.path.endsWith('.txt'))) throw new Error('Incomplete guide tree');
  return new Set(tree.tree.filter(entry => entry.type === 'blob').map(entry => entry.path));
}
export function statistics(manifest) {
  const nodes = [...walkManifest(manifest)].map(({ node }) => node);
  return { categories: manifest.categories.length, channels: nodes.filter(node => node.type && !isThread(node.type)).length,
    threads: nodes.filter(node => isThread(node.type)).length, mappings: mappings(manifest).length, unresolved: manifest.unresolvedMappings.length };
}
// CLI validation also checks that every referenced guide exists on GitHub.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const manifest = await loadManifest(process.argv[2] || manifestPath), errors = validate(manifest, await guidePaths());
    if (errors.length) throw new Error(errors.join('\n'));
    console.log('Valid manifest; all guides exist on current master.', statistics(manifest));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
