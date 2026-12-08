import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateManifestPull } from './validate-pull.js';
import { deliverManifestPull } from './deliver-pull.js';
const guildId = '534508796639182860', head = 'd'.repeat(40), base = 'a'.repeat(40);
const manifest = () => ({ schemaVersion: 1, guildId, categories: [{ id: '100000000000000001', name: 'Guides',
  channels: [{ id: '100000000000000002', name: 'guide', type: 'text', publisherManaged: false }] }],
  uncategorised: [], unresolvedMappings: [] });
function validation(files = [{filename:'manifest/manifest.json',status:'modified'}]) {
  const before = manifest(), draft = structuredClone(before); draft.categories[0].channels[0].name = 'new-name';
  const context = {repo:{owner:'pvme',repo:'pvme-settings'}, payload:{pull_request:{number:12,base:{ref:'master',sha:base,repo:{full_name:'pvme/pvme-settings'}},head:{sha:head,repo:{full_name:'contributor/settings'}}}}};
  const github = {rest:{pulls:{listFiles:async()=>({data:files})}, repos:{
    compareCommitsWithBasehead:async()=>({data:{merge_base_commit:{sha:base}}}),
    getContent:async ({owner})=>({data:{content:Buffer.from(JSON.stringify(owner==='pvme'?before:draft)).toString('base64')}})
  }}};
  return {github,context,getPaths:async()=>new Set(),publisherUrl:'https://publisher.example',fetchImpl:async()=>Response.json(before,{headers:{'x-manifest-pending':'false'}})};
}
test('trusted validation produces the exact operation summary for an staff-merged PR without review metadata', async()=>{
  const f=validation(), result=await validateManifestPull(f);
  assert.equal(result.operations,1); assert.match(result.summary,/new-name/);
});
test('unrelated PRs pass validation',async()=>{
  const files=[{filename:'README.md',status:'modified'}];
  assert.equal((await validateManifestPull(validation(files))).operations,0);
});
for(const files of [
  [{filename:'manifest/manifest.json',status:'removed'}],
  [{filename:'elsewhere.json',previous_filename:'manifest/manifest.json',status:'renamed'}],
  [{filename:'manifest/manifest.json',previous_filename:'elsewhere.json',status:'renamed'}],
  [{filename:'manifest/manifest.json',status:'modified'},{filename:'README.md',status:'modified'}]
]) test('removal, rename and mixed PRs cannot bypass applied-manifest protection',async()=>{
  await assert.rejects(validateManifestPull(validation(files)),/Manifest-only/);
});
test('retired proposal files are not accepted as structural requests',async()=>{
  await assert.rejects(validateManifestPull(validation([{filename:'manifest/proposals/old.json',status:'added'}])),/retired/);
});
test('stale bases fail validation without rebasing or applying intent',async()=>{
  const f=validation();f.github.rest.repos.compareCommitsWithBasehead=async()=>({data:{merge_base_commit:{sha:'b'.repeat(40)}}});
  await assert.rejects(validateManifestPull(f),/Update the PR branch to current master and rerun validation/);
});

for (const mode of ['pending','missing header','unavailable','different applied']) test('validation blocks '+mode,async()=>{
  const f=validation();f.fetchImpl=async()=>Response.json(mode==='different applied'?{}:manifest(),{status:mode==='unavailable'?503:200,headers:mode==='missing header'?{}:{'x-manifest-pending':mode==='pending'?'true':'false'}});
  await assert.rejects(validateManifestPull(f),/pending|verified applied/);
});
function delivery() {
  const requests=[],context={eventName:'pull_request_target',runId:123,payload:{action:'closed',pull_request:{number:12,merged:true,
    merge_commit_sha:'c'.repeat(40),head:{sha:head},base:{ref:'master',repo:{full_name:'pvme/pvme-settings'}}}}};
  return {requests,context,waitForCompletion:false,idToken:'test-oidc',publisherUrl:'https://publisher.example',sleep:async()=>{},
    fetchImpl:async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer test-oidc');requests.push(JSON.parse(options.body));return Response.json({state:'queued',jobId:'durable'});}};
}
test('merged event delivers immutable identities without closure or merge API permissions',async()=>{
  const f=delivery(),result=await deliverManifestPull(f);
  assert.equal(result.state,'queued');assert.deepEqual(f.requests,[{action:'merge',pr:12,headSha:head,mergeSha:'c'.repeat(40),runId:'123'}]);
});
for(const mode of ['push','manual','unmerged','open','wrong base'])test('delivery refuses '+mode,async()=>{
  const f=delivery();
  if(mode==='push')f.context.eventName='push';
  if(mode==='manual')f.context.eventName='workflow_dispatch';
  if(mode==='unmerged')f.context.payload.pull_request.merged=false;
  if(mode==='open')f.context.payload.action='opened';
  if(mode==='wrong base')f.context.payload.pull_request.base.ref='other';
  await assert.rejects(deliverManifestPull(f),/merge event/);assert.equal(f.requests.length,0);
});
test('transient delivery retries preserve deterministic operation identity',async()=>{
  const f=delivery();let calls=0;
  f.fetchImpl=async(_,options)=>{f.requests.push(JSON.parse(options.body));return ++calls<3?Response.json({},{status:503}):Response.json({state:'queued'});};
  await deliverManifestPull(f);assert.equal(calls,3);assert.deepEqual(f.requests[0],f.requests[2]);
});
test('authorisation rejection is never retried automatically',async()=>{
  const f=delivery();let calls=0;f.fetchImpl=async()=>{calls++;return Response.json({error:'stale validation'},{status:409});};
  await assert.rejects(deliverManifestPull(f),/409/);assert.equal(calls,1);
});
test('trusted workflow supports ordinary merges, has no manual Apply or PR write scope, and inventory stays gated',async()=>{
  const workflow=await readFile(new URL('../.github/workflows/manifest-pr.yml',import.meta.url),'utf8');
  assert.match(workflow,/name: Validate manifest intent/);assert.match(workflow,/pull_request.base.sha/);
  assert.doesNotMatch(workflow,/ref:.*pull_request.head|workflow_dispatch|pull-requests: write|DISCORD_TOKEN|Protect applied manifest/);
  assert.match(workflow,/pull_request.merged == true/);assert.match(workflow,/id_token_include_email: true/);
  const inventory=await readFile(new URL('../.github/workflows/manifest-inventory.yml',import.meta.url),'utf8');
  assert.match(inventory,/MANIFEST_REFRESH_MODE == 'publisher'/);
  assert.match(inventory,/workflow_dispatch:/);
  assert.doesNotMatch(inventory,/schedule:|cron:/);
  assert.match(inventory,/date -u \+%s\) \/ 300 \* 300/);
});

test('automatic workflow watches durable status until applied, without sending a second execution request',async()=>{
  const f=delivery();f.waitForCompletion=true;let n=0;
  f.fetchImpl=async(_,options)=>{f.requests.push(JSON.parse(options.body));return Response.json({state:++n===3?'completed':'queued',jobId:'durable'});};
  assert.equal((await deliverManifestPull(f)).state,'completed');
  assert.deepEqual(f.requests.map(r=>r.action),['merge','status','status']);
});
test('partial execution failure makes the workflow fail with its recoverable job identity',async()=>{
  const f=delivery();f.waitForCompletion=true;
  f.fetchImpl=async()=>Response.json({state:'needs_review',jobId:'durable',summary:'uncertain creation'});
  await assert.rejects(deliverManifestPull(f),/durable.*needs_review.*uncertain creation/);
});
