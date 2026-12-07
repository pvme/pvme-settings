import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { manifestPath, loadManifest, validate, mappings, publisherDestinations, findDestination, findDestinationsForFile, guidePaths } from './manifest.js';
import { rebuild, fetchStructure, formatManifest } from './refresh.js';

const guild = '100000000000000001', category = '100000000000000002', text = '100000000000000003';
const forum = '100000000000000004', post = '100000000000000005', counter = '1091508088684687380';
function fixture() {
  const manifest = { schemaVersion: 1, guildId: guild, categories: [{ id: category, name: 'Guides', channels: [
    { id: text, name: 'Guide‼️', type: 'text', publisherManaged: true, files: ['Guides/Example.txt'] },
    { id: forum, name: 'Forum', type: 'forum', publisherManaged: false, threads: [
      { id: post, name: 'Archived', type: 'public_thread', publisherManaged: true, files: ['Guides/Example.txt'] }
    ] }
  ] }], uncategorised: [{ id: counter, name: 'User Count: 100', type: 'voice', publisherManaged: false }], unresolvedMappings: [] };
  const channels = [
    { id: category, name: 'Guides', type: 4, parent_id: null, position: 0 },
    { id: text, name: 'Guide‼️', type: 0, parent_id: category, position: 0 },
    { id: forum, name: 'Forum', type: 15, parent_id: category, position: 1 },
    { id: post, name: 'Archived', type: 11, parent_id: forum, guild_id: guild, thread_metadata: { archived: true } },
    { id: counter, name: 'User Count: 101', type: 2, parent_id: null, position: 0 }
  ];
  return { manifest, channels };
}

test('current manifest validates and retains its exact compact formatting', async () => {
  const original = await readFile(manifestPath, 'utf8'), manifest = await loadManifest();
  assert.equal(formatManifest(manifest), original);
  assert.deepEqual(validate(manifest), []);
});
test('refresh is deterministic and preserves publishing edits across moves and renames', () => {
  const { manifest, channels } = fixture();
  assert.equal(formatManifest(rebuild(manifest, channels.reverse())), formatManifest(manifest));
  const reordered = fixture();
  reordered.channels.find(c => c.id === text).position = 2;
  assert.equal(rebuild(reordered.manifest, reordered.channels).categories[0].channels[0].id, forum);
  findDestination(manifest, text).files = ['Manual/Case.txt'];
  const disabled = findDestination(manifest, post); disabled.publisherManaged = false; delete disabled.files;
  Object.assign(channels.find(c => c.id === text), { name: 'Renamed', parent_id: null });
  const next = rebuild(manifest, channels);
  assert.deepEqual(mappings(next), mappings(manifest));
  assert.equal(findDestination(next, post).publisherManaged, false);
  assert.equal(findDestination(next, counter).name, 'User Count: 100');
  assert.ok(next.uncategorised.some(c => c.id === text && c.name === 'Renamed'));
  assert.throws(() => rebuild(manifest, channels.filter(c => c.id !== forum)), /inaccessible\/missing/);
});
test('validation rejects bad IDs, ownership, nesting, paths and unresolved publishing destinations', () => {
  for (const mutate of [
    m => m.uncategorised.push(structuredClone(m.uncategorised[0])),
    m => { findDestination(m, text).publisherManaged = false; },
    m => { findDestination(m, text).files = ['../escape.txt']; },
    m => { delete findDestination(m, forum).threads; },
    m => { m.uncategorised.push(findDestination(m, forum).threads.pop()); }
  ]) { const { manifest } = fixture(); mutate(manifest); assert.ok(validate(manifest).length); }
  const { manifest } = fixture();
  assert.ok(validate(manifest, new Set()).length);
  assert.equal(findDestinationsForFile(manifest, 'Guides/Example.txt').length, 2);
  manifest.unresolvedMappings.push({ id: '100000000000000099', publisherManaged: true, files: ['Missing.txt'], reason: 'unavailable' });
  assert.ok(validate(manifest).length); assert.equal(publisherDestinations(manifest).length, 2);
  const invalid = fixture(); invalid.channels[0].parent_id = category;
  assert.throws(() => rebuild(invalid.manifest, invalid.channels), /Invalid category parent/);
});
test('fetch only maintained threads, exclude confirmed temporary IDs, and abort failed requests', async () => {
  const { manifest, channels } = fixture(), temporary = '100000000000000008', routes = [];
  const get = async route => {
    routes.push(route);
    if (route === `/guilds/${guild}/channels`) return [...channels.filter(c => c.type !== 11), { id: temporary, name: 'ticket', type: 0, parent_id: category, position: 2 }];
    if (route === `/channels/${post}`) return channels.find(c => c.id === post);
    throw new Error(`Unexpected route ${route}`);
  };
  const next = rebuild(manifest, await fetchStructure(manifest, get, [temporary]));
  assert.deepEqual(mappings(next), mappings(manifest));
  assert.ok(!findDestination(next, temporary)); assert.ok(!routes.some(route => route.includes('/threads')));
  await assert.rejects(fetchStructure(manifest, get, [text]), /Exclusions/);
  await assert.rejects(fetchStructure(manifest, async () => []), /Empty/);
  await assert.rejects(fetchStructure(manifest, async route => { if (route === `/channels/${post}`) throw new Error('HTTP 403'); return get(route); }), /403/);
});
test('unmaintained community threads stay excluded and empty categories/forums are valid', () => {
  const { manifest, channels } = fixture();
  channels.push({ id: '100000000000000080', name: 'Empty', type: 4, parent_id: null, position: 8 },
    { id: '100000000000000081', name: 'Community', type: 15, parent_id: null, position: 1 },
    { id: '100000000000000082', name: 'Conversation', type: 11, parent_id: forum });
  const next = rebuild(manifest, channels);
  assert.deepEqual(findDestination(next, '100000000000000080').channels, []);
  assert.deepEqual(findDestination(next, '100000000000000081').threads, []);
  assert.equal(findDestination(next, '100000000000000082'), undefined);
  assert.deepEqual(validate(next), []);
});
test('guide validation requires a successful complete current-master tree', async () => {
  const tree = { tree: [{ type: 'blob', path: 'Guides/Example.txt' }] };
  const paths = await guidePaths(async () => ({ ok: true, json: async () => tree }));
  assert.deepEqual(validate(fixture().manifest, paths), []);
  await assert.rejects(guidePaths(async () => ({ ok: false, status: 503 })), /503/);
  await assert.rejects(guidePaths(async () => ({ ok: true, json: async () => ({ ...tree, truncated: true }) })), /Incomplete/);
});

