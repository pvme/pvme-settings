import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { walkManifest, validate, assertPublishingPreserved } from './manifest.js';

// Git command runner and the shared branch used for refresh PRs.
const execute = promisify(execFile);
const runGit = async (...args) => (await execute('git', args, { maxBuffer: 4 * 1024 * 1024 })).stdout.trim();
export const automationBranch = 'automation/manifest-refresh';
// Summarize names, types, parents and ordering without treating formatting as a change.
export function structuralSummary(before, after) {
  const describe = manifest => new Map([...walkManifest(manifest)].map(({ node, parent }) => [node.id,
    { name: node.name, type: node.type || 'category', parent: parent?.id || null,
      order: (parent?.channels || parent?.threads || (node.type ? manifest.uncategorised : manifest.categories)).findIndex(n => n.id === node.id) }]));
  const old = describe(before), next = describe(after), lines = [];
  for (const [id, node] of next) {
    const prior = old.get(id);
    if (!prior) lines.push(`Added ${JSON.stringify(node.name)} (${node.type}, ${id}).`);
    else if (JSON.stringify(node) !== JSON.stringify(prior)) lines.push(`Updated ${JSON.stringify(prior.name)} → ${JSON.stringify(node.name)} (${id}): ${['type', 'parent', 'order'].filter(key => node[key] !== prior[key]).join(', ') || 'name'}.`);
  }
  if (!lines.length) return 'No structural changes.';
  return `${lines.length} structural entries changed.\n\n` + lines.slice(0, 30).map(line => `- ${line}`).join('\n') + (lines.length > 30 ? '\n- Further entries are shown in the manifest diff.' : '');
}
// Validate the candidate and create or update one PR; never merge it.
export async function publishRefresh({ github, context, git = runGit, read = readFile, write = writeFile }) {
  const { owner, repo } = context.repo, base = context.payload.repository.default_branch;
  const beforeText = await read('manifest/manifest.json', 'utf8'), candidate = await read('manifest/manifest.next.json', 'utf8');
  const before = JSON.parse(beforeText), after = JSON.parse(candidate);
  const errors = validate(after); if (errors.length) throw new Error(errors.join('\n'));
  assertPublishingPreserved(before, after);
  const summary = structuralSummary(before, after);
  // Remember the checked-out base so a concurrent default-branch update stops this run.
  const head = await git('rev-parse', 'HEAD');
  const assertLatest = async () => {
    await git('fetch', '--no-tags', 'origin', base);
    if (await git('rev-parse', 'FETCH_HEAD') !== head) throw new Error('Default branch changed during refresh; rerun against the latest publishing configuration.');
  };
  await assertLatest();
  // Find the existing automation branch and PR before deciding what to update.
  const remote = await git('ls-remote', '--heads', 'origin', `refs/heads/${automationBranch}`);
  const previousHead = remote.split(/\s/)[0] || '';
  const { data: pulls } = await github.rest.pulls.list({ owner, repo, state: 'open', head: `${owner}:${automationBranch}`, base });
  const pull = pulls[0];
  let previousText, previousBase;
  if (previousHead) {
    await git('fetch', '--no-tags', 'origin', automationBranch);
    if (await git('show', '-s', '--format=%s', previousHead) !== 'Refresh Discord manifest') throw new Error('Automation branch has manual commits; refusing to overwrite it.');
    previousText = await git('show', `${previousHead}:manifest/manifest.json`);
    previousBase = await git('rev-parse', `${previousHead}^`);
    assertPublishingPreserved(JSON.parse(await git('show', `${previousBase}:manifest/manifest.json`)), JSON.parse(previousText));
  }
  if (summary === 'No structural changes.') {
    if (pull) await github.rest.pulls.update({ owner, repo, pull_number: pull.number, state: 'closed' });
    return 'unchanged';
  }
  const body = 'Updates publisher-visible Discord structure; preserves publishing mappings.\n\n' + summary;
  if (!previousHead || previousBase !== head || previousText.trim() !== candidate.trim()) {
    await git('checkout', '-B', automationBranch, head);
    await write('manifest/manifest.json', candidate);
    await git('config', 'user.name', 'github-actions[bot]');
    await git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
    await git('add', '--', 'manifest/manifest.json');
    await git('commit', '-m', 'Refresh Discord manifest');
    await assertLatest();
    // Lease fails if a human/other run changed the branch after it was inspected.
    await git('push', `--force-with-lease=refs/heads/${automationBranch}:${previousHead}`, 'origin', `HEAD:refs/heads/${automationBranch}`);
  }
  if (pull) {
    if (pull.body !== body) await github.rest.pulls.update({ owner, repo, pull_number: pull.number, body });
    return 'updated';
  }
  await github.rest.pulls.create({ owner, repo, base, head: automationBranch, title: 'Refresh Discord manifest', body });
  return 'created';
}
