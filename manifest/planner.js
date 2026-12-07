// Pure intent validation mirrors the publisher planner; Discord execution exists only in the publisher.
import { walkManifest, validate, isThread } from './manifest.js';
import { validateRequests, emptyRequests, assertRequestsPreserved } from './requests.js';

const index = (manifest) => new Map([...walkManifest(manifest)].map(({ node, parent }) => [node.id, { node, parent }]));
const parentId = (entry) => entry?.parent?.id || null;
const typeOf = (node) => node.type || 'category';
const describe = (entry) => ({ name: entry.node.name, type: typeOf(entry.node), parent_id: parentId(entry) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The diff describes reviewed intent. Absence alone never authorises deletion.
export function planChanges(
  before,
  desired,
  requests,
  beforeRequests = emptyRequests(),
  { checkMappings = true } = {}
) {
  assertRequestsPreserved(beforeRequests, requests);
  validateRequests(requests, desired);
  const errors = validate(before);
  if (errors.length) throw Error(errors.join('; '));
  if (before.guildId !== desired.guildId) throw Error('Manifest guild cannot change');
  const old = index(before),
    next = index(desired),
    edits = [],
    deletes = [],
    orders = [];
  for (const [id, entry] of next) {
    const previous = old.get(id);
    if (!previous) throw Error(`Unknown Discord ID ${id}; use a creation request`);
    if (typeOf(previous.node) !== typeOf(entry.node)) throw Error(`Channel type changes are not supported: ${id}`);
    const oldThreads = (previous.node.threads || []).map((t) => t.id),
      nextThreads = (entry.node.threads || []).map((t) => t.id);
    if (
      !same(
        oldThreads.filter((id) => nextThreads.includes(id)),
        nextThreads.filter((id) => oldThreads.includes(id))
      )
    )
      throw Error(`Discord does not support manual thread ordering: ${id}`);
    if (isThread(entry.node.type) && parentId(previous) !== parentId(entry))
      throw Error(`Threads cannot move between parents: ${id}`);
    const oldFile = previous.node.publisherManaged ? previous.node.files[0] : null;
    const newFile = entry.node.publisherManaged ? entry.node.files[0] : null;
    if (
      checkMappings &&
      newFile &&
      newFile !== oldFile &&
      !requests.operations
        .filter((op) => op.action === 'mapping' && op.channelId === id && op.file === newFile)
        .slice(-1)
        .some((op) => op.previousFile === oldFile && !beforeRequests.operations.some((old) => old.id === op.id))
    )
      throw Error(`Mapping changes require a reviewed operational hand-off for ${id}`);
    const a = describe(previous),
      b = describe(entry),
      patch = {};
    if (a.name !== b.name) patch.name = b.name;
    if (a.parent_id !== b.parent_id) patch.parent_id = b.parent_id;
    if (Object.keys(patch).length) edits.push({ kind: 'edit', id, before: a, after: b, patch });
  }
  for (const request of requests.operations.filter(
    (op) => checkMappings && op.action === 'mapping' && !beforeRequests.operations.some((old) => old.id === op.id)
  )) {
    const previous = old.get(request.channelId)?.node,
      current = next.get(request.channelId)?.node;
    const previousFile = previous?.publisherManaged ? previous.files[0] : null;
    if (
      !current?.publisherManaged ||
      current.files[0] !== request.file ||
      previousFile !== request.previousFile ||
      previousFile === request.file
    )
      throw Error(`Mapping hand-off does not match the reviewed transition: ${request.id}`);
  }
  for (const [id, entry] of old)
    if (!next.has(id)) {
      const request = requests.operations.find(
        (op) =>
          op.action === 'delete' &&
          op.channelId === id &&
          op.expectedName === entry.node.name &&
          op.confirm &&
          !beforeRequests.operations.some((prior) => prior.id === op.id)
      );
      if (!request) throw Error(`Missing explicit deletion request for ${id}`);
      deletes.push({ kind: 'delete', id, before: describe(entry), request });
    }
  for (const request of requests.operations.filter((op) => op.action === 'delete')) {
    if (!old.has(request.channelId) && !beforeRequests.operations.some((prior) => prior.id === request.id))
      throw Error(`Unknown deletion target: ${request.channelId}`);
    if (next.has(request.channelId))
      throw Error(`Remove explicitly deleted ${request.channelId} from the desired manifest`);
  }
  const groups = (manifest) => {
    const result = new Map([['categories', manifest.categories.map((n) => n.id)]]);
    const add = (key, channels) => {
      for (const voice of [false, true])
        result.set(
          `${key}/${voice ? 'voice' : 'text'}`,
          channels.filter((n) => ['voice', 'stage'].includes(n.type) === voice).map((n) => n.id)
        );
    };
    add('uncategorised', manifest.uncategorised);
    for (const c of manifest.categories) add(c.id, c.channels);
    return result;
  };
  const priorGroups = groups(before);
  for (const [group, ids] of groups(desired)) {
    // Compare common members; additions/deletions/moves are handled separately.
    const prior = priorGroups.get(group) || [],
      common = ids.filter((id) => prior.includes(id)),
      previous = prior.filter((id) => ids.includes(id));
    if (!same(common, previous) || ids.some((id) => !prior.includes(id)))
      orders.push({ kind: 'order', group, before: previous, after: ids });
  }
  // Move children first, remove maintained threads before their containing channels.
  deletes.sort(
    (a, b) =>
      Number(isThread(b.before.type)) - Number(isThread(a.before.type)) ||
      Number(a.before.type === 'category') - Number(b.before.type === 'category')
  );
  return { edits, deletes, orders, creates: requests.operations.filter((op) => op.action === 'create') };
}
