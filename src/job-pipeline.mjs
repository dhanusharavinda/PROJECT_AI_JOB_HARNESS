import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { scanLinkedinSources } from './linkedin-discovery.mjs';
import { readApifyToken, readLinkedinSettings } from './linkedin-settings.mjs';

const clean = value => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('\u2014', ',').slice(0, 300);

// Manual discovery only. Evaluation, email import, hiring posts and delivery are
// separate actions. Employer admission finishes before LinkedIn reads the same
// canonical seen-url registry, so both sources share the existing inbox dedup.
export async function runJobPipeline({ config, state, careerOps, now = Date.now, scanLinkedin = scanLinkedinSources }) {
  if (!state.acquire('tick')) return { busy: true, message: 'Another discovery or preparation run is active. Retry after it finishes.' };
  const receipt = { operation: 'job-pipeline', startedAt: new Date(now()).toISOString(), finishedAt: null,
    employer: { status: 'running', added: 0, warnings: [] },
    linkedin: { status: 'pending', added: 0, warnings: [] }, warnings: [] };
  const directory = join(config.dataRoot, '.harness');
  const persist = async () => {
    await mkdir(directory, { recursive: true });
    const target = join(directory, 'job-pipeline-status.json');
    const temporary = `${target}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 }); await rename(temporary, target); }
    finally { await rm(temporary, { force: true }); }
  };
  try {
    await persist();
    try {
      const result = await careerOps.scan({ broad: false });
      receipt.employer.added = result.urls.length;
      receipt.employer.warnings = result.problems.map(clean);
      receipt.employer.status = result.problems.length ? 'partial' : 'complete';
      state.set('last_fast_attempt', now());
    } catch (error) {
      receipt.employer.status = 'failed'; receipt.employer.warnings.push(clean(error.message));
    }
    // Keep both sources in one serialized run, but do not let a partial employer
    // board response prevent the independent LinkedIn search.
    try {
      const settings = readLinkedinSettings(config.dataRoot);
      if (!settings.jobsEnabled) {
        receipt.linkedin.status = 'disabled';
        receipt.linkedin.reason = 'Enable LinkedIn jobs in Config to include this source.';
      } else if (!readApifyToken(config.dataRoot)) {
        receipt.linkedin.status = 'blocked';
        receipt.linkedin.reason = 'Save an Apify token in Config to search LinkedIn jobs.';
      } else {
        receipt.linkedin.status = 'running'; await persist();
        const result = await scanLinkedin({ config, state, now, force: true, sources: ['jobs'] });
        receipt.linkedin.added = result.jobs;
        receipt.linkedin.warnings = result.warnings.map(clean);
        receipt.linkedin.status = result.warnings.length ? 'partial' : 'complete';
        try {
          const detail = JSON.parse(await readFile(join(directory, 'linkedin-scan-status.json'), 'utf8'));
          if (detail.jobs?.due) Object.assign(receipt.linkedin, { fetched: detail.jobs.fetched,
            duplicates: detail.jobs.duplicates ?? 0, eligible: detail.jobs.eligible ?? 0 });
        } catch { /* A missing optional count does not change source completion. */ }
      }
    } catch (error) {
      receipt.linkedin.status = 'failed'; receipt.linkedin.warnings.push(clean(error.message));
    }
    receipt.warnings = [...receipt.employer.warnings, ...receipt.linkedin.warnings];
    receipt.finishedAt = new Date(now()).toISOString();
    await persist();
    return receipt;
  } finally { state.release('tick'); }
}
