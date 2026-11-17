import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { canonicalJobUrl, jobIdentity, openState } from '../src/state.mjs';
import { runTick } from '../src/worker.mjs';
import { boardVacancyKey } from '../src/job-identity.mjs';
import { jobSourceDefaults } from '../src/job-source-settings.mjs';
import { writeApifyToken } from '../src/linkedin-settings.mjs';

const job = { url: 'https://job-boards.greenhouse.io/example/jobs/456', company: 'Example', title: 'AI Engineer', location: 'Dublin' };
const none = { urls: [], problems: [] };

async function makeFixture(t) {
  const dataRoot = await mkdtemp(join(tmpdir(), 'career-harness-'));
  const state = openState(dataRoot);
  t.after(async () => { state.close(); await rm(dataRoot, { recursive: true, force: true }); });
  const config = { dataRoot, careerOps: join(process.cwd(), 'private', 'career-ops'), broadEveryMinutes: 360, jobsPerTick: 2, maxAttempts: 4 };
  const out = join(dataRoot, 'output');
  await mkdir(out);
  const pdf = join(out, 'test.pdf');
  await writeFile(pdf, '%PDF-1.4');
  const careerOps = { readPending: async () => [], importAlerts: async () => none, collectJobs: async () => ({ jobs: [], problems: [] }) };
  return { state, config, careerOps, pdf };
}

test('URL identities ignore marketing parameters and normalize LinkedIn jobs', () => {
  assert.equal(canonicalJobUrl('https://ats.example.org/careers/#/jobs/abc'), 'https://ats.example.org/careers#/jobs/abc');
  assert.notEqual(jobIdentity('https://ats.example.org/#/job/101'), jobIdentity('https://ats.example.org/#/job/102'));
  assert.equal(canonicalJobUrl('https://boards.greenhouse.io/example/jobs/456?gh_src=abc#desc'), job.url);
  assert.equal(canonicalJobUrl('https://ie.linkedin.com/jobs/view/applied-ai-engineer-123/?trk=email'), 'https://www.linkedin.com/jobs/view/123');
  assert.equal(canonicalJobUrl('https://user:password@example.com/jobs/1'), null);
  assert.equal(jobIdentity('https://example.org/jobs?gh_jid=456'), jobIdentity(job.url));
  const indeed = '1111aaaa1111bbbb';
  assert.equal(boardVacancyKey('https://www.indeed.com/jobs?vjk=' + indeed.toUpperCase()), boardVacancyKey('https://ie.indeed.com/viewjob?jk=' + indeed));
  assert.equal(boardVacancyKey('https://indeed.com.example.org/viewjob?jk=' + indeed), null);
  assert.equal(boardVacancyKey('https://www.irishjobs.ie/job/engineer/demo-job432'), boardVacancyKey('https://irishjobs.ie/job/432'));
  assert.equal(boardVacancyKey('https://irishjobs.ie/jobs?title=432'), null);
  assert.equal(boardVacancyKey('https://irishjobs.ie.example.org/job/432'), null);
});

test('paid board schedules require both switches and use their own due time, including failed attempts', async t => {
  const f = await makeFixture(t);
  writeApifyToken(f.config.dataRoot, 'apify_api_abcdefghijklmnop');
  const settings = structuredClone(jobSourceDefaults);
  settings.employer.enabled = false;
  settings.broad.scheduled = false;
  settings.irishjobs = { ...settings.irishjobs, enabled: true, scheduled: true, intervalMinutes: 60 };
  settings.indeed = { ...settings.indeed, enabled: true, scheduled: false, intervalMinutes: 30 };
  const save = () => writeFile(join(f.config.dataRoot, '.harness', 'job-sources.json'), JSON.stringify(settings));
  await save();
  let time = Date.now();
  const calls = [];
  const args = { ...f, now: () => time, scheduled: true, collectBoard: async ({ source }) => {
    calls.push(source);
    if (source === 'irishjobs') throw new Error('Example timed-out actor');
    return { jobs: [], fetched: 0, invalid: 0 };
  } };
  await runTick({ ...args, scanOnly: true });
  assert.deepEqual(calls, []);
  const first = await runTick(args);
  assert.deepEqual(calls, ['irishjobs']);
  assert.deepEqual(first.problems, ['Example timed-out actor']);
  settings.indeed.scheduled = true;
  settings.indeed.enabled = false;
  await save();
  await runTick(args);
  assert.deepEqual(calls, ['irishjobs']);
  settings.indeed.enabled = true;
  await save();
  await runTick(args);
  time += 30 * 60_000;
  await runTick(args);
  assert.deepEqual(calls, ['irishjobs', 'indeed', 'indeed']);
  time += 30 * 60_000;
  await runTick(args);
  assert.deepEqual(calls, ['irishjobs', 'indeed', 'indeed', 'irishjobs', 'indeed']);
});

