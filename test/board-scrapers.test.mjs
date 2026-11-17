import assert from 'node:assert/strict';
import test from 'node:test';
import { boardActorInput, collectBoardJobs, normalizeBoardJob } from '../src/board-scrapers.mjs';
import { jobSourceDefaults, validateJobSourceSettings } from '../src/job-source-settings.mjs';

const when = '2026-11-17T20:00:00.000Z';
const irish = {
  title: 'Machine Learning Engineer', company: 'Example', location: 'Galway', locationDetail: { country: 'IE' },
  canonicalUrl: 'https://www.irishjobs.ie/job/ml-engineer/example-job107179562?campaign=search',
  sourceUrl: 'https://www.irishjobs.ie/jobs/engineer', datePosted: '2026-11-13T13:24:56.000Z',
  textSections: [{ type: 'description', content: '<p>Build ML systems.</p><p>Python &amp; SQL.</p>' }], changeType: 'NEW',
};
const indeed = {
  id: 'aabbddee11223344', title: { text: 'AI Engineer' }, company: { name: 'Example' },
  urls: { indeed: 'https://www.indeed.com/viewjob?jk=aabbddee11223344&from=rec', external: 'https://boards.greenhouse.io/example/jobs/123456?gh_src=foo' },
  description: { text: 'Train models.\nWork with customers.' }, location: { formatted: 'Dublin', country: 'IE' },
  dates: { posted: '2026-11-17' }, signals: { isExpired: false }, requirements: { experienceLevel: '3 years' },
};

test('legacy settings gain independent, disabled board schedules and bounded run limits', () => {
  const legacy = structuredClone(jobSourceDefaults);
  delete legacy.irishjobs;
  delete legacy.indeed;
  const settings = validateJobSourceSettings(legacy);
  assert.deepEqual(settings, jobSourceDefaults);
  assert.notEqual(settings.indeed.input, jobSourceDefaults.indeed.input);
  assert.equal(settings.indeed.enabled, false);
  assert.equal(settings.irishjobs.scheduled, false);
  const changed = structuredClone(settings);
  changed.indeed.enabled = true;
  changed.indeed.intervalMinutes = 29;
  assert.equal(validateJobSourceSettings(changed), null);
  changed.indeed.intervalMinutes = 45;
  assert.equal(validateJobSourceSettings(changed).indeed.scheduled, false);
  changed.irishjobs = null;
  assert.equal(validateJobSourceSettings(changed), null);
});

test('actor inputs exclude destinations and reserved fields and validate exact board search controls', () => {
  for (const [source, override] of [
    ['irishjobs', { maxResults: 0 }], ['indeed', { maxItems: '3' }], ['irishjobs', { age: 2 }],
    ['irishjobs', { county: 'ohio' }], ['irishjobs', { contractType: 'UNSUPPORTED' }],
    ['irishjobs', { telegramToken: 'placeholder' }], ['irishjobs', { stateKey: 'another-scope' }],
    ['irishjobs', { startUrls: ['https://www.irishjobs.ie.example/jobs'] }], ['irishjobs', { startUrls: ['https://user@www.irishjobs.ie/jobs'] }],
    ['indeed', { country: 'US' }], ['indeed', { jobKeys: ['aabbddee11223344'] }], ['indeed', { jobType: 'contract' }],
    ['indeed', { radius: 'ten miles' }], ['indeed', { keyword: 'engineer\nhire' }],
  ]) {
    const options = structuredClone(jobSourceDefaults[source]);
    Object.assign(options.input, override);
    assert.throws(() => boardActorInput(source, options), /settings/);
  }
  const opts = structuredClone(jobSourceDefaults.indeed);
  Object.assign(opts.input, { location: 'Galway', radius: '50', jobType: 'internship', remote: 'hybrid', searchMode: 'rich' });
  assert.deepEqual(boardActorInput('indeed', opts), { ...opts.input, country: 'IE' });
});

test('IrishJobs incremental state is stable per search and excludes overridden keyword search fields', () => {
  const options = structuredClone(jobSourceDefaults.irishjobs);
  const input = boardActorInput('irishjobs', options);
  assert.equal(input.emitExpired, false);
  assert.equal(input.stateKey, boardActorInput('irishjobs', { ...options, enabled: true, intervalMinutes: 60 }).stateKey);
  options.input.county = 'cork';
  assert.notEqual(input.stateKey, boardActorInput('irishjobs', options).stateKey);
  options.input.startUrls = ['https://www.irishjobs.ie/jobs/data-scientist/in-galway'];
  const direct = boardActorInput('irishjobs', options);
  assert.equal(direct.query, undefined);
  assert.equal(direct.county, undefined);
  assert.equal(options.input.query, 'machine learning');
  options.input.incrementalMode = false;
  assert.equal(boardActorInput('irishjobs', options).stateKey, undefined);
});

