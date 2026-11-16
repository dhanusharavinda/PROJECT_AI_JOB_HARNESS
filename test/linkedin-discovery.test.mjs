import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPaidActor } from '../src/apify-client.mjs';
import { normalizeJob, normalizePost, researchLinkedinJob, scanLinkedinSources, readLinkedinJobDetails } from '../src/linkedin-discovery.mjs';
import { linkedinDefaults, validateLinkedinSettings, writeApifyToken, readApifyToken, writeLinkedinSettings } from '../src/linkedin-settings.mjs';
import { openState } from '../src/state.mjs';

test('Apify actor starts with a charge ceiling and reads only the chosen run dataset', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/runs?')) return Response.json({ data: { id: 'abc123' } });
    if (url.endsWith('/actor-runs/abc123')) return Response.json({ data: { status: 'SUCCEEDED', usageTotalUsd: 0.02 } });
    if (url.endsWith('/actor-runs/abc123/dataset/items?limit=500')) return Response.json([{ id: 'a' }]);
    throw new Error('Unexpected Apify endpoint');
  };
  const result = await runPaidActor('harvestapi/linkedin-post-search', { searchQueries: ['hiring'] },
    { token: 'test-token', maxChargeUsd: 0.10, fetcher });
  assert.deepEqual(result.items, [{ id: 'a' }]);
  assert.equal(result.costUsd, 0.02);
  assert.match(calls[0].url, /maxTotalChargeUsd=0\.1$/);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-token');
});

test('Apify reservations stop paid runs at the monthly ceiling and settle actual cost', () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-apify-'));
  const state = openState(dir);
  try {
    const first = state.reserveApify(0.15, 0.10);
    assert.ok(first);
    assert.equal(state.reserveApify(0.15, 0.10), null);
    state.settleApify(first, 0.02);
    assert.equal(state.apifyBudget().spentUsd, 0.02);
    const second = state.reserveApify(0.15, 0.10);
    assert.ok(second);
    state.settleApify(second, 0.10);
    assert.equal(state.reserveApify(0.15, 0.10), null);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('only verifiable Irish jobs and hiring posts are retained', () => {
  const jd = 'Responsibilities: Build retrieval systems and evaluate language models. '.repeat(8);
  const base = { link: 'https://www.linkedin.com/jobs/view/AI-engineer-1234567890?trk=feed',
    title: 'AI Engineer', companyName: 'Example', location: 'Galway, Ireland', descriptionText: jd,
    jobPosterProfileUrl: 'https://ie.linkedin.com/in/example-recruiter' };
  const job = normalizeJob(base);
  assert.equal(job.url, 'https://www.linkedin.com/jobs/view/1234567890');
  assert.equal(job.posterProfileUrl, 'https://www.linkedin.com/in/example-recruiter');
  assert.equal(normalizeJob({ ...base, location: 'London, UK' }), null);
  const post = normalizePost({ id: 'p1', linkedinUrl: 'https://www.linkedin.com/posts/example-job-123',
    content: 'We are hiring an AI Engineer in Galway', author: { name: 'Recruiter' } }, linkedinDefaults);
  assert.equal(post.authorName, 'Recruiter');
  assert.equal(normalizePost({ id: 'p2', linkedinUrl: 'https://www.linkedin.com/posts/example-course-123',
    content: 'Hiring webinar course', author: {} }, linkedinDefaults), null);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, monthlyCapUsd: 0.05 }), null);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, jobUnder10Applicants: true, jobCompanyIds: ['12345'] }).jobUnder10Applicants, true);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, jobCompanyIds: ['not-an-id'] }), null);
});

