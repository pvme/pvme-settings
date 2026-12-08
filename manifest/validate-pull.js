import { compileManifestPull } from './pullManifest.js';
import { guidePaths } from './manifest.js';
const manifestFile = 'manifest/manifest.json';
async function pullFiles({ github, context }) {
  const pull = context.payload.pull_request;
  if (!pull || pull.base.ref !== 'master' || pull.base.repo.full_name !== 'pvme/pvme-settings') throw Error('Wrong manifest PR repository/base');
  const files = [];
  for (let page = 1; page <= 31; page++) {
    if (page === 31) throw Error('PR file list too large');
    const batch = (await github.rest.pulls.listFiles({ ...context.repo, pull_number: pull.number, per_page: 100, page })).data;
    files.push(...batch); if (batch.length < 100) return files;
  }
}
const touchesManifest = files => files.some(f => f.filename === manifestFile || f.previous_filename === manifestFile);
export async function validateManifestPull({ github, context, getPaths = guidePaths, fetchImpl = fetch, publisherUrl = process.env.PUBLISHER_URL }) {
  const files = await pullFiles({ github, context });
  if (files.some(f => f.filename.startsWith('manifest/proposals/'))) throw Error('Proposal files are retired; edit manifest/manifest.json');
  if (!touchesManifest(files)) return { operations: 0, summary: 'No applied manifest changes.' };
  if (files.length !== 1 || files[0].filename !== manifestFile || files[0].status !== 'modified' || files[0].previous_filename)
    throw Error('Manifest-only PR required; manifest removal and rename are forbidden');
  const p = context.payload.pull_request;
  const comparison = (await github.rest.repos.compareCommitsWithBasehead({ ...context.repo, basehead: p.base.sha + '...' + p.head.sha, per_page: 1 })).data;
  if (comparison.merge_base_commit.sha !== p.base.sha) throw Error('Update the PR branch to current master and obtain fresh approval');
  const read = async (repository, ref) => {
    const [owner, repo] = repository.split('/');
    const value = (await github.rest.repos.getContent({ owner, repo, path: manifestFile, ref })).data;
    return JSON.parse(Buffer.from(value.content, 'base64').toString());
  };
  const before = await read(p.base.repo.full_name, p.base.sha), draft = await read(p.head.repo.full_name, p.head.sha);
  if (!publisherUrl?.startsWith('https://')) throw Error('PUBLISHER_URL is required for verified applied-state validation');
  const response = await fetchImpl(publisherUrl.replace(/\/$/, '') + '/applied-manifest', { signal: AbortSignal.timeout(15000) });
  if (!response.ok || response.headers.get('x-manifest-pending') !== 'false') throw Error('A manifest change is pending application or recovery; wait before merging another');
  const applied = await response.json();
  if (JSON.stringify(applied) !== JSON.stringify(before)) throw Error('PR base is not the verified applied manifest');
  const compiled = compileManifestPull(before, draft, 'pr-' + p.number, await getPaths());
  return { operations: compiled.intent.operations.length, summary: compiled.summary };
}
