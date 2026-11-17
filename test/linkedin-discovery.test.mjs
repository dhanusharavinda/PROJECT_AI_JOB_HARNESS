import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPaidActor } from '../src/apify-client.mjs';
import { normalizeJob, normalizePost, researchLinkedinJob, scanLinkedinSources, readLinkedinJobDetails, linkedinJobInput, linkedinPostInput, reclassifyLinkedinPosts } from '../src/linkedin-discovery.mjs';
import { linkedinDefaults, validateLinkedinSettings, writeApifyToken, readApifyToken, writeLinkedinSettings, readLinkedinSettings, buildPostSearchQueries } from '../src/linkedin-settings.mjs';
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

test('only verifiable Irish jobs are admitted and valid posts remain available for classification', () => {
  const jd = 'Responsibilities: Build retrieval systems and evaluate language models. '.repeat(8);
  const base = { link: 'https://www.linkedin.com/jobs/view/AI-engineer-1234567890?trk=feed',
    title: 'AI Engineer', companyName: 'Example', location: 'Galway, Ireland', descriptionText: jd,
    jobPosterProfileUrl: 'https://ie.linkedin.com/in/example-recruiter' };
  const job = normalizeJob(base);
  assert.equal(job.url, 'https://www.linkedin.com/jobs/view/1234567890');
  assert.equal(job.posterProfileUrl, 'https://www.linkedin.com/in/example-recruiter');
  const enriched = normalizeJob({ ...base, postedAt: '2026-11-16T12:34:56Z', seniorityLevel: 'Entry level',
    employmentType: 'Full-time', applicantsCount: '9' });
  assert.equal(enriched.postedAt, '2026-11-16');
  assert.equal(enriched.seniorityLevel, 'Entry level');
  assert.equal(enriched.employmentType, 'Full-time');
  assert.equal(enriched.applicantsCount, 9);
  assert.equal(normalizeJob({ ...base, applicantsCount: 'Over 200' }).applicantsCount, null);
  assert.equal(normalizeJob({ ...base, location: 'London, UK' }), null);
  const post = normalizePost({ id: 'p1', linkedinUrl: 'https://www.linkedin.com/posts/example-job-123',
    content: 'We are hiring an AI Engineer in Galway', author: { name: 'Recruiter' } }, linkedinDefaults);
  assert.equal(post.authorName, 'Recruiter');
  assert.equal(normalizePost({ id: 'p2', linkedinUrl: 'https://www.linkedin.com/posts/example-course-123',
    content: 'Hiring webinar course', author: {} }, linkedinDefaults).content, 'Hiring webinar course');
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, monthlyCapUsd: 0.05 }), null);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, jobUnder10Applicants: true, jobCompanyIds: ['12345'] }).jobUnder10Applicants, true);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, jobCompanyIds: ['not-an-id'] }), null);
});

test('job preferences use supported actor fields and URL mode preserves URL locations', () => {
  const settings = { ...linkedinDefaults, jobExperienceLevels: ['entry', 'mid'], jobSplitIreland: true };
  const input = linkedinJobInput(settings);
  assert.deepEqual(input.urls.map(url => new URL(url).searchParams.get('f_E')), ['2', '4']);
  assert.match(new URL(input.urls[0]).searchParams.get('keywords'), /graduate OR junior/);
  assert.equal(new URL(input.urls[1]).searchParams.get('keywords'), settings.jobKeywords);
  assert.equal(input.experience, undefined);
  assert.equal(input.splitByLocation, true);
  assert.equal(input.splitCountry, 'IE');
  assert.equal(input.limitPerSource * input.urls.length, settings.jobLimit);
  const urlInput = linkedinJobInput({ ...settings, jobSearchUrls: ['https://www.linkedin.com/jobs/search/?location=Galway'] });
  assert.equal(urlInput.keywords, undefined);
  assert.equal(urlInput.datePosted, undefined);
  assert.equal(urlInput.under10Applicants, undefined);
  assert.equal(urlInput.splitByLocation, false);
  assert.equal(urlInput.splitCountry, undefined);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, jobExperienceLevels: ['invented'] }), null);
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
    writeLinkedinSettings(dir, { ...linkedinDefaults, companyLookupEnabled: false, profileLookupEnabled: false });
    for (const [kind, message] of [['company', /Company lookups are off/], ['poster', /Poster profile lookups are off/]]) {
      await assert.rejects(researchLinkedinJob({ config, state, jobUrl: 'https://example.ai/jobs/fresh', kind, runActor }), message);
      assert.equal((await researchLinkedinJob({ config, state, jobUrl: url, kind, runActor })).cached, true);
    }
    assert.equal(calls.length, 2);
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
    assert.ok(input[0].urls.every(url => new URL(url).searchParams.get('f_EA') === 'true'));
    assert.ok(input[0].urls.every(url => new URL(url).searchParams.get('f_C') === '12345'));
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