test('Apify token saves privately, and company research runs only when requested', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-research-'));
  const state = openState(join(dir, 'state'));
  const url = 'https://www.linkedin.com/jobs/view/1234567890';
  const calls = [];
  try {
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    assert.equal(readApifyToken(dir), 'apify_api_abcdefghijklmnop');
    mkdirSync(join(dir, '.harness'), { recursive: true });
    writeFileSync(join(dir, '.harness', 'linkedin-job-details.json'), JSON.stringify({ [url]: {
      company: 'Example AI', companyLinkedinUrl: 'https://www.linkedin.com/company/example-ai',
      posterProfileUrl: 'https://www.linkedin.com/in/example-recruiter', posterName: 'Example Recruiter',
    } }));
    const config = { dataRoot: dir };
    const runActor = async (actor, input) => {
      calls.push({ actor, input });
      if (actor === 'harvestapi/linkedin-company') return { items: [{ name: 'Example AI',
        linkedinUrl: 'https://www.linkedin.com/company/example-ai', website: 'https://example.ai',
        description: 'AI company', employeeCount: 20, industries: ['Software'] }], costUsd: 0.01 };
      return { items: [{ linkedinUrl: 'https://www.linkedin.com/in/example-recruiter',
        fullName: 'Example Recruiter', email: 'recruiter@example.ai' }], costUsd: 0.01 };
    };
    assert.equal(calls.length, 0);
    const company = await researchLinkedinJob({ config, state, jobUrl: url, kind: 'company', runActor });
    assert.equal(company.company.website, 'https://example.ai/');
    assert.equal(calls[0].actor, 'harvestapi/linkedin-company');
    assert.deepEqual(calls[0].input, { companies: ['https://www.linkedin.com/company/example-ai'] });
    assert.equal((await researchLinkedinJob({ config, state, jobUrl: url, kind: 'company', runActor })).cached, true);
    const contact = await researchLinkedinJob({ config, state, jobUrl: url, kind: 'poster', runActor });
    assert.equal(contact.contact.email, 'recruiter@example.ai');
    assert.equal(calls.length, 2);
    await assert.rejects(researchLinkedinJob({ config, state, jobUrl: 'https://example.ai/jobs/other',
      companyName: 'Other Company', kind: 'company', runActor: async () => ({ items: [{ error: 'Not found' }], costUsd: 0.01 }) }),
    /No matching company details/);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('LinkedIn jobs use the existing Pipeline admission and queue only new rows', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-linkedin-inbox-'));
  const state = openState(join(dir, 'state'));
  const input = [];
  let applyUrl;
  try {
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    writeLinkedinSettings(dir, { ...linkedinDefaults, jobsEnabled: true, jobUnder10Applicants: true,
      jobCompanyIds: ['12345'] });
    const config = { dataRoot: dir, careerOps: join(process.cwd(), 'private', 'career-ops') };
    const runActor = async (actor, options) => {
      input.push(options);
      assert.equal(actor, 'curious_coder/linkedin-jobs-scraper');
      return { items: [{ link: 'https://www.linkedin.com/jobs/view/1234567890', title: 'AI Engineer',
        companyName: 'Example AI', location: 'Galway, Ireland', postedAt: '2026-11-16', applyUrl,
        descriptionText: 'Responsibilities: Build AI systems in Galway. '.repeat(12) }], costUsd: 0.01 };
    };
    const first = await scanLinkedinSources({ config, state, runActor, force: true });
    const second = await scanLinkedinSources({ config, state, runActor, force: true });
    assert.deepEqual(first.warnings, []);
    assert.equal(first.jobs, 1);
    assert.equal(second.jobs, 0);
    assert.equal(input[0].under10Applicants, true);
    assert.deepEqual(input[0].companyIds, ['12345']);
    const pipeline = readFileSync(join(dir, 'data', 'pipeline.md'), 'utf8');
    assert.equal(pipeline.match(/https:\/\/www\.linkedin\.com\/jobs\/view\/1234567890/g)?.length, 1);
    applyUrl = 'https://job-boards.greenhouse.io/example/jobs/1234';
    writeFileSync(join(dir, 'data', 'pipeline.md'), '# Pipeline\n\n## Pending\n\n- [ ] ' + applyUrl + ' | Example AI | AI Engineer | Galway, Ireland\n');
    const third = await scanLinkedinSources({ config, state, runActor, force: true });
    assert.deepEqual(third.warnings, []);
    assert.equal(third.jobs, 0);
    assert.equal(readFileSync(join(dir, 'data', 'pipeline.md'), 'utf8').includes('linkedin.com'), false);
    const details = await readLinkedinJobDetails(dir);
    assert.equal(details[applyUrl].sourceUrl, 'https://www.linkedin.com/jobs/view/1234567890');
    assert.equal(details['https://www.linkedin.com/jobs/view/1234567890'].jobUrl, applyUrl);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});