test('older URL-only moderation decisions apply to new board aliases and remain reversible', async t => {
  const f = await makeFixture(t);
  const old = 'https://www.indeed.com/viewjob?jk=ABCDEFABCDEF1111&from=saved';
  const next = 'https://ie.indeed.com/viewjob?jk=abcdefabcdef1111';
  f.state.setJobDecision({ url: old }, 'rejected', true);
  const db = new DatabaseSync(join(f.config.dataRoot, 'state.sqlite'));
  try { db.prepare('DELETE FROM listing_decision_keys WHERE url=?').run(boardVacancyKey(old)); }
  finally { db.close(); }
  assert.equal(f.state.isJobBlocked({ url: next }), true);
  assert.equal(f.state.isJobBlocked({ url: next.replace('1111', '2222') }), false);
  f.state.setJobDecision({ url: next }, 'rejected', false);
  assert.equal(f.state.isJobBlocked({ url: old }), false);
});

test('old discovery is visible but silent and a later alias alerts once', async t => {
  const f = await makeFixture(t);
  f.careerOps.readPending = async () => [job];
  f.careerOps.collectJobs = async () => ({ jobs: [], problems: [] });
  const order = [];
  const telegram = { sendText: async message => order.push(message), sendPdf: async () => order.push('pdf') };
  assert.equal((await runTick({ ...f, telegram, scanOnly: true })).baseline, 1);
  assert.equal(f.state.recent()[0].status, 'baseline');
  const alias = 'https://www.linkedin.com/jobs/view/654';
  f.careerOps.importAlerts = async () => ({ urls: [alias], problems: [] });
  f.careerOps.prepare = async (_, { beforeEvaluate, onMatch }) => {
    assert(beforeEvaluate(job.url));
    await onMatch({ ...job, score: 4.2, reason: 'Documented fit' });
    assert.equal(order.length, 1);
    return { ...job, status: 'ready', score: 4.2, pdf: f.pdf };
  };
  const first = await runTick({ ...f, telegram });
  assert.equal(first.delivered, 1);
  assert.match(order[0], /https:\/\/job-boards\.greenhouse\.io/);
  assert.equal(order[1], 'pdf');
  await runTick({ ...f, telegram });
  assert.equal(order.length, 2);
});

test('a transient PDF send retries without rescoring or repeating the link', async t => {
  const f = await makeFixture(t);
  f.state.enqueue(job);
  let prepares = 0;
  let text = 0;
  let sends = 0;
  let clock = Date.now();
  f.careerOps.prepare = async (_, { beforeEvaluate, onMatch }) => {
    prepares++;
    assert(beforeEvaluate(job.url));
    await onMatch({ score: 4.5 });
    return { status: 'ready', pdf: f.pdf, score: 4.5 };
  };
  const telegram = {
    sendText: async () => { text++; },
    sendPdf: async () => { if (++sends === 1) throw Error('Temporary failure'); }
  };
  const now = () => clock;
  await runTick({ ...f, telegram, now });
  assert.equal(f.state.recent()[0].status, 'delivery');
  clock += 5 * 60_000;
  await runTick({ ...f, telegram, now });
  assert.equal(f.state.recent()[0].status, 'sent');
  assert.deepEqual([prepares, text, sends], [1, 1, 2]);
});

test('one tick lock excludes overlapping processes and a blocked fit stays queued for manual review', async t => {
  const f = await makeFixture(t);
  assert(f.state.acquire('tick'));
  const telegram = { sendText: async () => assert.fail('No message expected'), sendPdf: async () => assert.fail('No PDF expected') };
  assert.equal((await runTick({ ...f, telegram })).busy, true);
  f.state.release('tick');
  f.state.enqueue(job);
  f.careerOps.prepare = async () => ({ status: 'review', reason: 'Employer URL unresolved' });
  assert.equal((await runTick({ ...f, telegram })).review, 1);
  assert.equal(f.state.recent()[0].status, 'review');
});
