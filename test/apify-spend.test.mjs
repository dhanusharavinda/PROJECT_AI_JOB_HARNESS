import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readApifySpend } from '../overlay/web/lib/apify-spend.mjs';
import { scraperRates } from '../overlay/web/lib/apify-rates.mjs';
import { openState } from '../src/state.mjs';
import { readSettledActorCost, runPaidActor } from '../src/apify-client.mjs';

const start = '2026-11-15T00:00:00.000Z';
const end = '2026-12-14T23:59:59.999Z';
const billing = {usageCycle:{startAt:start, endAt:end}, totalUsageCreditsUsdAfterVolumeDiscount:2};

test('account usage separates platform total and runs, handles partial pages and unknown charges', async () => {
  const rows = [
    {id:'a', actId:scraperRates.linkedin.id, status:'SUCCEEDED', usageTotalUsd:1},
    {id:'b', actId:scraperRates.linkedin.id, status:'RUNNING', usageTotalUsd:0.02},
    {id:'c', actId:'external', status:'SUCCEEDED'},
  ];
  const now = Date.parse('2026-11-17T21:00:00Z');
  const fetcher = async (url, options) => {
    assert.equal(options.method ?? 'GET', 'GET');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    if (url.endsWith('users/me/usage/monthly')) return Response.json({data:billing});
    const params = new URL(url).searchParams;
    assert.equal(params.get('startedAfter'),start);
    assert.equal(params.get('startedBefore'),new Date(now).toISOString());
    const offset = Number(params.get('offset'));
    return Response.json({data:{items:rows.slice(offset,offset+1),total:3}});
  };
  const report = await readApifySpend('test-token',{now:()=>now,fetcher});
  assert.equal(report.accountUsd,2);
  assert.deepEqual(report.sources.map(({key,runs,reportedUsd,inProgress,unknown})=>
    [key,runs,reportedUsd,inProgress,unknown]),[['linkedin',2,1.02,1,0],['other',1,0,0,1]]);
  assert.equal(report.partial,false);
  assert.ok(!JSON.stringify(report).includes('test-token'));
  await assert.rejects(readApifySpend('test-token',{fetcher:async()=>new Response(null,{status:403})}),/HTTP 403/);
});

test('Irish board starts bound actor runtime and preserve the actor charge limit', async () => {
  for (const actor of ['blackfalcondata/irishjobs-scraper','kaix/indeed-scraper']) {
    const fetcher = async (url,options) => {
      if (options.method === 'POST') {
        const params = new URL(url).searchParams;
        assert.equal(params.get('timeout'),'150');
        assert.equal(Number(params.get('maxTotalChargeUsd')),0.1);
        return Response.json({data:{id:'abc123'}});
      }
      if (url.includes('dataset/items')) return Response.json([]);
      return Response.json({data:{status:'SUCCEEDED',usageTotalUsd:0.004}});
    };
    assert.equal((await runPaidActor(actor,{}, {token:'fixture', maxChargeUsd:0.1, fetcher})).costUsd,0.004);
  }
});

test('unaccounted post events remain provisional and platform fees above a reservation count in the ledger', async () => {
  const data = {status:'SUCCEEDED',usageTotalUsd:0.001,pricingInfo:{pricingPerEvent:{actorChargeEvents:{post:{}}}},
    accountedChargedEventCounts:{post:0},eventUsage:{post:{eventTotalUsd:0}}};
  const fetcher = async () => Response.json({data});
  assert.equal(await readSettledActorCost('abc123','fixture',2,fetcher),null);
  data.accountedChargedEventCounts.post = 2;
  data.eventUsage.post.eventTotalUsd = 0.004;
  assert.equal(await readSettledActorCost('abc123','fixture',2,fetcher),null);
  data.usageTotalUsd = 0.005;
  assert.equal(await readSettledActorCost('abc123','fixture',2,fetcher),0.005);
  const dir = await mkdtemp(join(tmpdir(),'career-ops-usage-'));
  const state = openState(dir);
  try {
    state.settleApify(state.reserveApify(1,0.10),0.12);
    assert.equal(state.apifyBudget().spentUsd,0.12);
  } finally { state.close(); await rm(dir,{recursive:true,force:true}); }
});