test('IrishJobs extracts vacancy identity, posting date, location and plain text without treating snippets as a JD', () => {
  const job = normalizeBoardJob('irishjobs', irish, when);
  assert.equal(job.url, 'https://www.irishjobs.ie/job/ml-engineer/example-job107179562');
  assert.equal(job.url, job.sourceUrl);
  assert.equal(job.location, 'Galway, Ireland');
  assert.equal(job.postedAt, '2026-11-13');
  assert.equal(job.jd, 'Build ML systems.\nPython & SQL.');
  for (const override of [
    { changeType: 'EXPIRED' }, { validThrough: '2026-11-16' }, { canonicalUrl: irish.sourceUrl },
    { canonicalUrl: 'https://irishjobs.ie.attacker.invalid/job/slug/company-job107179562' }, { locationDetail: { country: 'GB' } },
  ]) assert.equal(normalizeBoardJob('irishjobs', { ...irish, ...override }, when), null);
  const partial = normalizeBoardJob('irishjobs', { ...irish, textSections: [], textSnippet: 'Search preview', changeType: 'UPDATED' }, when);
  assert.equal(partial.jd, '');
});

test('Indeed maps nested actor fields and verified direct ATS aliases, rejects expired rows and mismatched IDs', () => {
  const job = normalizeBoardJob('indeed', indeed, when);
  assert.equal(job.url, 'https://job-boards.greenhouse.io/example/jobs/123456');
  assert.equal(job.applyUrl, job.url);
  assert.equal(job.sourceUrl, 'https://ie.indeed.com/viewjob?jk=aabbddee11223344');
  assert.equal(job.minimumYears, 3);
  assert.equal(job.postedAt, '2026-11-17');
  assert.equal(job.jd, indeed.description.text);
  assert.equal(job.location, 'Dublin, Ireland');
  for (const override of [
    { id: '0011223344556677' }, { dates: { validThrough: '2026-11-16' } },
    { location: { formatted: 'Dublin', country: 'US' } }, { signals: { isExpired: true } },
  ]) assert.equal(normalizeBoardJob('indeed', { ...indeed, ...override }, when), null);
  const fallback = normalizeBoardJob('indeed', { ...indeed, urls: { external: 'https://example.org/careers' },
    description: {}, snippet: 'search snippet', requirements: { experienceLevel: 'Junior' }, dates: { validThrough: '2026-11-17' } }, when);
  assert.equal(fallback.applyUrl, null);
  assert.equal(fallback.sourceUrl, fallback.url);
  assert.equal(fallback.seniorityLevel, 'Junior');
  assert.equal(fallback.jd, '');
});

test('both board adapters reserve and settle the configured Apify ceiling and report the received dataset length', async () => {
  for (const [source, row, actor] of [['irishjobs', irish, 'blackfalcondata/irishjobs-scraper'], ['indeed', indeed, 'kaix/indeed-scraper']]) {
    const calls = [];
    const state = { reserveApify(monthly, perRun) { calls.push([monthly, perRun]); return 'reserved'; },
      settleApify(ticket, cost) { calls.push([ticket, cost]); } };
    const settings = { monthlyCapUsd: 2, perRunCapUsd: 0.05 };
    const run = { source, options: jobSourceDefaults[source], state, settings, token: 'test', now: () => Date.parse(when),
      runActor: async (id, input, opts) => {
        assert.equal(id, actor);
        assert.equal(opts.maxChargeUsd, 0.05);
        assert.equal(input.maxResults || input.maxItems, 20);
        return { items: [row, {}], costUsd: 0.011 };
      } };
    const { jobs, fetched, invalid } = await collectBoardJobs(run);
    assert.equal(fetched, 2);
    assert.equal(invalid, 1);
    assert.equal(jobs[0].source, source);
    assert.deepEqual(calls, [[2, 0.05], ['reserved', 0.011]]);
    await assert.rejects(collectBoardJobs({ ...run, state: { reserveApify: () => null },
      runActor: () => assert.fail('budget enforcement must precede actor start') }), /monthly cap/);
  }
});
