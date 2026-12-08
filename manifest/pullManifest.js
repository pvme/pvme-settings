// Compiles one immutable PR diff into the same bounded operations used by staff commands.
import { validate, walkManifest, validId } from './manifest.js';
import { buildPlan, describe, entries, fingerprint, productionGuild } from './operations.js';

const temporary = id => typeof id === 'string' && /^new:[a-zA-Z0-9_-]{1,64}$/.test(id);
const hints = ['permissionSourceId', 'appliedTags', 'messageId'];
const key = id => `new-${id.slice(4)}`;
const own = node => Object.fromEntries(Object.entries(node).filter(([k]) => !['channels', 'threads', 'delete', ...hints].includes(k)).sort(([a], [b]) => a.localeCompare(b)));

export function compileManifestPull(before, draft, id = 'github-pr', paths) {
  const errors = validate(before, paths);
  if (errors.length || before.guildId !== productionGuild) throw Error('Invalid applied starting manifest');
  if (draft?.guildId !== productionGuild) throw Error('Draft must target PvME production');
  const original = entries(before), next = entries(draft), seen = [...walkManifest(draft)];
  if (seen.length !== next.size) throw Error('Duplicate draft IDs');
  for (const prior of original.keys()) if (!next.has(prior)) throw Error(`Implicit deletion refused: ${prior}; retain the node with delete:true`);
  let synthetic = 999999999999900000n;
  const ids = new Map(), normal = structuredClone(draft);
  for (const { node } of seen) {
    if (!validId(node.id) && !temporary(node.id)) throw Error(`Invalid draft ID: ${node.id}`);
    if (validId(node.id) && !original.has(node.id)) throw Error('New destinations require a new: temporary ID');
    while (next.has(String(synthetic)) || original.has(String(synthetic))) synthetic++;
    if (temporary(node.id)) ids.set(node.id, String(synthetic++));
    if (node.delete !== undefined && node.delete !== true) throw Error('Deletion requires delete:true');
    if (temporary(node.id) && node.delete) throw Error('Cannot delete a proposed creation');
    if (!temporary(node.id) && hints.some(k => Object.hasOwn(node, k))) throw Error('Creation hints are only permitted on new destinations');
  }
  for (const { node } of walkManifest(normal)) {
    node.id = ids.get(node.id) || node.id;
    delete node.delete;
    for (const hint of hints) delete node[hint];
  }
  const invalid = validate(normal, paths);
  if (invalid.length) throw Error(invalid.join('; '));
  for (const { node } of seen.filter(e => e.node.threads)) {
    const wanted = node.threads.filter(n => !n.delete && !temporary(n.id)).map(n => n.id);
    const expected = (original.get(node.id)?.node.threads || []).filter(n => !next.get(n.id)?.node.delete).map(n => n.id);
    if (fingerprint(wanted) !== fingerprint(expected)) throw Error('Thread reordering is not supported');
    let creation = false;
    for (const child of node.threads.filter(n => !n.delete)) {
      if (temporary(child.id)) creation = true;
      else if (creation) throw Error('Place new threads after existing posts');
    }
  }
  const operations = [], deletions = [];
  for (const { node, parent } of seen) {
    if (parent?.delete && !node.delete) throw Error('Container deletion requires explicit deletion of every child');
    const prior = original.get(node.id);
    if (node.delete) {
      if (fingerprint(own(node)) !== fingerprint(own(prior.node)) || (parent?.id || null) !== (prior.parent?.id || null))
        throw Error('Deletion markers must preserve the original target fields');
      let depth = 0, ancestor = parent;
      while (ancestor) { depth++; ancestor = next.get(ancestor.id)?.parent; }
      deletions.push({ depth, id: `delete-${node.id}`, action: 'delete', channelId: node.id, expected: describe(prior), confirm: true });
    } else if (prior) {
      if (node.type !== prior.node.type) throw Error('Changing channel type is not supported');
      const op = { id: `edit-${node.id}`, action: 'update', channelId: node.id, expected: describe(prior) };
      if (node.name !== prior.node.name) op.name = node.name;
      if ((parent?.id || null) !== (prior.parent?.id || null)) {
        if (temporary(parent?.id)) throw Error('Move existing channels into a new category in a separate change');
        op.parentId = parent?.id || null;
      }
      const file = node.publisherManaged ? node.files[0] : null;
      if (file !== op.expected.file) op.file = file;
      if (Object.keys(op).length > 4) operations.push(op);
    }
  }
  if (deletions.length > 5) throw Error('A manifest PR may delete at most five destinations');
  operations.push(...deletions.sort((a, b) => b.depth - a.depth).map(({ depth, ...op }) => op));
  const intent = { version: 1, guildId: productionGuild, id, operations };
  const intermediate = operations.length ? buildPlan(before, intent, paths).desired : before;
  const groups = manifest => new Map([
    ['categories', manifest.categories], [null, manifest.uncategorised],
    ...manifest.categories.map(c => [c.id, c.channels])
  ]);
  for (const [parentId, list] of groups(draft)) {
    const wanted = list.filter(n => !n.delete && !temporary(n.id)).map(n => n.id);
    const expected = (groups(intermediate).get(parentId) || []).map(n => n.id);
    if (wanted.length && fingerprint(expected) !== fingerprint(wanted))
      operations.push({ id: `order-${parentId || 'uncategorised'}`, action: 'order', parentId, expected, ids: wanted });
    // The executor appends creations within Discord's text/voice groups; do not promise arbitrary insertion positions.
    let newSeen = false;
    for (const node of list.filter(n => !n.delete && !['voice', 'stage'].includes(n.type))) {
      if (temporary(node.id)) newSeen = true;
      else if (newSeen) throw Error('Place new destinations after existing siblings; reorder after creation');
    }
  }
  for (const { node, parent } of seen.filter(e => temporary(e.node.id))) {
    const op = { id: key(node.id), action: 'create', type: node.type || 'category', name: node.name };
    if (parent) op[temporary(parent.id) ? 'parentRequest' : 'parentId'] = temporary(parent.id) ? key(parent.id) : parent.id;
    if (node.publisherManaged) op.file = node.files[0];
    for (const hint of hints) if (node[hint] !== undefined) op[hint] = node[hint];
    operations.push(op);
  }
  if (!operations.length) throw Error('No applicable structural changes');
  const built = buildPlan(before, intent, paths);
  return { intent, built, summary: operations.map(op => `${op.action}: ${op.channelId || op.id}${op.name ? ` → ${op.name}` : ''}${Object.hasOwn(op, 'file') ? `; guide ${op.file || '(unlinked)'}` : ''}${op.action === 'delete' ? ' — deletes destination AND ALL CONTENT' : ''}`).join('\n') };
}
