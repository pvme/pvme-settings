// Only immutable merge identities are sent. The publisher independently verifies all authority and content.
export async function deliverManifestPull({ context, idToken, publisherUrl, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), waitForCompletion = true, polls = 120 }) {
  const p = context.payload.pull_request;
  if (context.eventName !== 'pull_request_target' || context.payload.action !== 'closed' || !p?.merged ||
      p.base?.ref !== 'master' || p.base.repo.full_name !== 'pvme/pvme-settings') throw Error('An authorised PR merge event is required');
  if (!idToken || !publisherUrl?.startsWith('https://')) throw Error('Publisher URL and authenticated invocation are required');
  const body = { action: 'merge', pr: p.number, headSha: p.head.sha, mergeSha: p.merge_commit_sha, runId: String(context.runId) };
  const request = async action => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await fetchImpl(publisherUrl.replace(/\/$/, '') + '/settings-apply', {
        method: 'POST', headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, action }), signal: AbortSignal.timeout(30000)
      });
      if (response.ok) return response.json();
      if (response.status < 500 && response.status !== 429) throw Error('Merged manifest delivery rejected (HTTP ' + response.status + '): ' + (await response.text()).slice(0, 1000));
      if (attempt === 4) throw Error('Merged manifest delivery unavailable; rerun this workflow after recovery');
      await sleep(2000 * 2 ** attempt);
    }
  };
  let receipt = await request('merge');
  if (!waitForCompletion) return receipt;
  for (let poll = 0; poll <= polls; poll++) {
    if (receipt.state === 'completed') return receipt;
    if (['needs_review','completed_with_errors','not_found','cancelled'].includes(receipt.state))
      throw Error('Manifest operation ' + receipt.jobId + ' stopped: ' + receipt.state + '; ' + (receipt.summary || 'inspect the journal'));
    if (poll === polls) throw Error('Manifest operation ' + receipt.jobId + ' is still pending; inspect status or rerun this workflow without repeating completed operations');
    await sleep(10000);
    receipt = await request('status');
  }
}
