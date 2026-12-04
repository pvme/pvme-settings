import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, isPublic } from './export.mjs';

const everyone = { id: '1', name: '@everyone', color: 0, permissions: '1024' };
const channel = (id, name = 'guides', permission_overwrites = []) => ({ id, name, type: 15, permission_overwrites });
const deny = { id: '1', type: 0, allow: '0', deny: '1024' };
const post = (id, parent_id = '2', type = 11) => ({ id, name: 'Guide', parent_id, type });

test('only channels visible to @everyone are public', () => {
  assert.equal(isPublic(channel('2'), everyone), true);
  assert.equal(isPublic(channel('2', 'staff', [deny]), everyone), false);
  assert.equal(isPublic(channel('2'), { ...everyone, permissions: '0' }), false);
  assert.equal(isPublic(channel('2', 'public', [{ ...deny, allow: '1024', deny: '0' }]), everyone), true);
});

test('exports public posts and paginates archives, excluding children of listed forums and text channels', async () => {
  const excluded = ['pvm-help-forums', 'suggestions', 'bug-reports', 'vod-reviews'].map((name, i) => channel(String(10 + i), name));
  excluded.push({ ...channel('14', 'pvm-help'), type: 0 }, { ...channel('536062588090318850', 'theorycrafting'), type: 0 });
  let pages = 0;
  const result = await generate(async route => {
    if (route === '/guilds/1/roles') return [everyone];
    if (route === '/guilds/1/channels') return [channel('2'), channel('3', 'staff', [deny]), ...excluded];
    if (route === '/guilds/1/threads/active') return { threads: [post('20'), post('21', '3'), post('22', '2', 12), post('889968526180380743', '536062588090318850'), ...excluded.map((c, i) => post(String(30 + i), c.id))] };
    assert.ok(route.startsWith('/channels/2/threads/archived/public?'), 'must not fetch excluded archives');
    pages++;
    if (pages === 1) return { threads: [{ ...post('20'), thread_metadata: { archive_timestamp: '2026-01-01T00:00:00.000Z' } }], has_more: true };
    assert.equal(new URLSearchParams(route.split('?')[1]).get('before'), '2026-01-01T00:00:00.000Z');
    assert.equal(pages, 2);
    return { threads: [post('23')], has_more: false };
  }, '1');
  assert.equal(pages, 2);
  assert.deepEqual(result.roles, [{ id: '1', name: '@everyone', color: 0 }]);
  assert.deepEqual(result.channels.map(c => c.id), ['2', '10', '11', '12', '13', '14', '20', '23', '536062588090318850']);
  assert.deepEqual(result.channels.find(c => c.id === '23'), { name: 'Guide', path: null, id: '23', type: 11, parent: '2' });
});

test('aborts on failed Discord requests rather than exporting partial data', async () => {
  await assert.rejects(generate(async route => {
    if (route.endsWith('/roles')) return [everyone];
    if (route.endsWith('/channels')) return [channel('2')];
    if (route.endsWith('/threads/active')) return { threads: [] };
    throw new Error('HTTP 403');
  }, '1'), /HTTP 403/);
});