test('guide tree requests authenticate only when a token is available', async () => {
  for (const token of ['test-token', '']) {
    let request;
    const paths = await guidePaths(async (url, options) => {
      request = { url, ...options };
      return { ok: true, json: async () => ({ tree: [{ type: 'blob', path: 'Guide.txt' }] }) };
    }, { token });
    assert.ok(paths.has('Guide.txt'));
    assert.equal(request.url, 'https://api.github.com/repos/pvme/pvme-guides/git/trees/master?recursive=1');
    assert.equal(request.headers.Authorization, token ? `Bearer ${token}` : undefined);
    assert.ok(request.signal instanceof AbortSignal);
  }
});

test('guide tree failures explain GitHub errors without exposing the token', async () => {
  const token = 'test-secret-token';
  await assert.rejects(guidePaths(async () => ({ ok: false, status: 403,
    json: async () => ({ message: 'API rate limit exceeded for this installation' })
  }), { token }), /Guide tree HTTP 403: API rate limit exceeded/);
  await assert.rejects(guidePaths(async () => ({ ok: false, status: 401,
    json: async () => ({ message: `Invalid credential ${token}` })
  }), { token }), error => error.message.includes('[redacted]') && !error.message.includes(token));
  await assert.rejects(guidePaths(async () => ({ ok: false, status: 502,
    json: async () => { throw new Error('not JSON'); }
  }), { token: '' }), /^Error: Guide tree HTTP 502$/);
});

