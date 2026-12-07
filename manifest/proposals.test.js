import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlan, entries, describe, productionGuild as guildId } from './proposals.js';
import { validateProposalPull } from './validate-proposals.js';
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
const proposal = (operations) => ({ version: 1, guildId, id: 'example', operations });
const expected = (id) => describe(entries(manifest()).get(id));
test('pending operations do not modify applied manifest and support create, rename, move, map and ordering', () => {
  const before = manifest();
  const p = proposal([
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
      proposal([{ id: 'move', action: 'update', channelId: text, expected: expected(text), parentId: null }])
    ).desired.uncategorised[0].id,
    text
  );
  assert.equal(
    buildPlan(
      before,
      proposal([{ id: 'order', action: 'order', parentId: category, expected: [text, forum], ids: [forum, text] }])
    ).plan.orders.length,
    1
  );
});
test('explicit deletion, known IDs, conflicts, templates and guide paths are validated', () => {
  assert.throws(
    () =>
      buildPlan(manifest(), proposal([{ id: 'delete', action: 'delete', channelId: text, expected: expected(text) }])),
    /confirmation/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        proposal([{ id: 'new', action: 'create', type: 'category', name: 'new', permissionSourceId: text }])
      ),
    /category template/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        proposal([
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
        proposal([{ id: 'map', action: 'mapping', channelId: forum, expected: expected(forum), file: 'guide.txt' }])
      ),
    /Containers/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        proposal([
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
function mock(files, content) {
  const pull = {
    number: 1,
    user: { login: 'contributor' },
    base: { ref: 'master', sha: 'base', repo: { full_name: 'pvme/pvme-settings' } },
    head: {
      sha: 'head',
      ref: 'proposal',
      repo: { full_name: 'other/settings', owner: { login: 'other' }, name: 'settings' }
    }
  };
  const context = {
    repo: { owner: 'pvme', repo: 'pvme-settings' },
    payload: { pull_request: pull, repository: { full_name: 'pvme/pvme-settings' } }
  };
  const github = {
    rest: {
      pulls: { listFiles: async () => ({ data: files }) },
      repos: {
        getContent: async ({ path }) => ({
          data: {
            content: Buffer.from(JSON.stringify(path === 'manifest/manifest.json' ? manifest() : content)).toString(
              'base64'
            )
          }
        })
      }
    }
  };
  return { github, context, getPaths: async () => new Set(['guide.txt']) };
}
test('trusted PR validator blocks applied edits without blocking unrelated contributions', async () => {
  assert.deepEqual(await validateProposalPull(mock([{ filename: 'README.md', status: 'modified' }])), { validated: 0 });
  await assert.rejects(
    validateProposalPull(mock([{ filename: 'manifest/manifest.json', status: 'modified' }])),
    /Applied manifest edits/
  );
});
test('trusted PR validator accepts only new immutable correctly named proposals', async () => {
  const data = proposal([{ id: 'rename', action: 'update', channelId: text, expected: expected(text), name: 'new' }]);
  assert.deepEqual(
    await validateProposalPull(mock([{ filename: 'manifest/proposals/example.json', status: 'added' }], data)),
    { validated: 1 }
  );
  await assert.rejects(
    validateProposalPull(mock([{ filename: 'manifest/proposals/example.json', status: 'removed' }], data)),
    /immutable/
  );
  await assert.rejects(
    validateProposalPull(mock([{ filename: 'manifest/proposals/wrong.json', status: 'added' }], data)),
    /filename/
  );
});
test('Actions contain no structural Discord executor and old refresh remains guarded until cutover', async () => {
  const old = await readFile(new URL('../.github/workflows/manifest-refresh.yml', import.meta.url), 'utf8');
  const inventory = await readFile(new URL('../.github/workflows/manifest-inventory.yml', import.meta.url), 'utf8');
  const validation = await readFile(new URL('../.github/workflows/manifest-proposals.yml', import.meta.url), 'utf8');
  assert.match(old, /MANIFEST_REFRESH_MODE != 'publisher'/);
  assert.match(inventory, /MANIFEST_REFRESH_MODE == 'publisher'/);
  assert.match(inventory, /17 \* \* \* \*/);
  assert.match(inventory, /settings-inventory/);
  assert.doesNotMatch(inventory, /DISCORD_TOKEN/);
  assert.match(validation, /pull_request_target/);
  assert.match(validation, /pull_request.base.sha/);
});

test('trusted validator rejects applied manifest removal and rename bypasses', async () => {
  for (const file of [
    { filename: 'manifest/manifest.json', status: 'removed' },
    { filename: 'manifest/desired.json', previous_filename: 'manifest/manifest.json', status: 'renamed' },
    { filename: 'manifest/manifest.json', previous_filename: 'manifest/desired.json', status: 'renamed' }
  ])
    await assert.rejects(validateProposalPull(mock([file])), /removal, rename or replacement/);
});

for (const type of ['text', 'forum'])
  test(type + ' proposals default to category inheritance without altering applied configuration', () => {
    const before = manifest(),
      built = buildPlan(before, proposal([{ id: 'new', action: 'create', type, name: 'new', parentId: category }]));
    assert.equal(Object.hasOwn(built.plan.creates[0], 'permissionSourceId'), false);
    assert.deepEqual(built.desired, before);
  });
test('categories require templates, unknown custom sources and thread permission templates are rejected', () => {
  assert.throws(
    () => buildPlan(manifest(), proposal([{ id: 'new', action: 'create', type: 'category', name: 'new' }])),
    /category template/
  );
  assert.throws(
    () =>
      buildPlan(
        manifest(),
        proposal([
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
        proposal([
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
    proposal([
      { id: 'parent', action: 'create', type: 'category', name: 'parent', permissionSourceId: category },
      { id: 'child', action: 'create', type: 'forum', name: 'child', parentRequest: 'parent' }
    ])
  );
  assert.equal(built.plan.creates[1].parentRequest, 'parent');
  assert.equal(Object.hasOwn(built.plan.creates[1], 'permissionSourceId'), false);
});
