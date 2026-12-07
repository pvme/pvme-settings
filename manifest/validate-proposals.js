import { buildPlan, validateProposal } from './proposals.js';
import { validate, assertPublishingPreserved, guidePaths } from './manifest.js';

export async function validateProposalPull({ github, context, getPaths = guidePaths }) {
  const pull = context.payload.pull_request,
    { owner, repo } = context.repo;
  if (!pull || pull.base.ref !== 'master' || pull.base.repo.full_name !== 'pvme/pvme-settings')
    throw Error('Wrong proposal repository/base');
  const files = [];
  for (let page = 1; page <= 30; page++) {
    const batch = (await github.rest.pulls.listFiles({ owner, repo, pull_number: pull.number, per_page: 100, page }))
      .data;
    files.push(...batch);
    if (batch.length < 100) break;
    if (page === 30) throw Error('Incomplete PR file list');
  }
  if (!files.some((f) => [f.filename, f.previous_filename].some((path) => path?.startsWith('manifest/'))))
    return { validated: 0 };
  const get = async (path, ref, source = { owner, repo }) => {
    const value = (await github.rest.repos.getContent({ ...source, path, ref })).data;
    return JSON.parse(Buffer.from(value.content, 'base64').toString());
  };
  const source = { owner: pull.head.repo.owner.login, repo: pull.head.repo.name };
  const manifest = await get('manifest/manifest.json', pull.base.sha);
  const errors = validate(manifest);
  if (errors.length) throw Error(errors.join('; '));
  const applied = files.filter(
    (f) => f.filename === 'manifest/manifest.json' || f.previous_filename === 'manifest/manifest.json'
  );
  if (applied.length) {
    if (applied.some((f) => f.filename !== 'manifest/manifest.json' || f.status !== 'modified'))
      throw Error('Applied manifest removal, rename or replacement is forbidden in contributor PRs.');
    const legacy =
      context.payload.repository?.full_name === 'pvme/pvme-settings' &&
      pull.head.repo.full_name === pull.base.repo.full_name &&
      pull.head.ref === 'automation/manifest-refresh' &&
      pull.user.login === 'github-actions[bot]' &&
      process.env.MANIFEST_REFRESH_MODE !== 'publisher';
    if (!legacy)
      throw Error(
        'Applied manifest edits are forbidden in contributor PRs. Add an operation-based pending proposal instead.'
      );
    const commits = (await github.rest.pulls.listCommits({ owner, repo, pull_number: pull.number, per_page: 100 }))
      .data;
    if (!commits.length || commits.length === 100 || commits.some((c) => c.author?.login !== 'github-actions[bot]'))
      throw Error('Legacy refresh PR has non-automation commits');
    assertPublishingPreserved(manifest, await get('manifest/manifest.json', pull.head.sha, source));
  }
  const proposals = files.filter((f) => /^manifest\/proposals\/[^/]+\.json$/.test(f.filename));
  if (!proposals.length) return { validated: 0 };
  const paths = await getPaths();
  for (const file of proposals) {
    if (file.status !== 'added')
      throw Error('Pending proposals are immutable; add a new proposal ID. Only the App consumes proposals.');
    const proposal = await get(file.filename, pull.head.sha, source);
    validateProposal(proposal);
    if (file.filename !== `manifest/proposals/${proposal.id}.json`) throw Error('Proposal filename must match its ID');
    buildPlan(manifest, proposal, paths);
  }
  return { validated: proposals.length };
}
