import test from 'node:test';
import assert from 'node:assert/strict';
import { compileManifestPull } from './pullManifest.js';
import { entries, productionGuild as guildId } from './operations.js';

const category = '100000000000000001', text = '100000000000000002', forum = '100000000000000003';
const manifest = () => ({ schemaVersion: 1, guildId, categories: [{ id: category, name: 'Guides', channels: [
  { id: text, name: 'guide', type: 'text', publisherManaged: true, files: ['old.txt'] },
  { id: forum, name: 'forum', type: 'forum', publisherManaged: false, threads: [] }
] }], uncategorised: [], unresolvedMappings: [] });
const paths = new Set(['old.txt', 'new.txt']);
const compile = (before, after) => compileManifestPull(before, after, 'test-pr', paths);

test('direct manifest edits compile rename, guide remapping and category order without changing applied input', () => {
  const before = manifest(), draft = structuredClone(before), old = structuredClone(before);
  draft.categories[0].channels[0].name = 'renamed'; draft.categories[0].channels[0].files = ['new.txt'];
  draft.categories[0].channels.reverse();
  const result = compile(before, draft);
  assert.deepEqual(before, old);
  assert.equal(result.intent.operations.length, 2);
  assert.equal(result.built.desired.categories[0].channels[1].name, 'renamed');
  assert.match(result.summary, /guide new.txt/);
});

test('creation IDs remain PR-local and nested creations compile to stable parent requests', () => {
  const before = manifest(), draft = structuredClone(before);
  draft.categories.push({ id: 'new:section', name: 'More', permissionSourceId: category, channels: [
    { id: 'new:forum', name: 'New forum', type: 'forum', publisherManaged: false, threads: [
      { id: 'new:post', name: 'New post', type: 'public_thread', publisherManaged: true, files: ['new.txt'] }
    ] }
  ] });
  const result = compile(before, draft);
  assert.deepEqual(result.built.desired, before);
  assert.equal(result.intent.operations[1].parentRequest, 'new-section');
  assert.equal(result.intent.operations[2].parentRequest, 'new-forum');
  assert.deepEqual(result.intent, compile(before, draft).intent);
});

test('explicit deletion retains the target in the reviewed draft, and omission is never inferred as deletion', () => {
  const before = manifest(), draft = structuredClone(before);
  draft.categories[0].channels[0].delete = true;
  assert.match(compile(before, draft).summary, /AND ALL CONTENT/);
  draft.categories[0].channels.shift();
  assert.throws(() => compile(before, draft), /Implicit deletion refused/);
});

test('container deletion requires explicit children, orders leaves first and never cascades', () => {
  const before = manifest(), draft = structuredClone(before);
  draft.categories[0].delete = true;
  assert.throws(() => compile(before, draft), /every child/);
  for (const node of draft.categories[0].channels) node.delete = true;
  const result = compile(before, draft);
  assert.equal(result.intent.operations.at(-1).channelId, category);
  assert.equal(entries(result.built.desired).size, 0);
});

test('five-deletion limit is enforced independently of the general operation limit', () => {
  const before = manifest();
  before.categories[0].channels = Array.from({ length: 6 }, (_, i) => ({ id: String(100000000000000010n + BigInt(i)),
    name: 'guide-' + i, type: 'text', publisherManaged: false }));
  const draft = structuredClone(before);
  draft.categories[0].channels.forEach(n => { n.delete = true; });
  assert.throws(() => compile(before, draft), /at most five/);
});

test('50-operation limit includes creations and does not permit large hidden batches', () => {
  const before = manifest(), draft = structuredClone(before);
  for (let i = 0; i < 51; i++) draft.categories[0].channels.push({ id: 'new:c-' + i,
    name: 'channel-' + i, type: 'text', publisherManaged: false });
  assert.throws(() => compile(before, draft), /Invalid structural intent/);
});

for (const [name, mutate, expected] of [
  ['foreign guild', d => { d.guildId = '332595657363685377'; }, /PvME production/],
  ['invented real ID', d => { d.categories[0].channels.push({ id: '100000000000000099', name: 'invented', type: 'text', publisherManaged: false }); }, /temporary ID/],
  ['duplicate ID', d => { d.categories[0].channels.push(structuredClone(d.categories[0].channels[0])); }, /Duplicate/],
  ['unknown field', d => { d.categories[0].channels[0].permissions = 'administrator'; }, /Unexpected/],
  ['type change', d => { d.categories[0].channels[0].type = 'announcement'; }, /Changing channel type/],
  ['unknown guide', d => { d.categories[0].channels[0].files = ['missing.txt']; }, /Guide file missing/],
  ['false deletion', d => { d.categories[0].channels[0].delete = false; }, /delete:true/],
  ['mutated deletion target', d => { d.categories[0].channels[0].delete = true; d.categories[0].channels[0].name = 'different'; }, /original target fields/],
  ['template edit on existing channel', d => { d.categories[0].channels[0].permissionSourceId = category; }, /only permitted on new/],
  ['new channel insertion', d => { d.categories[0].channels.unshift({ id: 'new:first', name: 'first', type: 'text', publisherManaged: false }); }, /after existing/]
]) test('manifest PR rejects ' + name, () => {
  const before = manifest(), draft = structuredClone(before); mutate(draft);
  assert.throws(() => compile(before, draft), expected);
});

test('moving existing channels uses the existing operation validator and retains mappings', () => {
  const before = manifest(), draft = structuredClone(before);
  draft.uncategorised.push(draft.categories[0].channels.shift());
  const result = compile(before, draft);
  assert.equal(result.built.desired.uncategorised[0].id, text);
  assert.deepEqual(result.built.desired.uncategorised[0].files, ['old.txt']);
});

test('thread reordering is rejected instead of silently omitted', () => {
  const before = manifest();
  before.categories[0].channels[1].threads = [4, 5].map(n => ({ id: '10000000000000000' + n,
    name: 'Post ' + n, type: 'public_thread', publisherManaged: false }));
  const draft = structuredClone(before); draft.categories[0].channels[1].threads.reverse();
  assert.throws(() => compile(before, draft), /Thread reordering/);
});