test('post scans preserve all decisions, reuse cached AI output and persist source receipts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-linkedin-posts-'));
  const state = openState(join(dir, 'state'));
  let modelCalls = 0;
  try {
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    writeLinkedinSettings(dir, { ...linkedinDefaults, postsEnabled: true, postAiEnabled: true,
      postLocationKeywordFilter: false, postAiProvider: 'ollama', postAiModel: 'fixture:local' });
    const runActor = async () => ({ costUsd: 0.01, items: [
      { id: 'role', linkedinUrl: 'https://www.linkedin.com/posts/role', content: 'We are hiring an AI Engineer in Galway, Ireland.' },
      { id: 'blog', linkedinUrl: 'https://www.linkedin.com/posts/blog', content: 'My blog about hiring trends in Ireland.' },
      { id: 'unknown', linkedinUrl: 'https://www.linkedin.com/posts/unknown', content: 'We are hiring an AI Engineer. Contact us.' },
    ] });
    const runPostModel = async () => {
      modelCalls++;
      return JSON.stringify({ results: [
        { id: 'role', intent: 'opening', location: 'ireland', city: 'Galway', hiringEvidence: 'We are hiring an AI Engineer', locationEvidence: 'in Galway, Ireland.', reason: 'Opening in Galway.' },
        { id: 'blog', intent: 'not_opening', location: 'unknown', city: null, hiringEvidence: 'My blog about hiring trends', locationEvidence: '', reason: 'Blog.' },
        { id: 'unknown', intent: 'opening', location: 'unknown', city: null, hiringEvidence: 'We are hiring an AI Engineer.', locationEvidence: '', reason: 'Location absent.' },
      ] });
    };
    const config = { dataRoot: dir };
    const first = await scanLinkedinSources({ config, state, runActor, runPostModel, force: true });
    assert.deepEqual(first.warnings, []);
    assert.equal(first.posts, 3);
    assert.equal(first.postsAccepted, 1);
    assert.equal(first.postsReview, 1);
    assert.equal(first.postsRejected, 1);
    const saved = JSON.parse(readFileSync(join(dir, '.harness', 'linkedin-posts.json'), 'utf8'));
    assert.equal(saved.length, 3);
    const receipt = JSON.parse(readFileSync(join(dir, '.harness', 'linkedin-scan-status.json'), 'utf8'));
    assert.equal(receipt.posts.fetched, 3);
    assert.equal(receipt.posts.completed, true);
    assert.equal(receipt.jobs.attempted, false);
    assert.ok(receipt.finishedAt);
    await scanLinkedinSources({ config, state, runActor, runPostModel, force: true });
    assert.equal(modelCalls, 1);
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('saved-post recheck uses AI cache without Apify credentials, collection receipts or timers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-posts-recheck-'));
  let calls = 0;
  try {
    writeLinkedinSettings(dir, { ...linkedinDefaults, postAiEnabled: true, postAiProvider: 'ollama', postAiModel: 'fixture:local' });
    const posts = [{ id: 'saved', content: 'Hiring an AI Engineer in Galway, Ireland. Apply today.', firstSeen: '2026-11-16T12:00:00Z' }];
    writeFileSync(join(dir, '.harness', 'linkedin-posts.json'), JSON.stringify(posts));
    const receipt = '{"finishedAt":"2026-11-16T12:00:00Z","posts":{"fetched":1}}\n';
    writeFileSync(join(dir, '.harness', 'linkedin-scan-status.json'), receipt);
    const runPostModel = async () => {
      calls++;
      return JSON.stringify({ results: [{ id: 'saved', intent: 'opening', location: 'ireland', city: 'Galway',
        hiringEvidence: 'Hiring an AI Engineer', locationEvidence: 'in Galway, Ireland.', reason: 'Irish opening.' }] });
    };
    const config = { dataRoot: dir };
    const first = await reclassifyLinkedinPosts({ config, runPostModel });
    assert.equal(first.attempted, 1);
    assert.equal(first.accepted, 1);
    assert.deepEqual(first.warnings, []);
    assert.equal(first.operation, 'filter-saved-posts');
    assert.equal(readFileSync(join(dir, '.harness', 'linkedin-scan-status.json'), 'utf8'), receipt);
    assert.equal(JSON.parse(readFileSync(join(dir, '.harness', 'linkedin-filter-status.json'), 'utf8')).accepted, 1);
    const second = await reclassifyLinkedinPosts({ config, runPostModel });
    assert.equal(second.attempted, 0);
    assert.equal(second.reused, 1);
    assert.equal(calls, 1);
    writeLinkedinSettings(dir, { ...linkedinDefaults });
    const disabled = await reclassifyLinkedinPosts({ config, runPostModel });
    assert.equal(disabled.blocked, undefined);
    assert.equal(disabled.accepted, 1);
    assert.equal(disabled.attempted, 0);
    assert.equal(disabled.provider, null);
    assert.deepEqual(disabled.warnings, []);
    assert.equal(calls, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('verified actor controls map to supported inputs without optional enrichment', () => {
  const jobs = linkedinJobInput({ ...linkedinDefaults, jobGeoId: '104738515', jobDistanceMiles: 25, jobAutoConvertToAiSearch: false });
  assert.ok(jobs.urls.every(url => new URL(url).searchParams.get('geoId') === '104738515' && new URL(url).searchParams.get('distance') === '25'));
  assert.equal(jobs.autoConvertToAiSearch, false);
  assert.equal(jobs.scrapeCompany, false);
  const urls = linkedinJobInput({ ...linkedinDefaults, jobGeoId: '104738515', jobDistanceMiles: 25,
    jobSearchUrls: ['https://www.linkedin.com/jobs/search/?location=Ireland'] });
  assert.equal(urls.geoId, undefined); assert.equal(urls.distance, undefined);
  const posts = linkedinPostInput({ ...linkedinDefaults, postSortBy: 'relevance', postContentType: 'jobs',
    postAuthorKeywords: 'recruiter', postMentioningCompanies: ['Example'] });
  assert.equal(posts.sortBy, 'relevance'); assert.equal(posts.contentType, 'jobs'); assert.equal(posts.authorKeywords, 'recruiter');
  assert.deepEqual(posts.mentioningCompany, ['Example']); assert.equal(posts.location, undefined);
  assert.equal(posts.scrapeReactions, false); assert.equal(posts.scrapeComments, false); assert.equal(posts.profileScraperMode, 'short');
});

test('older saved settings acquire the requested local keyword defaults without changing AI selection', () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-settings-upgrade-'));
  try {
    mkdirSync(join(dir, '.harness'));
    writeFileSync(join(dir, '.harness', 'linkedin-settings.json'), JSON.stringify({ postAiEnabled: false }));
    const settings = readLinkedinSettings(dir);
    assert.equal(settings.postLocationKeywordFilter, true);
    assert.equal(settings.postSearchByLocation, true);
    assert.deepEqual(settings.postLocationKeywords, ['Ireland', 'Dublin', 'Galway', 'Cork']);
    assert.equal(settings.postAiEnabled, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('post collection appends bounded literal location terms without rewriting saved base queries or using AI', () => {
  const settings = { ...linkedinDefaults, postQueries: ['hiring AI engineer', '(LLM OR ML) AND hiring'],
    postLocationKeywords: ['Ireland', 'DUBLIN', 'dublin', 'Galway', 'Cork'], postAiEnabled: false };
  const before = JSON.stringify(settings);
  assert.deepEqual(linkedinPostInput(settings).searchQueries, [
    '(hiring AI engineer) AND ("Ireland" OR "dublin" OR "Galway" OR "Cork")',
    '((LLM OR ML) AND hiring) AND ("Ireland" OR "dublin" OR "Galway" OR "Cork")',
  ]);
  assert.equal(JSON.stringify(settings), before);
  assert.deepEqual(linkedinPostInput({ ...settings, postSearchByLocation: false }).searchQueries, settings.postQueries);
  assert.deepEqual(buildPostSearchQueries({ ...settings, postLocationKeywords: ['New York', 'Dublin" OR ("London', 'A\\B'] }), [
    '(hiring AI engineer) AND ("New York" OR "Dublin\\" OR (\\"London" OR "A\\\\B")',
    '((LLM OR ML) AND hiring) AND ("New York" OR "Dublin\\" OR (\\"London" OR "A\\\\B")',
  ]);
  const tooLong = { ...linkedinDefaults, postLocationKeywords: Array.from({ length: 20 }, (_, index) => `${index}${'x'.repeat(90)}`) };
  assert.equal(validateLinkedinSettings(tooLong), null);
  assert.throws(() => linkedinPostInput(tooLong), /1,000 characters/);
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, postLocationKeywordFilter: false, postLocationKeywords: [] }), null);
  assert.ok(validateLinkedinSettings({ ...linkedinDefaults, postLocationKeywordFilter: false, postSearchByLocation: false, postLocationKeywords: [] }));
});

test('post-only scan sends targeted queries with AI off and records the actual collection scope', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'career-ops-targeted-posts-'));
  const state = openState(join(dir, 'state'));
  let modelCalls = 0;
  try {
    writeApifyToken(dir, 'apify_api_abcdefghijklmnop');
    writeLinkedinSettings(dir, { ...linkedinDefaults, postsEnabled: true });
    const result = await scanLinkedinSources({ config: { dataRoot: dir }, state, force: true, sources: ['posts'],
      runPostModel: () => { modelCalls++; throw new Error('AI must stay off'); },
      runActor: async (actor, input, options) => {
        assert.equal(actor, 'harvestapi/linkedin-post-search');
        assert.equal(input.searchQueries[0], '(hiring AI engineer) AND ("Ireland" OR "Dublin" OR "Galway" OR "Cork")');
        assert.equal(options.maxChargeUsd, 0.10);
        return { costUsd: 0.01, items: [{ id: 'role', linkedinUrl: 'https://www.linkedin.com/posts/role', content: 'HIRING in DUBLIN. Apply today.' }] };
      } });
    assert.equal(modelCalls, 0); assert.equal(result.postsAccepted, 1); assert.deepEqual(result.warnings, []);
    const receipt = JSON.parse(readFileSync(join(dir, '.harness', 'linkedin-scan-status.json'), 'utf8'));
    assert.equal(receipt.posts.searchByLocation, true);
    assert.equal(receipt.posts.searchQueries.length, 3);
    assert.equal(readLinkedinSettings(dir).postQueries[0], 'hiring AI engineer');
  } finally { state.close(); rmSync(dir, { recursive: true, force: true }); }
});
