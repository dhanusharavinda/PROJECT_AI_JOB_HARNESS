import { mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { scanLinkedinSources, linkedinJobBatch } from './linkedin-discovery.mjs';
import { readApifyToken, readLinkedinSettings } from './linkedin-settings.mjs';
import { readJobSourceSettings } from './job-source-settings.mjs';
import { withPipelineUsage, appendPipelineHistory, refreshPipelineCharges } from './pipeline-usage.mjs';
import { readSettledActorCost } from './apify-client.mjs';
import { admitJobCandidates } from './job-admission.mjs';
import { collectFantasticJobs, normalizeFantasticJob } from './fantastic-jobs.mjs';
import { collectBoardJobs, normalizeBoardJob } from './board-scrapers.mjs';

const clean = value => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('\u2014', ',').slice(0, 300);
const boardIds = ['irishjobs', 'indeed'];
const ids = ['employer', 'broad', 'linkedin', 'fantastic', ...boardIds];
const paidIds = ['linkedin', 'fantastic', ...boardIds];
const boardLimit = (id, settings) => id === 'irishjobs' ? settings.input.maxResults : settings.input.maxItems;

export function runJobPipeline(options) {
  return withPipelineUsage(meter => runPipeline({ ...options, meter }));
}

async function runPipeline({ config, state, careerOps, meter, now = Date.now, scanLinkedin = scanLinkedinSources,
  collectFantastic = collectFantasticJobs, collectBoard = collectBoardJobs, sources, lockHeld = false, scheduled = false,
  employerStatus = 'queued', broadStatus = 'queued', replay }) {
  const settings = readJobSourceSettings(config.dataRoot);
  const linkedin = readLinkedinSettings(config.dataRoot);
  const enabled = { employer: settings.employer.enabled, broad: scheduled ? settings.broad?.scheduled === true : settings.broad?.enabled === true,
    linkedin: linkedin.jobsEnabled, fantastic: settings.fantastic.enabled };
  for (const id of boardIds) enabled[id] = settings[id].enabled && (!scheduled || settings[id].scheduled);
  if (sources && (!Array.isArray(sources) || !sources.length || sources.some(id => !ids.includes(id)))) {
    throw new Error('Choose one or more valid job sources.');
  }
  if (!scheduled && !replay && settings.mode === 'pick' && !sources) throw new Error('Choose job sources before running the pipeline.');
  const chosen = sources ?? ids;
  const details = Object.fromEntries(ids.map(id => [id, { status: 'pending', added: 0, warnings: [] }]));
  const receipt = { operation: replay ? 'job-pipeline-replay' : 'job-pipeline', ...(replay ? { label: 'Rechecked saved Apify results' } : {}),
    startedAt: new Date(now()).toISOString(), finishedAt: null, ...details, warnings: [] };
  const directory = join(config.dataRoot, '.harness');
  const persist = async () => {
    receipt.usage = meter.snapshot();
    await mkdir(directory, { recursive: true });
    const target = join(directory, 'job-pipeline-status.json');
    const temporary = target + '.' + randomUUID() + '.tmp';
    try { await writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 }); await rename(temporary, target); }
    finally { await rm(temporary, { force: true }); }
  };
  if (!lockHeld && !state.acquire('tick')) return { busy: true, message: 'Another discovery or preparation run is active. Retry after it finishes.' };
  try {
    await refreshPipelineCharges(directory, state, readApifyToken(config.dataRoot), readSettledActorCost);
    const batches = [];
    for (const id of ids) {
      const detail = details[id];
      if (replay) {
        const saved = replay[id];
        if (!saved || !chosen.includes(id)) { detail.status = 'skipped'; continue; }
        if (!paidIds.includes(id) || !Array.isArray(saved.items)) throw new Error('Choose a saved job dataset to recheck.');
        let batch;
        if (id === 'linkedin') batch = await linkedinJobBatch(config, saved.items, linkedin.jobLimit, saved.capturedAt);
        else if (id === 'fantastic') {
          batch = { id, jobs: saved.items.map(item => normalizeFantasticJob(item, saved.capturedAt)).filter(Boolean), limit: settings.fantastic.input.limit };
        } else {
          if (!Number.isFinite(Date.parse(saved.capturedAt))) throw new Error('Saved job board results need their original capture time.');
          batch = { id, jobs: saved.items.map(item => normalizeBoardJob(id, item, saved.capturedAt)).filter(Boolean), limit: boardLimit(id, settings[id]) };
        }
        batches.push(batch);
        Object.assign(detail, { status: 'collected', fetched: saved.items.length, captured: batch.jobs.length,
          invalid: saved.items.length - batch.jobs.length, savedRunId: saved.runId });
      } else if (!enabled[id]) {
        detail.status = 'disabled';
        detail.reason = scheduled && boardIds.includes(id) && settings[id].enabled
          ? 'Enable scheduled scans for this source in Config to include it.' : 'Enable this job source in Config to include it.';
      } else if (!chosen.includes(id)) {
        detail.status = 'skipped'; detail.reason = 'This source was not selected for this run.';
      } else if (paidIds.includes(id) && !readApifyToken(config.dataRoot)) {
        detail.status = 'blocked'; detail.reason = 'Save an Apify token in Config to search this source.';
        if (boardIds.includes(id)) state.set('last_' + id + '_attempt', now());
      } else {
        detail.status = 'running';
        await persist();
        try {
          if (id === 'employer' || id === 'broad') {
            const broad = id === 'broad';
            state.set(broad ? 'last_broad_attempt' : 'last_fast_attempt', now());
            const result = await careerOps.collectJobs({ broad, ...(broad ? { broadOptions: settings.broad } : {}) });
            const native = result.receipt ?? {};
            Object.assign(detail, { fetched: native.found ?? native.postingsKept ?? result.jobs.length, scannedBoards: native.scanned ?? native.companiesScanned,
              sourceFiltered: native.filtered, sourceDuplicates: native.duplicates, captured: result.jobs.length,
              warnings: result.problems.map(clean) });
            if (broad) Object.assign(detail, { availableBoards: native.companiesAvailable, checkpointAvailable: native.checkpointAvailable, sourceStatus: native.datasetStatus });
            batches.push({ id, jobs: result.jobs, limit: settings[id].limit, status: broad ? broadStatus : employerStatus });
          } else if (id === 'linkedin') {
            const result = await scanLinkedin({ config, state, now, force: true, sources: ['jobs'], collectJobs: batch => {
              batches.push(batch);
              detail.captured = batch.jobs.length;
              detail.fetched = batch.fetched; detail.invalid = batch.invalid;
            } });
            detail.warnings = result.warnings.map(clean);
          } else if (id === 'fantastic') {
            state.set('last_fantastic_attempt', now());
            const result = await collectFantastic({ state, settings: linkedin, token: readApifyToken(config.dataRoot), input: settings.fantastic.input, now });
            batches.push({ id, jobs: result.jobs, limit: settings.fantastic.input.limit });
            Object.assign(detail, { fetched: result.fetched, invalid: result.invalid, captured: result.jobs.length });
          } else {
            state.set('last_' + id + '_attempt', now());
            const result = await collectBoard({ source: id, options: settings[id], state, settings: linkedin, token: readApifyToken(config.dataRoot), now });
            const limit = boardLimit(id, settings[id]);
            batches.push({ id, jobs: result.jobs, limit });
            Object.assign(detail, { fetched: result.fetched, invalid: result.invalid, captured: result.jobs.length,
              resultLimitReached: result.fetched >= limit, warnings: (result.warnings ?? []).map(clean) });
          }
          detail.status = detail.warnings.length ? (batches.some(batch => batch.id === id) ? 'partial' : 'failed') : 'collected';
        } catch (error) {
          detail.status = 'failed'; detail.warnings.push(clean(error.message));
        }
      }
    }
    const addedUrls = [];
    try {
      const stats = await admitJobCandidates({ config, state, batches, now, runStartedAt: receipt.startedAt, addedUrls });
      for (const batch of batches) {
        Object.assign(details[batch.id], stats[batch.id]);
        await batch.complete?.(stats[batch.id]);
        if (details[batch.id].status === 'collected') details[batch.id].status = 'complete';
      }
    } catch (error) {
      for (const batch of batches) {
        if (details[batch.id].status === 'complete') continue;
        details[batch.id].status = 'failed'; details[batch.id].warnings.push('Job admission: ' + clean(error.message));
      }
    }
    receipt.warnings = ids.flatMap(id => details[id].warnings);
    receipt.finishedAt = new Date(now()).toISOString();
    await persist();
    await appendPipelineHistory(directory, receipt);
    return { ...receipt, addedUrls };
  } finally { if (!lockHeld) state.release('tick'); }
}
