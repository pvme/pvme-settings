import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { manifestPath, loadManifest, validate, publisherDestinations, findDestination, findDestinationsForFile, guidePaths, formatManifest } from './manifest.js';

const guild = '100000000000000001', category = '100000000000000002', text = '100000000000000003';
const forum = '100000000000000004', post = '100000000000000005', counter = '1091508088684687380';
function fixture() {
  const manifest = { schemaVersion: 1, guildId: guild, categories: [{ id: category, name: 'Guides', channels: [
    { id: text, name: 'Guide‼️', type: 'text', publisherManaged: true, files: ['Guides/Example.txt'] },
    { id: forum, name: 'Forum', type: 'forum', publisherManaged: false, threads: [
      { id: post, name: 'Archived', type: 'public_thread', publisherManaged: true, files: ['Guides/Example.txt'] }
    ] }
  ] }], uncategorised: [{ id: counter, name: 'User Count: 100', type: 'voice', publisherManaged: false }], unresolvedMappings: [] };
  return { manifest };
}

test('current manifest validates and retains its exact compact formatting', async () => {
  const original = await readFile(manifestPath, 'utf8'), manifest = await loadManifest();
  assert.equal(formatManifest(manifest), original.replace(/\r\n/g, '\n'));
  assert.deepEqual(validate(manifest), []);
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
