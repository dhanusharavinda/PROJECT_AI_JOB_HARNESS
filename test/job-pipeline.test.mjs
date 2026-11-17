import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openState } from '../src/state.mjs';
import { runJobPipeline } from '../src/job-pipeline.mjs';
import { scanLinkedinSources } from '../src/linkedin-discovery.mjs';
import { linkedinDefaults, writeLinkedinSettings, writeApifyToken } from '../src/linkedin-settings.mjs';
import { jobSourceDefaults } from '../src/job-source-settings.mjs';
import { collectFantasticJobs } from '../src/fantastic-jobs.mjs';
import { collectBoardJobs } from '../src/board-scrapers.mjs';
import { experienceMatches, relatedAiRole } from '../src/job-admission.mjs';

test('manual jobs pipeline runs employer first, forces only LinkedIn jobs, and deduplicates the actual inbox', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-pipeline-'));
  const state = openState(join(dir, 'state'));
  const events = [];
  try {
    writeLinkedinSettings(dir, { ...linkedinDefaults, jobsEnabled: true, postsEnabled: true });
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    state.set('last_linkedin_jobs_attempt', Date.now());
    const careerOps = { collectJobs: async options => {
      assert.equal(options.broad, false); events.push('employer');
      mkdirSync(join(dir, 'data'), { recursive: true });
      return { jobs: [{ url: 'https://job-boards.greenhouse.io/example/jobs/1234', company: 'Example AI', title: 'AI Engineer', location: 'Galway, Ireland' }], problems: [] };
    } };
    const runActor = async (actor, input, options) => {
      events.push(actor); assert.equal(actor, 'curious_coder/linkedin-jobs-scraper');
      assert.equal(options.maxChargeUsd, 0.10);
      assert.equal(existsSync(join(dir, 'data', 'pipeline.md')), false);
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
    assert.deepEqual(JSON.parse(state.get('discovery-sources:greenhouse:1234')).map(row => row.source), ['employer', 'linkedin']);
    assert.equal(state.get('discovery-run:greenhouse:5678'), result.startedAt);
    assert.equal(result.addedUrls.length, 2);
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
      careerOps: { collectJobs: async () => { throw new Error('Employer board unavailable'); } },
      scanLinkedin: () => { throw new Error('Must not call disabled source'); } });
    assert.equal(result.employer.status, 'failed'); assert.equal(result.linkedin.status, 'disabled');
    assert.match(result.linkedin.reason, /Config/); assert.ok(result.finishedAt);
    assert.equal(state.acquire('tick'), true); state.release('tick');
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});


