import { scraperRates } from './apify-rates.mjs';

const byActor = new Map(Object.entries(scraperRates).filter(([, rate]) => rate.id).map(([key, rate]) => [rate.id, { key, label:rate.label }]));
const terminal = new Set(['SUCCEEDED','FAILED','ABORTED','TIMED-OUT']);
const usd = n => Number.isFinite(n) && n >= 0;
const rounded = n => Number(n.toFixed(8));

// The account summary covers the billing cycle including shared platform usage.
// The separate run breakdown covers runs started in that cycle and includes
// calls started outside the harness. The two figures should never be added.
export async function readApifySpend(token, {fetcher = fetch, now = Date.now} = {}) {
  const snapshotAt = new Date(now()).toISOString();
  async function get(path) {
    const response = await fetcher('https://api.apify.com/v2/' + path, { headers:{Authorization:'Bearer ' + token},
      redirect:'error', signal:AbortSignal.timeout(10_000), cache:'no-store' });
    if (!response.ok) throw new Error(`Apify usage lookup returned HTTP ${response.status}.`);
    return (await response.json()).data;
  }
  const billing = await get('users/me/usage/monthly');
  const start = billing?.usageCycle?.startAt, end = billing?.usageCycle?.endAt;
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))) throw new Error('Apify did not return a billing period.');
  const through = new Date(Math.min(Date.parse(end), Date.parse(snapshotAt))).toISOString();
  const groups = new Map();
  const seen = new Set();
  const limit = 500;
  let partial = false;
  for (let offset = 0; ;) {
    const query = new URLSearchParams({startedAfter:start, startedBefore:through, limit:String(limit), offset:String(offset)});
    const page = await get('actor-runs?' + query);
    if (!Array.isArray(page?.items)) throw new Error('Apify returned an unreadable run history.');
    for (const run of page.items) {
      if (!run.id || seen.has(run.id)) continue;
      seen.add(run.id);
      const {key, label} = byActor.get(run.actId) ?? {key:'other',label:'Other account actors'};
      const group = groups.get(key) ?? {key,label,runs:0,reportedUsd:0,unknown:0,inProgress:0};
      group.runs++;
      if (!terminal.has(run.status)) group.inProgress++;
      if (usd(run.usageTotalUsd)) group.reportedUsd += run.usageTotalUsd;
      else group.unknown++;
      groups.set(key, group);
    }
    offset += page.items.length;
    if (Number.isFinite(page.total) ? offset >= page.total : page.items.length < limit) break;
    if (page.items.length === 0 || offset >= 10_000) { partial = true; break; }
  }
  const sources = [...groups.values()].map(row => ({...row,reportedUsd:rounded(row.reportedUsd)}))
    .sort((a,b)=>b.reportedUsd-a.reportedUsd || b.runs-a.runs);
  return {snapshotAt,start,end,sources,partial,accountUsd:usd(billing.totalUsageCreditsUsdAfterVolumeDiscount)
    ? rounded(billing.totalUsageCreditsUsdAfterVolumeDiscount) : null};
}
