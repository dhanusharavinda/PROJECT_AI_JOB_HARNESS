import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const integer = value => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const clean = value => String(value || '').replace(/[\p{Cc}\p{Cf}]/gu, '').replaceAll('\u2014', ',').slice(0, 100);
const stale = (at, now) => at ? now - Date.parse(at) > 6 * 60 * 60 * 1000 : true;

function tsv(text, required) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines.shift()?.split('\t') || [];
  if (!required.every(field => headers.includes(field))) return null;
  return lines.filter(Boolean).map(line => Object.fromEntries(line.split('\t').map((value, index) => [headers[index], value])));
}

export function parseEmployerScan(text, now = Date.now()) {
  const rows = tsv(text, ['timestamp', 'status', 'found', 'new_added', 'errors']);
  if (!rows) return { state: 'unavailable', note: 'The saved employer scan log could not be read.' };
  const ordered = rows.filter(row => timestamp(row.timestamp)).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const latest = ordered[0];
  if (!latest) return { state: 'missing', note: 'No employer scan has been recorded.' };
  const counts = Object.fromEntries(['companies', 'boards', 'found', 'filtered_title', 'filtered_tier', 'filtered_location',
    'filtered_posting_age', 'filtered_salary', 'filtered_content', 'filtered_cooldown', 'dupes', 'new_added', 'errors',
    'filtered_blacklist', 'filtered_visa', 'filtered_posted_date', 'filtered_country_eligibility'].map(key => [key, integer(latest[key])]));
  const at = timestamp(latest.timestamp);
  return { state: 'available', at, stale: stale(at, now), status: latest.status === 'completed' ? 'completed' : 'incomplete', counts };
}

export function parsePortalChecks(text, now = Date.now()) {
  const rows = tsv(text, ['timestamp', 'company', 'status']);
  if (!rows) return { state: 'unavailable', note: 'The saved source checks could not be read.' };
  const sorted = rows.filter(row => timestamp(row.timestamp)).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const at = timestamp(sorted[0]?.timestamp);
  if (!at) return { state: 'missing', note: 'No employer source checks have been recorded.' };
  // One actual check batch, never a blend of old successes and newer failures.
  const batch = [...new Map(sorted.filter(row => timestamp(row.timestamp) === at).map(row => [row.company, row])).values()];
  const sources = batch.slice(0, 100).map(row => ({ name: clean(row.company),
    status: row.status === 'reachable' ? 'reachable' : /error|fail|unreachable|blocked|timeout|invalid/i.test(row.status) ? 'failed' : 'unknown' }));
  return { state: 'available', at, stale: stale(at, now), total: batch.length,
    reachable: batch.filter(row => row.status === 'reachable').length,
    failed: batch.filter(row => /error|fail|unreachable|blocked|timeout|invalid/i.test(row.status) && row.status !== 'reachable').length,
    sources };
}

export function parseLinkedinReceipt(text, now = Date.now()) {
  let receipt;
  try { receipt = JSON.parse(text); } catch { return { state: 'unavailable', note: 'The saved LinkedIn scan receipt could not be read.' }; }
  const startedAt = timestamp(receipt?.startedAt);
  const finishedAt = timestamp(receipt?.finishedAt);
  if (!startedAt || !receipt.jobs || !receipt.posts) return { state: 'unavailable', note: 'The saved LinkedIn scan receipt is incomplete.' };
  const source = (value, fields) => ({ due: value.due === true, attempted: value.attempted === true,
    completed: value.completed === true, ...Object.fromEntries(fields.map(field => [field, integer(value[field])])) });
  // Diagnostics may contain URLs or provider details. Expose counts and fixed
  // recovery copy only, never the receipt's raw warning strings.
  const warnings = Array.isArray(receipt.warnings) ? receipt.warnings : [];
  return { state: 'available', startedAt, finishedAt, stale: stale(finishedAt || startedAt, now), warningCount: warnings.length,
    note: warnings.length ? 'The last scan reported warnings. Review LinkedIn settings in Config.' : null,
    jobs: source(receipt.jobs, ['fetched', 'admitted']),
    posts: source(receipt.posts, ['fetched', 'added', 'accepted', 'review', 'rejected']) };
}

/** Read a bounded tail plus the original TSV header, even for long-lived logs. */
async function readLog(file) {
  const handle = await open(/* turbopackIgnore: true */ file, 'r');
  try {
    const { size } = await handle.stat();
    const header = Buffer.alloc(Math.min(size, 4096));
    await handle.read(header, 0, header.length, 0);
    if (size <= 256000) return await readFile(/* turbopackIgnore: true */ file, 'utf8');
    const tail = Buffer.alloc(256000);
    await handle.read(tail, 0, tail.length, size - tail.length);
    const body = tail.toString('utf8');
    return header.toString('utf8').split('\n')[0] + '\n' + body.slice(body.indexOf('\n') + 1);
  } finally { await handle.close(); }
}

export async function readSourceHealth(root, now = Date.now()) {
  const read = async (relative, parse, missing) => {
    try {
      const file = join(root, ...relative);
      if (relative.at(-1).endsWith('.json')) {
        const handle = await open(/* turbopackIgnore: true */ file, 'r');
        try { if ((await handle.stat()).size > 256000) throw new Error('Receipt too large'); } finally { await handle.close(); }
      }
      return parse(relative.at(-1).endsWith('.tsv') ? await readLog(file) : await readFile(/* turbopackIgnore: true */ file, 'utf8'), now);
    } catch (error) {
      return { state: error?.code === 'ENOENT' ? 'missing' : 'unavailable',
        note: error?.code === 'ENOENT' ? missing : 'Saved source status could not be read. Try refreshing.' };
    }
  };
  const [employers, checks, linkedin] = await Promise.all([
    read(['data', 'scan-runs.tsv'], parseEmployerScan, 'No employer scan has been recorded.'),
    read(['data', 'portal-health.tsv'], parsePortalChecks, 'No employer source checks have been recorded.'),
    read(['.harness', 'linkedin-scan-status.json'], parseLinkedinReceipt, 'No LinkedIn scan receipt is recorded yet.'),
  ]);
  return { checkedAt: new Date(now).toISOString(), employers, checks, linkedin };
}