test('pick mode applies Fantastic Jobs controls, drops senior and unrelated postings and honors an existing employer URL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fantastic-intake-'));
  const state = openState(join(dir, 'state'));
  try {
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    const settings = structuredClone(jobSourceDefaults);
    settings.mode = 'pick';
    settings.fantastic.enabled = true;
    settings.fantastic.input.limit = 10;
    writeFileSync(join(dir, '.harness', 'job-sources.json'), JSON.stringify(settings));
    mkdirSync(join(dir, 'data'), { recursive: true });
    writeFileSync(join(dir, 'data', 'pipeline.md'), '# Pipeline\n\n## Pending\n\n- [ ] https://job-boards.greenhouse.io/demo/jobs/3210 | Demo Ltd | Data Engineer | Dublin, Ireland\n');
    const config = { dataRoot: dir, careerOps: join(process.cwd(), 'private', 'career-ops') };
    const args = { config, state, careerOps: { collectJobs: () => assert.fail('Employer source was not selected') },
      collectFantastic: options => collectFantasticJobs({ ...options, runActor: async (actor, input, { maxChargeUsd }) => {
        assert.equal(actor, 'fantastic-jobs/career-site-job-listing-api');
        assert.deepEqual(input, settings.fantastic.input);
        assert.equal(maxChargeUsd, linkedinDefaults.perRunCapUsd);
        return { costUsd: 0.01, items: [
          ['3210', 'Data Engineer', 'Dublin, Ireland'], ['3211', 'Graduate Data Engineer', 'Galway, Ireland'],
          ['3212', 'Principal Data Engineer', 'Ireland'], ['3213', 'Head of Sales', 'Galway, Ireland'],
          ['3214', 'Data Engineer', 'Belfast, Northern Ireland'],
        ].map(([id,title,place]) => ({ url: 'https://boards.greenhouse.io/demo/jobs/' + id + '?gh_src=feed', title,
          organization: 'Demo Ltd', locations_derived: [place], countries_derived: [], source: 'greenhouse', ai_experience_level: '0-2' })) };
      } }) };
    await assert.rejects(runJobPipeline(args), /Choose job sources/);
    const result = await runJobPipeline({ ...args, sources: ['fantastic'] });
    assert.equal(result.employer.status, 'skipped');
    assert.equal(result.fantastic.fetched, 5);
    assert.equal(result.fantastic.added, 1);
    assert.equal(result.fantastic.duplicates, 1);
    assert.deepEqual(result.fantastic.reasons, { experience: 1, title: 1, location: 1 });
    assert.equal(result.addedUrls.length, 1);
    assert.match(result.addedUrls[0], /3211$/);
    assert.equal(state.apifyBudget().spentUsd, 0.01);
    assert.equal(state.get('discovery-run:greenhouse:3211'), result.startedAt);
    assert.equal(state.nextEvaluation().id, 'greenhouse:3211');
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('experience uses explicit role and JD evidence, while unlabelled and Mid-Senior roles retain a chance', () => {
  const levels = ['entry', 'associate', 'mid'];
  assert.equal(experienceMatches({ title: 'AI Engineer', minimumYears: 3, seniorityLevel: 'Mid-Senior level' }, levels), true);
  assert.equal(experienceMatches({ title: 'Engineering Manager, AI Models', seniorityLevel: 'Not Applicable' }, levels), false);
  assert.equal(experienceMatches({ title: 'ML Engineer', minimumYears: 7 }, levels), false);
  assert.equal(experienceMatches({ title: 'ML Engineer', seniorityLevel: 'Not Applicable' }, levels), true);
  assert.equal(experienceMatches({ title: 'Staff AI Engineer' }, [...levels, 'senior']), true);
});

test('IrishJobs and Indeed share admission, employer aliases, evaluation captures and zero-call dataset replay', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'irish-board-intake-'));
  const state = openState(join(dir, 'state'));
  t.after(() => { state.close(); rmSync(dir, { recursive: true, force: true }); });
  writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
  const settings = structuredClone(jobSourceDefaults);
  settings.mode = 'pick';
  settings.irishjobs.enabled = settings.indeed.enabled = true;
  settings.irishjobs.input.maxResults = 3;
  writeFileSync(join(dir, '.harness', 'job-sources.json'), JSON.stringify(settings));
  mkdirSync(join(dir, 'data'));
  const config = { dataRoot: dir, careerOps: join(process.cwd(), 'private', 'career-ops') };
  const direct = 'https://job-boards.greenhouse.io/acme/jobs/123456';
  const irishUrl = id => 'https://www.irishjobs.ie/job/current-label/acme-job' + id;
  const prev = 'https://irishjobs.ie/job/previous-label/acme-job91000';
  const jd = 'Responsibilities: You will deploy machine learning models to production. '.repeat(8).trim();
  const irish = (id, title, location, extra = {}) => ({ url: irishUrl(id), company: 'Acme', title, location, ...extra });
  const indeed = (id, title, extra = {}) => ({ id, title: { text: title }, company: { name: 'Acme' },
    location: { formatted: 'Galway', country: 'IE' }, ...extra });
  writeFileSync(join(dir, 'data', 'pipeline.md'), '# Pipeline\n## Pending\n\n- [ ] ' + prev + ' | Acme | AI Engineer | Galway\n');
  state.setJobDecision({ url: irishUrl(91001) }, 'rejected', true);
  const rows = {
    irishjobs: [irish(91000, 'AI Engineer', 'Galway'), irish(91001, 'AI Engineer', 'Galway'),
      irish(91002, 'Software Engineer', 'Galway', { applyUrl: direct, description: jd }),
      irish(91003, 'AI Engineer', 'Belfast, Northern Ireland'), irish(91004, 'Senior AI Engineer', 'Dublin'),
      irish(91005, 'Warehouse operator', 'Cork')],
    indeed: [indeed('aaaabbbbaaaabbbb', 'AI Engineer', { urls: { external: direct } }),
      indeed('1111aaaa1111aaaa', 'Graduate AI Engineer', { urls: { external: 'https://example.org/careers' }, description: { text: jd } }),
      indeed('2222bbbb2222bbbb', 'Machine Learning Engineer', { urls: { external: 'https://example.org/careers' }, description: { text: jd } })],
  };
  const called = [];
  const args = { config, state, careerOps: { collectJobs: () => assert.fail('Unselected employer scan') },
    collectBoard: options => collectBoardJobs({ ...options, runActor: async (actor, input, invocation) => {
      called.push(options.source);
      assert.equal(invocation.maxChargeUsd, linkedinDefaults.perRunCapUsd);
      if (options.source === 'irishjobs') assert.equal(input.maxResults, 3);
      else assert.equal(input.country, 'IE');
      return { items: rows[options.source], costUsd: .001 };
    } }) };
  const result = await runJobPipeline({ ...args, sources: ['irishjobs', 'indeed'] });
  assert.deepEqual(called, ['irishjobs', 'indeed']);
  assert.equal(result.irishjobs.added, 1);
  assert.equal(result.irishjobs.resultLimitReached, true);
  assert.equal(result.irishjobs.duplicates, 1);
  assert.deepEqual(result.irishjobs.reasons, { blocked: 1, location: 1, experience: 1, title: 1 });
  assert.deepEqual([result.indeed.added, result.indeed.duplicates], [2, 1]);
  assert.equal(state.captureForEvaluation(direct).jd, jd);
  assert.equal(state.captureForEvaluation(direct).source, 'irishjobs');
  assert.equal(state.captureForEvaluation(direct).capturedForUrl, direct);
  assert.deepEqual(state.captureForEvaluation(direct).sources.map(record => record.source), ['irishjobs', 'indeed']);
  for (const url of result.addedUrls) {
    assert.equal(state.evaluationFor(url).status, 'queued');
    assert.equal(state.get('discovery-run:' + state.identity(url)), result.startedAt);
  }
  assert.deepEqual(result.addedUrls, [direct, 'https://ie.indeed.com/viewjob?jk=1111aaaa1111aaaa', 'https://ie.indeed.com/viewjob?jk=2222bbbb2222bbbb']);
  assert.equal(state.apifyBudget().spentUsd, .002);
  const replay = await runJobPipeline({ ...args, replay: { indeed: { items: rows.indeed, runId: 'saved', capturedAt: result.startedAt } } });
  assert.equal(replay.indeed.added, 0);
  assert.equal(replay.indeed.duplicates, 3);
  assert.equal(replay.usage.actorRuns, 0);
  assert.equal(state.apifyBudget().spentUsd, .002);
  assert.deepEqual(called, ['irishjobs', 'indeed']);
  const history = JSON.parse(readFileSync(join(dir, '.harness', 'job-pipeline-history.json'), 'utf8'));
  assert.equal(history[0].sources.indeed.savedRunId, 'saved');
  assert.equal(history[1].sources.irishjobs.status, 'complete');
  assert.equal(history[1].sources.indeed.status, 'complete');
});

