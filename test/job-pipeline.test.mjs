import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openState } from '../src/state.mjs';
import { runJobPipeline } from '../src/job-pipeline.mjs';
import { scanLinkedinSources } from '../src/linkedin-discovery.mjs';
import { linkedinDefaults, writeLinkedinSettings, writeApifyToken } from '../src/linkedin-settings.mjs';

test('manual jobs pipeline runs employer first, forces only LinkedIn jobs, and deduplicates the actual inbox', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-pipeline-'));
  const state = openState(join(dir, 'state'));
  const events = [];
  try {
    writeLinkedinSettings(dir, { ...linkedinDefaults, jobsEnabled: true, postsEnabled: true });
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    state.set('last_linkedin_jobs_attempt', Date.now());
    const careerOps = { scan: async options => {
      assert.equal(options.broad, false); events.push('employer');
      mkdirSync(join(dir, 'data'), { recursive: true });
      writeFileSync(join(dir, 'data', 'pipeline.md'), '# Pipeline\n\n## Pending\n\n- [ ] https://job-boards.greenhouse.io/example/jobs/1234 | Example AI | AI Engineer | Galway, Ireland\n');
      return { urls: ['https://job-boards.greenhouse.io/example/jobs/1234'], problems: [] };
    } };
    const runActor = async (actor, input, options) => {
      events.push(actor); assert.equal(actor, 'curious_coder/linkedin-jobs-scraper');
      assert.equal(options.maxChargeUsd, 0.10);
      assert.match(readFileSync(join(dir, 'data', 'pipeline.md'), 'utf8'), /greenhouse/);
      return { costUsd: 0.01, items: [
        { link: 'https://www.linkedin.com/jobs/view/1234567890', applyUrl: 'https://boards.greenhouse.io/example/jobs/1234?gh_src=feed' },
        { link: 'https://www.linkedin.com/jobs/view/1234567891', applyUrl: 'https://job-boards.greenhouse.io/example/jobs/5678' },
        { link: 'https://www.linkedin.com/jobs/view/1234567891', applyUrl: 'https://boards.greenhouse.io/example/jobs/5678?utm_source=duplicate' },
      ].map(row => ({ ...row, title: 'AI Engineer', companyName: 'Example AI', location: 'Galway, Ireland',
        descriptionText: 'Responsibilities: Build AI systems and develop reliable retrieval systems in Galway. '.repeat(8) })) };
    };
    const config = { dataRoot: dir, careerOps: join(process.cwd(), 'private', 'career-ops') };
    const result = await runJobPipeline({ config, state, careerOps,
      scanLinkedin: args => { assert.deepEqual(args.sources, ['jobs']); assert.equal(args.force, true); return scanLinkedinSources({ ...args, runActor }); } });
    assert.deepEqual(events, ['employer', 'curious_coder/linkedin-jobs-scraper']);
    assert.equal(result.employer.status, 'complete'); assert.equal(result.linkedin.status, 'complete');
    assert.equal(result.linkedin.added, 1); assert.equal(result.linkedin.duplicates, 2);
    const pipeline = readFileSync(join(dir, 'data', 'pipeline.md'), 'utf8');
    assert.equal(pipeline.match(/jobs\/1234/g)?.length, 1); assert.equal(pipeline.match(/jobs\/5678/g)?.length, 1);
    assert.doesNotMatch(pipeline, /linkedin\.com/);
    assert.equal(state.get('last_linkedin_posts_attempt'), undefined);
    assert.equal(state.get('last_gmail_attempt'), undefined);
    assert.equal(state.apifyBudget().spentUsd, 0.01);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('disabled LinkedIn is explicit and employer failures do not pretend both sources completed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-pipeline-disabled-'));
  const state = openState(join(dir, 'state'));
  try {
    const result = await runJobPipeline({ config: { dataRoot: dir }, state,
      careerOps: { scan: async () => { throw new Error('Employer board unavailable'); } },
      scanLinkedin: () => { throw new Error('Must not call disabled source'); } });
    assert.equal(result.employer.status, 'failed'); assert.equal(result.linkedin.status, 'disabled');
    assert.match(result.linkedin.reason, /Config/); assert.ok(result.finishedAt);
    assert.equal(state.acquire('tick'), true); state.release('tick');
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});