async function automationFixture({ changed = true, formatOnly = false, remote = '', pull, previousText, stale = false, staleAtPush = false, manual = false, rejectPush = false } = {}) {
  const { publishRefresh } = await import('./automation.js');
  const before = fixture().manifest, after = structuredClone(before);
  if (changed) findDestination(after, text).name = 'Renamed';
  const beforeText = formatOnly ? JSON.stringify(before, null, 4) : formatManifest(before), candidate = formatManifest(after), calls = [], writes = [];
  const github = { rest: { pulls: {
    list: async () => ({ data: pull ? [pull] : [] }),
    create: async input => { calls.push(['create', input]); },
    update: async input => { calls.push(['update', input]); }
  } } };
  let baseFetches = 0;
  const git = async (...args) => {
    calls.push(args);
    if (args.join(' ') === 'rev-parse HEAD') return 'base-sha';
    if (args[0] === 'fetch' && args[3] === 'master') baseFetches++;
    if (args.join(' ') === 'rev-parse FETCH_HEAD') return stale || staleAtPush && baseFetches > 1 ? 'newer-master-sha' : 'base-sha';
    if (args[0] === 'ls-remote') return remote ? `${remote}\trefs/heads/automation/manifest-refresh` : '';
    if (args[0] === 'show' && args[1] === '-s') return manual ? 'Manual publishing edit' : 'Refresh Discord manifest';
    if (args[0] === 'show') return args[1].startsWith(`${remote}:`) ? previousText || beforeText : beforeText;
    if (args[0] === 'rev-parse' && args[1].endsWith('^')) return 'base-sha';
    if (args[0] === 'push' && rejectPush) throw new Error('lease rejected');
    return '';
  };
  const run = () => publishRefresh({ github, context: { repo: { owner: 'pvme', repo: 'pvme-settings' }, payload: { repository: { default_branch: 'master' } } }, git,
    read: async path => path.endsWith('manifest.next.json') ? candidate : beforeText,
    write: async (...args) => { writes.push(args); } });
  return { run, calls, writes, candidate };
}
test('automation creates no PR or commit for an unchanged manifest', async () => {
  for (const formatOnly of [false, true]) {
    const f = await automationFixture({ changed: false, formatOnly }); assert.equal(await f.run(), 'unchanged');
    assert.ok(!f.calls.some(call => ['commit', 'push', 'create'].includes(call[0]))); assert.equal(f.writes.length, 0);
  }
});
test('automation creates and updates one stable PR using leased branch writes', async () => {
  const created = await automationFixture(); assert.equal(await created.run(), 'created');
  assert.equal(created.calls.filter(call => call[0] === 'create').length, 1);
  assert.ok(created.calls.some(call => call[0] === 'push' && call[1] === '--force-with-lease=refs/heads/automation/manifest-refresh:'));
  const updated = await automationFixture({ remote: 'old-bot-sha', pull: { number: 8, body: 'older summary' } });
  assert.equal(await updated.run(), 'updated');
  assert.ok(updated.calls.some(call => call[0] === 'push' && call[1].endsWith(':old-bot-sha')));
  assert.equal(updated.calls.filter(call => call[0] === 'update').length, 1);
  assert.ok(!updated.calls.some(call => call[0] === 'create'));
});
test('an already current automation PR gets no new commit; reverted changes close a stale PR', async () => {
  const f = await automationFixture();
  const existing = await automationFixture({ remote: 'bot-sha', previousText: f.candidate, pull: { number: 8 } });
  await existing.run(); assert.ok(!existing.calls.some(call => ['commit', 'push', 'create'].includes(call[0])));
  const reverted = await automationFixture({ changed: false, remote: 'bot-sha', pull: { number: 8 } });
  await reverted.run(); assert.ok(reverted.calls.some(call => call[0] === 'update' && call[1].state === 'closed'));
});
test('automation refuses a newer default branch, manual branch commits and rejected leases', async () => {
  const manualMapping = fixture().manifest; findDestination(manualMapping, text).files = ['Manual/Guide.txt'];
  for (const options of [{ stale: true }, { staleAtPush: true }, { remote: 'manual-sha', manual: true },
    { remote: 'bot-sha', previousText: formatManifest(manualMapping) }, { rejectPush: true }]) {
    const f = await automationFixture(options); await assert.rejects(f.run(), /Default branch changed|manual commits|publishing configuration|lease rejected/);
    assert.ok(!f.calls.some(call => call[0] === 'create' || call[0] === 'update'));
  }
});
