import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openState } from '../src/state.mjs';
import { withPipelineUsage, appendPipelineHistory, refreshPipelineCharges } from '../src/pipeline-usage.mjs';
import { runPaidActor } from '../src/apify-client.mjs';

test('rejecting and flagging are independent, reversible and apply to the known listing aliases', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'careerops-decisions-'));
  let state = openState(dir);
  try {
    const job = {url:'https://job-boards.greenhouse.io/test/jobs/123',sourceUrl:'https://www.linkedin.com/jobs/view/987',role:'AI Engineer'};
    state.add(job);
    state.setJobDecision(job, 'flagged', true);
    state.setJobDecision(job, 'rejected', true);
    state.close(); state = openState(dir);
    assert.equal(state.next(), null);
    assert.equal(state.savedDecisions().length, 1);
    assert.equal(state.isJobBlocked({url:'https://boards.greenhouse.io/test/jobs/123?gh_src=other'}), true);
    assert.equal(state.isJobBlocked({url:'https://job-boards.greenhouse.io/test/jobs/124'}), false);
    state.setJobDecision({url:job.sourceUrl}, 'flagged', false);
    assert.deepEqual(state.decisionFor(job), {flagged:false,rejected:true});
    state.setJobDecision(job, 'rejected', false);
    assert.equal(state.next().job.url, job.url);
    assert.equal(state.savedDecisions().length, 0);
  } finally { state.close(); await rm(dir, {recursive:true,force:true}); }
});

test('delayed Apify accounting never reports a start-only figure as the whole run', async () => {
  const actor = 'curious_coder/linkedin-jobs-scraper';
  const input = { token:'fixture', maxChargeUsd:0.10, sleep:async()=>{} };
  function fake(finalizes) {
    let polls = 0;
    return async url => {
      if (url.includes('/runs?')) return Response.json({data:{id:'abc123'}});
      if (url.includes('dataset/items')) return Response.json([{id:1}]);
      const ready = ++polls > 1 && finalizes;
      return Response.json({data:{
        status:'SUCCEEDED', usageTotalUsd:ready ? 0.00205 : 0.00005,
        pricingInfo:{pricingPerEvent:{actorChargeEvents:{'apify-default-dataset-item':{}}}},
        accountedChargedEventCounts:{'apify-default-dataset-item':ready ? 1 : 0},
        eventUsage:{'apify-default-dataset-item':{eventTotalUsd:ready ? 0.002 : 0}}
      }});
    };
  }
  await Promise.all([true,false].map(settled => withPipelineUsage(async meter=>{
    const result = await runPaidActor(actor,{}, {...input,fetcher:fake(settled)});
    assert.equal(result.costUsd, settled ? 0.00205 : 0.10);
    assert.equal(meter.snapshot().costBasis, settled ? 'reported' : 'upper-bound');
    assert.equal(meter.snapshot().actorRuns, 1);
  })));
  await withPipelineUsage(async meter => {
    await assert.rejects(runPaidActor(actor,{}, {...input,fetcher:async()=>new Response(null,{status:401})}),
      error=>error.apifyCostUsd===0);
    assert.equal(meter.snapshot().estimatedUsd,0);
  });
});

test('final pricing releases the excess monthly reservation and corrects the original run exactly once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pipeline-billing-'));
  const state = openState(dir);
  try {
    state.settleApify(state.reserveApify(5,.10),.10,{runId:'abc123',items:3});
    await appendPipelineHistory(dir,{ startedAt:'2026-11-17T00:00:00Z', finishedAt:'2026-11-17T00:01:00Z',
      usage:{actors:[{actor:'actor',runId:'abc123',reported:false,costUsd:.10}]} });
    for (let i=0;i<2;i++) await refreshPipelineCharges(dir,state,'fixture',async (id, key, count)=>{
      assert.equal(id,'abc123'); assert.equal(count,3); return .046;
    });
    assert.equal(state.apifyBudget().spentUsd,.046);
    const [row] = JSON.parse(await readFile(join(dir,'job-pipeline-history.json'),'utf8'));
    assert.equal(row.usage.reportedUsd,.046); assert.equal(row.usage.costBasis,'reported');
  } finally {state.close();await rm(dir,{recursive:true,force:true});}
});
