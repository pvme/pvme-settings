// Pure operation validation/planning is mirrored in settings CI; this module has no Discord, GitHub or storage side effects.
import { createHash } from 'node:crypto';
import { walkManifest, validate, validId, isThread } from './manifest.js';
import { planChanges } from './planner.js';

export const productionGuild = '534508796639182860';
export function requireProduction(id) {
  if (id !== productionGuild) throw Error('Manifest management is restricted to PvME production.');
}
export const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const entries = (manifest) => new Map([...walkManifest(manifest)].map((e) => [e.node.id, e]));
export const describe = (entry) => ({
  name: entry.node.name,
  type: entry.node.type || 'category',
  parentId: entry.parent?.id || null,
  file: entry.node.publisherManaged ? entry.node.files[0] : null
});
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const discordName = (name, type) =>
  ['text', 'announcement', 'forum'].includes(type) ? name.trim().toLowerCase().replace(/\s+/g, '-') : name;
export function detach(manifest, id) {
  for (const { node } of walkManifest(manifest))
    for (const key of ['channels', 'threads']) if (node[key]) node[key] = node[key].filter((c) => c.id !== id);
  manifest.categories = manifest.categories.filter((c) => c.id !== id);
  manifest.uncategorised = manifest.uncategorised.filter((c) => c.id !== id);
}
export function attach(manifest, node, parentId) {
  const parent = entries(manifest).get(parentId)?.node;
  if (!node.type) manifest.categories.push(node);
  else if (isThread(node.type)) {
    if (!parent || !['text', 'announcement', 'forum', 'media'].includes(parent.type))
      throw Error('Invalid thread parent');
    (parent.threads ||= []).push(node);
  } else {
    if (parentId && !parent?.channels) throw Error('Parent must be a category');
    const siblings = parentId ? parent.channels : manifest.uncategorised;
    const voice = siblings.findIndex((n) => ['voice', 'stage'].includes(n.type));
    if (!['voice', 'stage'].includes(node.type) && voice >= 0) siblings.splice(voice, 0, node);
    else siblings.push(node);
  }
}
export function validateIntent(intent) {
  if (
    !intent ||
    intent.version !== 1 ||
    intent.guildId !== productionGuild ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(intent.id || '') ||
    !Array.isArray(intent.operations) ||
    !intent.operations.length ||
    intent.operations.length > 50
  )
    throw Error('Invalid structural intent');
  if (Object.keys(intent).some((k) => !['version', 'guildId', 'id', 'operations'].includes(k)))
    throw Error('Unknown intent field');
  const ids = new Set();
  for (const op of intent.operations) {
    if (!op || !/^[a-zA-Z0-9_-]{1,80}$/.test(op.id || '') || ids.has(op.id))
      throw Error('Invalid/duplicate operation ID');
    ids.add(op.id);
    const allowed =
      op.action === 'create'
        ? [
            'id',
            'action',
            'type',
            'name',
            'parentId',
            'parentRequest',
            'beforeId',
            'permissionSourceId',
            'file',
            'appliedTags',
            'messageId'
          ]
        : op.action === 'order'
          ? ['id', 'action', 'parentId', 'expected', 'ids']
          : op.action === 'delete'
            ? ['id', 'action', 'channelId', 'expected', 'confirm']
            : op.action === 'mapping'
              ? ['id', 'action', 'channelId', 'expected', 'file']
              : ['id', 'action', 'channelId', 'expected', 'name', 'parentId', 'file'];
    if (Object.keys(op).some((k) => !allowed.includes(k))) throw Error(`Unsupported operation field: ${op.id}`);
    if (!['create', 'update', 'delete', 'order', 'mapping'].includes(op.action))
      throw Error('Unsupported structural action');
    if (
      op.action !== 'create' &&
      op.action !== 'order' &&
      (!validId(op.channelId) ||
        !op.expected ||
        !['name', 'type', 'parentId', 'file'].every((k) => Object.hasOwn(op.expected, k)))
    )
      throw Error('Existing targets require complete expected starting values');
    if (op.action === 'delete' && op.confirm !== true) throw Error('Explicit deletion confirmation required');
    if (op.action === 'mapping' && !Object.hasOwn(op, 'file')) throw Error('Mapping requires an explicit file or null');
    if (
      op.name !== undefined &&
      (typeof op.name !== 'string' || !op.name.trim() || op.name.length > 100 || /[\u0000-\u001f\u007f]/.test(op.name))
    )
      throw Error('Invalid name');
    if (
      op.file !== undefined &&
      op.file !== null &&
      (typeof op.file !== 'string' ||
        !op.file ||
        /[\\\0]/.test(op.file) ||
        /^(\/|[a-z]:)/i.test(op.file) ||
        op.file.split('/').some((p) => !p || p === '.' || p === '..'))
    )
      throw Error('Invalid guide path');
    if (
      op.action === 'order' &&
      (!Array.isArray(op.expected) ||
        !Array.isArray(op.ids) ||
        !op.ids.length ||
        [...op.ids, ...op.expected].some((id) => !validId(id)) ||
        new Set(op.ids).size !== op.ids.length ||
        !equal([...op.ids].sort(), [...op.expected].sort()))
    )
      throw Error('Ordering must name the same complete existing sibling set');
  }
  return intent;
}
export function buildPlan(manifest, intent, paths) {
  requireProduction(manifest.guildId);
  validateIntent(intent);
  const desired = structuredClone(manifest),
    requests = { version: 1, operations: [], clears: [] },
    mappings = [];
  for (const op of intent.operations) {
    if (op.file && paths && !paths.has(op.file)) throw Error(`Guide file missing: ${op.file}`);
    if (op.action === 'create') {
      const source = entries(desired).get(op.permissionSourceId)?.node;
      const parent = entries(desired).get(op.parentId)?.node;
      if (op.type === 'category' && (!source?.channels || source.type))
        throw Error('Category requires a category template');
      if (op.permissionSourceId !== undefined && op.type === 'forum' && source?.type !== 'forum')
        throw Error('Forum requires a forum template');
      if (op.permissionSourceId !== undefined && !source) throw Error('Existing permission source required');
      if (op.parentId && !parent) throw Error('Unknown parent');
      if (!op.type?.endsWith('_thread') && op.parentId && !parent?.channels) throw Error('Parent must be a category');
      if (
        op.type?.endsWith('_thread') &&
        op.parentId &&
        !['text', 'announcement', 'forum', 'media'].includes(parent?.type)
      )
        throw Error('Invalid thread parent');
      requests.operations.push({ ...structuredClone(op), name: discordName(op.name, op.type) });
      continue;
    }
    if (op.action === 'order') {
      const parent = op.parentId ? entries(desired).get(op.parentId)?.node : null;
      const list =
        op.parentId === 'categories' ? desired.categories : op.parentId ? parent?.channels : desired.uncategorised;
      if (
        !list ||
        !equal(
          list.map((n) => n.id),
          op.expected
        )
      )
        throw Error(`Ordering conflict: ${op.id}`);
      const sorted = op.ids.map((id) => list.find((n) => n.id === id));
      if (
        op.parentId !== 'categories' &&
        sorted.some(
          (n, i) =>
            !['voice', 'stage'].includes(n.type) && sorted.slice(0, i).some((p) => ['voice', 'stage'].includes(p.type))
        )
      )
        throw Error('Discord places text channels before voice channels');
      list.splice(0, list.length, ...sorted);
      continue;
    }
    const entry = entries(desired).get(op.channelId);
    if (!entry || !['name', 'type', 'parentId', 'file'].every((k) => describe(entry)[k] === op.expected[k]))
      throw Error(`Starting values conflict: ${op.channelId}`);
    if (op.action === 'delete') {
      if (entry.node.channels?.length || entry.node.threads?.length)
        throw Error('Delete children explicitly first; cascades are refused');
      requests.operations.push({
        id: op.id,
        action: 'delete',
        channelId: op.channelId,
        expectedName: entry.node.name,
        confirm: true
      });
      detach(desired, op.channelId);
      continue;
    }
    if (op.action === 'update' && op.name === undefined && op.parentId === undefined && op.file === undefined)
      throw Error('Update requires a change');
    if (op.name !== undefined) entry.node.name = discordName(op.name, entry.node.type);
    if (Object.hasOwn(op, 'parentId') && op.parentId !== (entry.parent?.id || null)) {
      if (!entry.node.type || isThread(entry.node.type))
        throw Error('Categories and threads cannot move between parents');
      detach(desired, op.channelId);
      attach(desired, entry.node, op.parentId);
    }
    if (Object.hasOwn(op, 'file')) {
      if (!entry.node.type || ['forum', 'media'].includes(entry.node.type))
        throw Error('Containers cannot have guide mappings');
      const previousFile = entry.node.publisherManaged ? entry.node.files[0] : null;
      if (previousFile !== op.file) mappings.push({ channelId: op.channelId, previousFile, file: op.file });
      entry.node.publisherManaged = Boolean(op.file);
      if (op.file) entry.node.files = [op.file];
      else delete entry.node.files;
    }
  }
  const errors = validate(desired, paths);
  if (errors.length) throw Error(errors.join('; '));
  const creations = new Map(requests.operations.filter((o) => o.action === 'create').map((o) => [o.id, o]));
  for (const op of creations.values()) {
    if (op.beforeId !== undefined) {
      const anchor = entries(desired).get(op.beforeId);
      if (!validId(op.beforeId) || !anchor || op.type.endsWith('_thread') || op.parentRequest ||
        (op.type === 'category') !== !anchor.node.type ||
        (anchor.parent?.id || null) !== (op.parentId || null) ||
        ['voice', 'stage'].includes(anchor.node.type) !== ['voice', 'stage'].includes(op.type))
        throw Error('Creation placement requires an existing sibling in the same parent and Discord group');
    }
    const visited = new Set([op.id]);
    let current = op;
    while (current.parentRequest) {
      if (visited.has(current.parentRequest)) throw Error('Creation parents contain a cycle');
      visited.add(current.parentRequest);
      current = creations.get(current.parentRequest);
      if (!current) throw Error('Unknown creation parent');
    }
    if (op.parentRequest) {
      const parent = creations.get(op.parentRequest);
      if (
        op.type.endsWith('_thread')
          ? !['text', 'announcement', 'forum'].includes(parent.type)
          : parent.type !== 'category'
      )
        throw Error('Unsupported creation parent type');
      if (op.appliedTags?.length) throw Error('New forums have no existing tag IDs; tag migration is not supported');
    }
  }
  const plan = planChanges(manifest, desired, requests, undefined, { checkMappings: false });
  return { desired, requests, plan: { ...plan, mappings } };
}

