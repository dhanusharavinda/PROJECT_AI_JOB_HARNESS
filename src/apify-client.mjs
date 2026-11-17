import { recordActorUsage } from './pipeline-usage.mjs';

const api = 'https://api.apify.com/v2';
const actorIds = new Set([
  'curious_coder/linkedin-jobs-scraper',
  'harvestapi/linkedin-post-search',
  'harvestapi/linkedin-profile-scraper',
  'harvestapi/linkedin-company',
  'fantastic-jobs/career-site-job-listing-api',
  'blackfalcondata/irishjobs-scraper',
  'kaix/indeed-scraper',
]);

async function request(path, token, options = {}, fetcher = fetch) {
  const response = await fetcher(`${api}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: options.signal ?? AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw Object.assign(new Error(`Apify returned HTTP ${response.status}. Check the token, actor and account budget.`), { status: response.status });
  return response.json();
}

function settledCost(run, expectedItems) {
  if (!['SUCCEEDED','FAILED','ABORTED','TIMED-OUT'].includes(run?.status)
    || !Number.isFinite(run.usageTotalUsd) || run.usageTotalUsd < 0) return null;
  const fees = run.pricingInfo?.pricingPerEvent?.actorChargeEvents ?? {};
  const key = ['apify-default-dataset-item', 'post'].find(name => Object.hasOwn(fees, name));
  if (expectedItems && key) {
    const subtotal = run.eventUsage?.[key]?.eventTotalUsd;
    if (!(run.accountedChargedEventCounts?.[key] >= expectedItems)
      || !(subtotal >= 0) || run.usageTotalUsd + 1e-8 < subtotal) return null;
  }
  return run.usageTotalUsd;
}

export async function readSettledActorCost(id, token, expectedItems, fetcher = fetch) {
  if (!/^[A-Za-z0-9]+$/.test(id)) return null;
  const response = await request(`/actor-runs/${id}`,token,{signal:AbortSignal.timeout(6000)},fetcher);
  return settledCost(response?.data, expectedItems);
}

export async function runPaidActor(actor, input, { token, maxChargeUsd, fetcher = fetch, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!actorIds.has(actor)) throw new Error('Unsupported Apify actor.');
  if (!token || !Number.isFinite(maxChargeUsd) || maxChargeUsd < 0.01 || maxChargeUsd > 5) {
    throw new Error('Apify token and per-run cost cap are required.');
  }
  const actorPath = actor.replace('/', '~');
  const capped = Number(maxChargeUsd.toFixed(2));
  const runtimeLimit = ['blackfalcondata/irishjobs-scraper','kaix/indeed-scraper'].includes(actor) ? 'timeout=150&' : '';
  let id;
  try {
    const started = await request(`/acts/${actorPath}/runs?${runtimeLimit}maxTotalChargeUsd=${capped}`, token,
      { method: 'POST', body: JSON.stringify(input) }, fetcher);
    id = started?.data?.id;
    if (!/^[A-Za-z0-9]+$/.test(id ?? '')) throw new Error('Apify did not return a valid run ID.');
  } catch (error) {
    // A rejected start has no run. If the server may have accepted the POST
    // before the connection failed, preserve its ceiling in the receipt.
    const rejected = error.status >= 400 && error.status < 500 && error.status !== 408;
    if (!rejected) recordActorUsage(actor, null, null, capped);
    error.apifyCostUsd = rejected ? 0 : capped;
    throw error;
  }
  const deadline = now() + 180_000;
  let run;
  let expectedItems = 0;
  const terminal = () => ['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run?.status);
  const reportedCost = () => settledCost(run, expectedItems);
  try {
    do {
      run = (await request(`/actor-runs/${id}`, token, {}, fetcher))?.data;
      if (terminal()) break;
      if (now() >= deadline) throw new Error('Apify run timed out.');
      await sleep(2_000);
    } while (true);
    if (run.status !== 'SUCCEEDED') throw new Error(`Apify actor ended with status ${run.status}.`);
    const items = [];
    // The Fantastic Jobs actor can serve up to 5,000 rows per run.
    for (let offset = 0; offset < 5000; offset += 500) {
      const path = `/actor-runs/${id}/dataset/items?limit=500` + (offset ? `&offset=${offset}` : '');
      const page = await request(path, token, {}, fetcher);
      if (!Array.isArray(page)) throw new Error('Apify returned an invalid dataset.');
      items.push(...page);
      if (page.length < 500) break;
    }
    expectedItems = items.length;
    for (let attempt = 0; expectedItems && reportedCost() === null && attempt < 2; attempt++) {
      await sleep(1_000);
      try { run = (await request(`/actor-runs/${id}`, token, {}, fetcher))?.data ?? run; }
      catch { break; } // Preserve the collected rows and reserve the ceiling.
    }
    return { items, costUsd: reportedCost() ?? capped, provisional: reportedCost() === null, runId: id };
  } catch (error) {
    if (!terminal()) {
      await request(`/actor-runs/${id}/abort`, token, { method: 'POST' }, fetcher).catch(() => {});
    }
    error.apifyCostUsd = reportedCost() ?? capped;
    if (reportedCost() === null) error.apifyPending = {runId:id, items:expectedItems};
    throw error;
  } finally {
    recordActorUsage(actor, id, reportedCost(), capped);
  }
}
