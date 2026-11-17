import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { experienceMatches, linkedinRoleGate, statedMinimumYears, verifiedIrishLocation } from './job-admission.mjs';
import { readJobSourceSettings } from './job-source-settings.mjs';
import { readLinkedinSettings } from './linkedin-settings.mjs';
import { jobIdentity } from './job-identity.mjs';

export function queueDiscoveryEvaluations({ state, urls, runStartedAt }) {
  for (const url of new Set(urls)) {
    const job = state.captureForEvaluation(url) ?? { url };
    if (!state.isJobBlocked(job)) state.queueEvaluation(url, runStartedAt);
  }
}

export function evaluationUsageHooks(state, id) {
  return {
    started: () => state.startEvaluationModelCall(id),
    measured: usage => state.recordEvaluationTokens(id, usage),
  };
}

// Older inbox rows predate discovery receipts. Require a saved source or a
// watched employer, live inbox membership and the current role/location gates.
async function backfill({ config, state, careerOps, now }) {
  const pending = await careerOps.readPending();
  if (!pending.length || !config.fastPortals) return;
  const load = file => import(pathToFileURL(join(config.careerOps, file)).href);
  const [{ loadYaml }, scan, { parseYearsRequirement }] = await Promise.all([load('lib/yaml-document.mjs'), load('scan.mjs'), load('jd-years.mjs')]);
  const watch = loadYaml(await readFile(config.fastPortals, 'utf8'));
  const employers = new Set((watch.tracked_companies || []).filter(row => row.enabled !== false).map(row => String(row.name).toLowerCase()));
  const linkedin = readLinkedinSettings(config.dataRoot);
  const source = readJobSourceSettings(config.dataRoot);
  const employerTitle = scan.buildTitleFilter(watch.title_filter ?? {});
  const linkedinAccepts = linkedinRoleGate(scan, watch, linkedin);
  const locationGate = scan.buildLocationFilter?.(watch.location_filter);
  for (const original of pending) {
    const captured = state.captureForEvaluation(original.url);
    const job = { ...original, ...captured };
    const viaLinkedin = job.source === 'apify-linkedin-job';
    const viaEmployer = employers.has(String(job.company).toLowerCase());
    if ((!viaLinkedin && !viaEmployer) || !job.title || !job.company || !verifiedIrishLocation(job.location) || state.isJobBlocked(job)) continue;
    if (locationGate && !locationGate(job.location, job.url, job.title, job)) continue;
    if (!(viaLinkedin ? linkedinAccepts(job) : employerTitle(job.title))) continue;
    const years = statedMinimumYears(job, parseYearsRequirement);
    if (years !== null) job.minimumYears = years;
    if (!experienceMatches(job, viaLinkedin ? linkedin.jobExperienceLevels : source.employer.experienceLevels)) continue;
    if (viaLinkedin && linkedin.jobUnder10Applicants && Number.isFinite(job.applicantsCount) && job.applicantsCount >= 10) continue;
    // A stored queue row preserves the first run attribution and completed score.
    state.queueEvaluation(job.url, state.get('discovery-run:' + jobIdentity(job.url)), now());
  }
}

export async function processDiscoveryEvaluations({ config, state, careerOps, limit = 1, now = Date.now, recover = true }) {
  if (!state.acquire('discovery-evaluator')) return { busy: true, processed: 0 };
  let processed = 0;
  const warnings = [];
  try {
    if (recover && now() - Number(state.get('evaluation-backfill') || 0) >= 60_000) {
      try { await backfill({ config, state, careerOps, now }); state.set('evaluation-backfill', now()); }
      catch (error) { warnings.push('Could not check older inbox rows: ' + error.message); }
    }
    for (; processed < limit; processed++) {
      const row = state.nextEvaluation(now());
      if (!row) break;
      try {
        const pending = await careerOps.readPending();
        const inbox = pending.find(item => jobIdentity(item.url) === row.id);
        const job = { ...inbox, ...state.captureForEvaluation(row.url), url: row.url };
        if (state.isJobBlocked(job)) {
          state.finishEvaluation(row.id, 'skipped', 'This posting was flagged or rejected.');
          continue;
        }
        if (!inbox) {
          const existing = await careerOps.scoredJob?.(row.url);
          state.finishEvaluation(row.id, Number.isFinite(existing?.score) ? 'evaluated' : 'skipped',
            existing ? 'Existing Career Ops evaluation.' : 'This posting left the pending inbox.', existing?.score);
          continue;
        }
        state.beginEvaluation(row.id);
        const result = await careerOps.prepare(job, {
          scoreOnly: true, isBlocked: item => state.isJobBlocked(item),
          usage: evaluationUsageHooks(state, row.id),
        });
        const status = Number.isFinite(result.score) ? 'evaluated' : result.status === 'skip' ? 'skipped' : 'review';
        state.finishEvaluation(row.id, status, result.reason, result.score);
      } catch (error) {
        if (error.name === 'LockTimeoutError') { state.deferEvaluationLock(row.id, now()); continue; }
        const attempt = row.attempts + 1;
        const retry = attempt < (config.maxAttempts || 5);
        const reason = String(error.message).replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('\u2014', ',').slice(0, 260);
        state.finishEvaluation(row.id, retry ? 'retry' : 'failed', reason, null,
          retry ? now() + Math.min(30 * 60_000, 60_000 * 2 ** Math.min(5, attempt - 1)) : 0);
      }
    }
    return { processed, warnings };
  } finally { state.release('discovery-evaluator'); }
}