// Only positively completed Discord operations may be reconciled after partial execution.
export function appliedResult(before, desired, requests, state, intent, complete = false) {
  const result = structuredClone(before),
    done = (key) => state.operations[key]?.status === 'done';
  for (const { node, parent } of walkManifest(desired)) {
    const old = entries(result).get(node.id);
    if (!old) continue;
    if (done(`${intent}:edit:${node.id}`)) {
      old.node.name = node.name;
      if ((old.parent?.id || null) !== (parent?.id || null)) {
        detach(result, node.id);
        attach(result, old.node, parent?.id);
      }
    }
  }
  for (const op of requests.operations.filter((o) => o.action === 'delete'))
    if (done(`request:${op.id}`)) detach(result, op.channelId);
  const reorder = (key, list, target) => {
    if (!done(`${intent}:order:${key}`)) return;
    const ids = new Set(target.map((n) => n.id)),
      sorted = target.map((n) => list.find((c) => c.id === n.id)).filter(Boolean);
    let i = 0;
    for (let j = 0; j < list.length; j++) if (ids.has(list[j].id)) list[j] = sorted[i++];
  };
  reorder('categories', result.categories, desired.categories);
  for (const [parent, list, target] of [
    ['uncategorised', result.uncategorised, desired.uncategorised],
    ...result.categories.map((c) => [c.id, c.channels, entries(desired).get(c.id)?.node.channels || c.channels])
  ]) {
    for (const kind of ['text', 'voice']) {
      const ids = list.filter((n) => ['voice', 'stage'].includes(n.type) === (kind === 'voice')).map((n) => n.id);
      if (done(`${intent}:order:${parent}/${kind}`)) {
        const order = target.filter((n) => ids.includes(n.id)).map((n) => n.id);
        let i = 0;
        const sorted = order.map((id) => list.find((n) => n.id === id));
        for (let j = 0; j < list.length; j++) if (ids.includes(list[j].id)) list[j] = sorted[i++];
      }
    }
  }
  const outstanding = requests.operations.filter((o) => o.action === 'create' && done(`request:${o.id}`));
  while (outstanding.length) {
    const offset = outstanding.findIndex(
      (o) => !o.parentRequest || entries(result).has(state.operations[`request:${o.parentRequest}`]?.result)
    );
    if (offset < 0) throw Error('Completed creation parent is not reconciled');
    const op = outstanding.splice(offset, 1)[0];
    const id = state.operations[`request:${op.id}`]?.result;
    if (!done(`request:${op.id}`) || !id || entries(result).has(id)) continue;
    const node =
      op.type === 'category'
        ? { id, name: state.operations[`request:${op.id}`].name || op.name, channels: [] }
        : {
            id,
            name: state.operations[`request:${op.id}`].name || op.name,
            type: op.type,
            publisherManaged: Boolean(op.file),
            ...(op.file ? { files: [op.file] } : {}),
            ...(op.type === 'forum' ? { threads: [] } : {})
          };
    attach(result, node, op.parentRequest ? state.operations[`request:${op.parentRequest}`]?.result : op.parentId);
    if (op.beforeId && done(`placement:${op.id}`)) {
      const siblings = op.type === 'category' ? result.categories : op.parentId ? entries(result).get(op.parentId).node.channels : result.uncategorised;
      const offset = siblings.findIndex(n => n.id === id);
      siblings.splice(offset, 1);
      const anchor = siblings.findIndex(n => n.id === op.beforeId);
      if (anchor < 0) throw Error('Completed creation placement anchor is not reconciled');
      siblings.splice(anchor, 0, node);
    }
  }

  if (complete)
    for (const { node } of walkManifest(desired)) {
      const entry = entries(result).get(node.id);
      if (!entry || !node.type) continue;
      entry.node.publisherManaged = node.publisherManaged;
      if (node.files) entry.node.files = [...node.files];
      else delete entry.node.files;
    }
  return result;
}
