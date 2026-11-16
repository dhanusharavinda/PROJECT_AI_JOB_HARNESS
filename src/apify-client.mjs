const api = 'https://api.apify.com/v2';
const actorIds = new Set([
  'curious_coder/linkedin-jobs-scraper',
  'harvestapi/linkedin-post-search',
  'harvestapi/linkedin-profile-scraper',
  'harvestapi/linkedin-company',
]);

async function request(path, token, options = {}, fetcher = fetch) {
  const response = await fetcher(`${api}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: options.signal,
  });
  if (!response.ok) throw new Error(`Apify returned HTTP ${response.status}. Check the token, actor and account budget.`);
  return response.json();
}

export async function runPaidActor(actor, input, { token, maxChargeUsd, fetcher = fetch, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!actorIds.has(actor)) throw new Error('Unsupported Apify actor.');
  if (!token || !Number.isFinite(maxChargeUsd) || maxChargeUsd < 0.01 || maxChargeUsd > 5) {
    throw new Error('Apify token and per-run cost cap are required.');
  }
  const actorPath = actor.replace('/', '~');
  const capped = Number(maxChargeUsd.toFixed(2));
  const started = await request(`/acts/${actorPath}/runs?maxTotalChargeUsd=${capped}`, token,
    { method: 'POST', body: JSON.stringify(input) }, fetcher);
  const id = started?.data?.id;
  if (!/^[A-Za-z0-9]+$/.test(id ?? '')) throw new Error('Apify did not return a valid run ID.');
  const deadline = now() + 180_000;
  let run;
  try {
    do {
      run = (await request(`/actor-runs/${id}`, token, {}, fetcher))?.data;
      if (['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run?.status)) break;
      if (now() >= deadline) throw new Error('Apify run timed out.');
      await sleep(2_000);
    } while (true);
    if (run.status !== 'SUCCEEDED') throw new Error(`Apify actor ended with status ${run.status}.`);
    const items = await request(`/actor-runs/${id}/dataset/items?limit=500`, token, {}, fetcher);
    if (!Array.isArray(items)) throw new Error('Apify returned an invalid dataset.');
    return { items, costUsd: Number.isFinite(run.usageTotalUsd) ? run.usageTotalUsd : capped, runId: id };
  } catch (error) {
    if (!run || !['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run.status)) {
      await request(`/actor-runs/${id}/abort`, token, { method: 'POST' }, fetcher).catch(() => {});
    }
    throw error;
  }
}
