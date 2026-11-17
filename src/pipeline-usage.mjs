import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

// Scope charges to the initiating job search. Other worker activity may use
// the same Apify account and monthly ledger.
const currentRun = new AsyncLocalStorage();
const dollars = value => Number(value.toFixed(8));

function summarize(calls) {
  const reported = calls.filter(call => call.reported);
  const estimatedOnly = calls.filter(call => !call.reported);
  const total = rows => dollars(rows.reduce((sum, row) => sum + row.costUsd, 0));
  return { actorRuns: calls.length, estimatedUsd: total(calls), reportedUsd: total(reported),
    estimatedOnlyUsd: total(estimatedOnly), costBasis: estimatedOnly.length ? (reported.length ? 'mixed' : 'upper-bound') : 'reported',
    modelTokens: 0, actors: calls.map(call => ({ ...call })) };
}

export function withPipelineUsage(work) {
  const calls = [];
  const meter = {
    snapshot() {
      return summarize(calls);
    },
  };
  return currentRun.run(calls, () => work(meter));
}

export function recordActorUsage(actor, runId, reportedCost, cap) {
  const calls = currentRun.getStore();
  if (!calls) return;
  const reported = Number.isFinite(reportedCost) && reportedCost >= 0;
  calls.push({ actor, runId: runId || null, reported, costUsd: reported ? reportedCost : cap });
}

// The discovery lock serializes history updates. The latest receipt file
// carries intermediate progress, while history contains only completed runs.
async function readHistory(file) {
  let history = [];
  try { history = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!Array.isArray(history)) throw new Error('Job pipeline history is unreadable.');
  return history;
}

async function writeHistory(file, rows) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(rows) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }); }
}

export async function refreshPipelineCharges(directory, state, token, readCost) {
  if (!token) return;
  const pending = state.provisionalApify?.() ?? [];
  if (!pending.length) return;
  const checked = await Promise.all(pending.map(async row => {
    try { return { ...row, price:await readCost(row.id, token, row.items) }; }
    catch { return { ...row, price:null }; }
  }));
  const settled = new Map(checked.filter(row => Number.isFinite(row.price)).map(row=>[row.id,row]));
  if (!settled.size) return;
  const file = join(directory, 'job-pipeline-history.json');
  const history = await readHistory(file);
  let changed = false;
  for (const row of history) {
    const calls = row.usage?.actors;
    if (!Array.isArray(calls) || !calls.some(call=>settled.has(call.runId))) continue;
    row.usage = summarize(calls.map(call => settled.has(call.runId)
      ? { ...call, reported:true, costUsd:settled.get(call.runId).price } : call));
    changed = true;
  }
  if (changed) await writeHistory(file, history);
  for (const row of settled.values()) state.settleFinalCharge(row.key,row.id,row.price);
}

export async function appendPipelineHistory(directory, receipt) {
  const file = join(directory, 'job-pipeline-history.json');
  const history = await readHistory(file);
  const sources = receipt.sources ?? Object.fromEntries(['employer', 'broad', 'linkedin', 'fantastic', 'irishjobs', 'indeed']
    .filter(id => receipt[id]).map(id => [id, receipt[id]]));
  const entry = { operation: receipt.operation, label: receipt.label, startedAt: receipt.startedAt,
    finishedAt: receipt.finishedAt, usage: receipt.usage, sources };
  await writeHistory(file,[entry, ...history.filter(row => row.startedAt !== entry.startedAt)].slice(0, 50));
}
