import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, entries, describe, productionGuild as guildId } from './operations.js';
const category = '100000000000000001',
  text = '100000000000000002',
  forum = '100000000000000003';
const manifest = () => ({
  schemaVersion: 1,
  guildId,
  categories: [
    {
      id: category,
      name: 'Guides',
      channels: [
        { id: text, name: 'guide', type: 'text', publisherManaged: true, files: ['guide.txt'] },
        { id: forum, name: 'forum', type: 'forum', publisherManaged: false, threads: [] }
      ]
    }
  ],
  uncategorised: [],
  unresolvedMappings: []
});
const intent = (operations) => ({ version: 1, guildId, id: 'example', operations });
const expected = (id) => describe(entries(manifest()).get(id));
test('pending operations do not modify applied manifest and support create, rename, move, map and ordering', () => {
  const before = manifest();
  const p = intent([
    { id: 'rename', action: 'update', channelId: text, expected: expected(text), name: 'renamed' },
    { id: 'post', action: 'create', type: 'public_thread', name: 'unmapped', parentId: forum },
    {
      id: 'create',
      action: 'create',
      type: 'text',
      name: 'new',
      parentId: category,
      permissionSourceId: category,
      file: 'new.txt'
    }
  ]);
  const built = buildPlan(before, p, new Set(['guide.txt', 'new.txt']));
  assert.equal(built.plan.edits.length, 1);
  assert.equal(built.plan.creates.length, 2);
  assert.equal(before.categories[0].channels[0].name, 'guide');
  assert.equal(
    buildPlan(
      before,
      intent([{ id: 'move', action: 'update', channelId: text, expected: expected(text), parentId: null }])
    ).desired.uncategorised[0].id,
    text
  );
  assert.equal(
    buildPlan(
      before,
      intent([{ id: 'order', action: 'order', parentId: category, expected: [text, forum], ids: [forum, text] }])
    ).plan.orders.length,
    1
  );
});
test('explicit deletion, known IDs, conflicts, templates and guide paths are validated', () => {
  assert.throws(
    () =>
      buildPlan(manifest(), intent([{ id: 'delete', action: 'delete', channelId: text, expected: expected(text) }])),
    /confirmation/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([{ id: 'new', action: 'create', type: 'category', name: 'new', permissionSourceId: text }])
      ),
    /category template/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([
          {
            id: 'new',
            action: 'create',
            type: 'text',
            name: 'new',
            parentId: category,
            permissionSourceId: category,
            file: 'missing.txt'
          }
        ]),
        new Set(['guide.txt'])
      ),
    /missing/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([{ id: 'map', action: 'mapping', channelId: forum, expected: expected(forum), file: 'guide.txt' }])
      ),
    /Containers/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([
          {
            id: 'rename',
            action: 'update',
            channelId: text,
            expected: { ...expected(text), name: 'stale' },
            name: 'new'
          }
        ])
      ),
    /conflict/
  );
});
for (const type of ['text', 'forum'])
  test(type + ' operations default to category inheritance without altering applied configuration', () => {
    const before = manifest(),
      built = buildPlan(before, intent([{ id: 'new', action: 'create', type, name: 'new', parentId: category }]));
    assert.equal(Object.hasOwn(built.plan.creates[0], 'permissionSourceId'), false);
    assert.deepEqual(built.desired, before);
  });
test('categories require templates, unknown custom sources and thread permission templates are rejected', () => {
  assert.throws(
    () => buildPlan(manifest(), intent([{ id: 'new', action: 'create', type: 'category', name: 'new' }])),
    /category template/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([
          {
            id: 'new',
            action: 'create',
            type: 'text',
            name: 'new',
            parentId: category,
            permissionSourceId: '100000000000000099'
          }
        ])
      ),
    /permission source/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        intent([
          {
            id: 'new',
            action: 'create',
            type: 'public_thread',
            name: 'new',
            parentId: forum,
            permissionSourceId: category
          }
        ])
      ),
    /Threads inherit/
  );
});
test('requested new category can supply inherited permissions to its new forum', () => {
  const built = buildPlan(
    manifest(),
    intent([
      { id: 'parent', action: 'create', type: 'category', name: 'parent', permissionSourceId: category },
      { id: 'child', action: 'create', type: 'forum', name: 'child', parentRequest: 'parent' }
    ])
  );
  assert.equal(built.plan.creates[1].parentRequest, 'parent');
  assert.equal(Object.hasOwn(built.plan.creates[1], 'permissionSourceId'), false);
});