test('early-career role families use responsibility evidence for adjacent software titles', () => {
  for (const title of ['Junior Data Scientist (Remote)', 'Data Scientist I', 'Data Science Intern', 'AI Reinforcement Training Intern', 'NLP Engineer']) {
    assert.equal(relatedAiRole({ title }), true, title);
  }
  assert.equal(relatedAiRole({ title: 'Software Engineer', jd: 'Our company builds machine learning models. You will build our payments API.' }), false);
  assert.equal(relatedAiRole({ title: 'Software Engineer', jd: 'Responsibilities: You will deploy machine learning models for clinical prediction.' }), true);
  assert.equal(relatedAiRole({ title: 'AI Sales Engineer', jd: 'You will deploy machine learning models.' }), false);
});


test('the broad ATS lane has an independent early-career quota and skips blocked roles before writing the board', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'broad-board-'));
  const state = openState(join(dir, 'state'));
  try {
    mkdirSync(join(dir, '.harness'));
    const settings = structuredClone(jobSourceDefaults);
    settings.broad = { ...settings.broad, enabled: true, limit: 1, platforms: ['ashby'], sinceDays: 7, maxBoardsPerPlatform: 3, maxMinutes: 1 };
    writeFileSync(join(dir, '.harness', 'job-sources.json'), JSON.stringify(settings));
    const base = { title: 'AI Engineer', company: 'Demo', location: 'Galway' };
    const row = (id, title) => ({ ...base, title, url: 'https://jobs.ashbyhq.com/demo/' + id });
    const blocked = row('a', 'Graduate AI Engineer');
    state.setJobDecision(blocked, 'rejected', true);
    const args = { config: { dataRoot: dir, careerOps: join(process.cwd(), 'private', 'career-ops') }, state, sources: ['broad'],
      careerOps: { collectJobs: async ({ broad, broadOptions }) => {
        assert.equal(broad, true); assert.deepEqual(broadOptions, settings.broad);
        return { jobs: [row('b', 'AI Engineer'), blocked, row('c', 'Graduate AI Engineer'), row('d', 'Staff AI Engineer')], problems: [], receipt: { companiesScanned: 3 } };
      } } };
    const result = await runJobPipeline(args);
    assert.equal(result.broad.scannedBoards, 3); assert.equal(result.broad.added, 1);
    assert.equal(result.broad.blocked, 1); assert.equal(result.broad.limited, 1);
    assert.equal(result.broad.reasons.experience, 1); assert.match(result.addedUrls[0], /\/c$/);
    assert.equal(result.employer.status, 'skipped');
    assert.equal(state.nextEvaluation().url, result.addedUrls[0]);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});
