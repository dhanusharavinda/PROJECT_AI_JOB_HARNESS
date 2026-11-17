import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { makeCareerOps } from '../src/career-ops.mjs';
import { loadConfig } from '../src/config.mjs';
import { makeTelegram } from '../src/telegram.mjs';
import { prepareProjectBank, projectDigest } from '../src/project-selection.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const careerOps = process.env.CAREER_OPS_TEST_ROOT ?? join(project, 'private', 'career-ops');
const upstreamPresent = existsSync(join(careerOps, 'node_modules', 'js-yaml'));

async function fixture(t) {
  const dataRoot = await mkdtemp(join(tmpdir(), 'career-ops-adapter-'));
  t.after(() => rm(dataRoot, { recursive: true, force: true }));
  await mkdir(join(dataRoot, 'data'), { recursive: true });
  await mkdir(join(dataRoot, 'config'), { recursive: true });
  await mkdir(join(dataRoot, 'modes'), { recursive: true });
  return {
    careerOps,
    dataRoot,
    fastPortals: join(project, 'config', 'ireland-watchlist.yml'),
    minScore: 4,
    modelTimeoutMinutes: 5,
  };
}

const direct = 'https://job-boards.greenhouse.io/career-ops-test/jobs/876543';
const alert = 'https://www.linkedin.com/jobs/view/1234567890';
const candidate = {
  url: direct,
  title: 'Applied AI Engineer',
  company: 'Career Ops Test',
  location: 'Dublin, Ireland',
};
const scanBody = (url = direct) => `# Pipeline\n## Pending\n\n- [ ] ${url} | Career Ops Test | Applied AI Engineer | Dublin, Ireland | posted: 2026-11-13\n\n## Processed\n`;
const done = (stdout = '', stderr = '', code = 0) => ({ code, stdout, stderr });

test('board-only evaluation uses a recent attributed description and checks stale listings live', { skip: !upstreamPresent }, async t => {
  const config = await fixture(t);
  await Promise.all([writeFile(join(config.dataRoot, 'cv.md'), 'Fixture candidate'),
    writeFile(join(config.dataRoot, 'config', 'profile.yml'), 'location: Galway')]);
  const calls = [];
  const adapter = makeCareerOps(config, async (_bin, args) => {
    calls.push(basename(args[0]));
    assert.equal(calls.at(-1), 'fetch-jd.mjs');
    return done('', '', 3);
  });
  for (const [source, url] of [['indeed', 'https://ie.indeed.com/viewjob?jk=aaaaaaaa11111111'], ['irishjobs', 'https://www.irishjobs.ie/job/1234']]) {
    const job = { ...candidate, source, url, sourceUrl: url, jd: 'Responsibilities: Build and maintain machine learning models. '.repeat(16),
      capturedAt: new Date().toISOString() };
    const prior = calls.length;
    const result = await adapter.prepare(job, { beforeEvaluate: () => false });
    assert.equal(result.reason, 'Duplicate employer posting.');
    assert.equal(calls.length, prior);
    const stale = await adapter.prepare({ ...job, capturedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    assert.equal(stale.status, 'skip');
    assert.match(stale.reason, /closed/);
    assert.equal(calls.length, prior + 1);
  }
});

test('retains good results from a partial scan and uses the configured fast watchlist', { skip: !upstreamPresent }, async (t) => {
  const config = await fixture(t);
  const adapter = makeCareerOps(config, async (_bin, args, options) => {
    assert.deepEqual(args.slice(-1), ['--json']);
    assert.equal(basename(args[0]), 'scan.mjs');
    assert.equal(options.env.CAREER_OPS_PORTALS, config.fastPortals);
    assert.equal(options.env.CAREER_OPS_HTTP_CACHE_TTL_MS, '0');
    await writeFile(join(config.dataRoot, 'data', 'pipeline.md'), scanBody());
    return done(JSON.stringify({ added_urls: [direct], errors: [{ company: 'Failed Board' }] }), '', 2);
  });
  const result = await adapter.scan({ broad: false });
  assert.deepEqual(result, { urls: [direct], problems: ['Employer board check failed: Failed Board.'] });
  assert.deepEqual(await adapter.readPending(), [{ ...candidate, postedAt: '2026-11-13' }]);
});

test('reads past alert imports, never evaluates an ambiguous employer match, and checks a unique alias before inference', { skip: !upstreamPresent }, async (t) => {
  const config = await fixture(t);
  const inbox = join(config.dataRoot, 'data', 'pipeline.md');
  await Promise.all([
    writeFile(join(config.dataRoot, 'cv.md'), 'Fixture candidate'),
    writeFile(join(config.dataRoot, 'config', 'profile.yml'), 'candidate: {full_name: Fixture Candidate}'),
    writeFile(inbox, scanBody()),
  ]);
  const calls = [];
  const adapter = makeCareerOps(config, async (_bin, args) => {
    const file = basename(args[0]);
    calls.push(file);
    if (file === 'linkedin-watch.mjs') {
      await writeFile(inbox, scanBody().replace('## Processed', `- [ ] ${alert} | Career Ops Test | Applied AI Engineer | Dublin, Ireland\n\n## Processed`));
      return done(JSON.stringify({ added: 1, skipped: [], unreadable: [] }));
    }
    assert.notEqual(args.at(-1), alert);
    if (file === 'fetch-jd.mjs') return done('Verified employer job description. '.repeat(25));
    if (file === 'check-liveness.mjs') return done('Results: 1 active  0 expired  0 uncertain');
    assert.fail('Duplicate must not invoke Codex');
  });
  assert.deepEqual(await adapter.importAlerts(), { urls: [alert], problems: [] });
  const alias = { ...candidate, url: alert };
  const skipped = await adapter.prepare(alias, { beforeEvaluate: async (url) => {
    assert.equal(url, direct);
    return false;
  } });
  assert.deepEqual(skipped, { status: 'skip', reason: 'Duplicate employer posting.', url: direct });
  assert.deepEqual(calls, ['linkedin-watch.mjs', 'fetch-jd.mjs', 'check-liveness.mjs']);
  const first = await readFile(inbox, 'utf8');
  await writeFile(inbox, first.replace('## Processed', `- [ ] ${direct}9 | Career Ops Test | Applied AI Engineer | Dublin, Ireland\n\n## Processed`));
  const review = await adapter.prepare(alias, {});
  assert.equal(review.status, 'review');
  assert.match(review.reason, /No unique Irish employer posting/);
  assert.equal(calls.length, 3);
});

test('browser fallback refuses an unrelated or templated page', { skip: !upstreamPresent }, async (t) => {
  const config = await fixture(t);
  await Promise.all([
    writeFile(join(config.dataRoot, 'cv.md'), 'Fixture candidate'),
    writeFile(join(config.dataRoot, 'config', 'profile.yml'), 'candidate: {full_name: Fixture Candidate}'),
  ]);
  const adapter = makeCareerOps(config, async (_bin, args) => {
    if (basename(args[0]) === 'fetch-jd.mjs') return done('', '', 1);
    if (basename(args[0]) === 'browser-extract.mjs') return done(JSON.stringify({
      url: 'https://job-boards.greenhouse.io/career-ops-test',
      text: 'This page contains career listings and benefits. '.repeat(20),
    }));
    assert.fail('An unrelated posting must not reach liveness or Codex');
  });
  const review = await adapter.prepare(candidate, {});
  assert.equal(review.status, 'review');
  assert.match(review.reason, /attribute/);
});

test('a retry reuses the same merged evaluation without rerunning the model', { skip: !upstreamPresent }, async (t) => {
  const config = await fixture(t);
  await Promise.all([
    writeFile(join(config.dataRoot, 'cv.md'), 'Fixture candidate'),
    writeFile(join(config.dataRoot, 'config', 'profile.yml'), 'candidate: {full_name: Fixture Candidate}'),
    writeFile(join(config.dataRoot, 'data', 'pipeline.md'), scanBody()),
  ]);
  let modelCalls = 0;
  const adapter = makeCareerOps(config, async (_bin, args) => {
    if (basename(args[0]) === 'fetch-jd.mjs') return done('Verified employer job description. '.repeat(25));
    if (basename(args[0]) === 'check-liveness.mjs') return done('Results: 1 active  0 expired  0 uncertain');
    modelCalls++;
    const file = args[args.indexOf('--output-last-message') + 1];
    await writeFile(file, `<<report-md>>
# Evaluation: Career Ops Test - Applied AI Engineer

- **URL:** [Employer posting](${direct})
**Score:** 4.4/5
**Decision:** Apply

## Machine Summary

\`\`\`yaml
company: Career Ops Test
role: Applied AI Engineer
score: 4.4
legitimacy_tier: High Confidence
final_decision: Apply
posting_location: Dublin, Ireland
\`\`\`
<</report-md>>
VERDICT: 4.4/5 - Apply
`);
    return done();
  });
  const temporaryFailure = () => { throw new Error('retry sentinel'); };
  await assert.rejects(adapter.prepare(candidate, { onMatch: temporaryFailure }), /retry sentinel/);
  await assert.rejects(adapter.prepare(candidate, { onMatch: temporaryFailure }), /retry sentinel/);
  assert.equal(modelCalls, 1);
  const tracker = await readFile(join(config.dataRoot, 'data', 'applications.md'), 'utf8');
  assert.equal(tracker.split('\n').filter((line) => line.includes(direct)).length, 1);
});

const syntheticCv = `# Candidate Example

Dublin, Ireland | candidate@example.org

## Professional Summary

Applied AI Engineer in Dublin. Builds retrieval-augmented generation services and evaluation tools with Python, FastAPI and PostgreSQL.

## Work Experience

### Example Works -- Dublin, Ireland

**Applied AI Engineer**
Jan 2024 - Present

- Built and maintained an internal RAG knowledge assistant in Python and FastAPI.
- Implemented retrieval, document chunking, evaluation fixtures and failure tracing for the internal assistant.
- Deployed and operated the internal service using Docker and PostgreSQL.
- Wrote technical documentation for teammates and paired with stakeholders to define acceptable response behavior.

## Technical Skills

Python, FastAPI, PostgreSQL, Docker, retrieval-augmented generation, embeddings, evaluation, Git
`;

const syntheticJd = `Applied AI Engineer

Career Ops Test in Dublin, Ireland is hiring an Applied AI Engineer for a hybrid role based in Dublin.

Responsibilities

Build, maintain and evaluate a retrieval-augmented generation assistant. Develop Python and FastAPI services and use PostgreSQL for data storage. Run Docker-based deployments. Develop evaluation fixtures and track errors across retrieval, document chunking and generation. Partner with collaborators to define acceptance criteria and maintain documentation for the application.

Requirements

Experience in Python, FastAPI and PostgreSQL. Practical exposure to retrieval-augmented generation, embeddings and evaluation. Experience maintaining a Docker deployment and writing technical documentation. This role does not require relocation. Applicants can work from Dublin, Ireland.
`;

function realCommand(executable, args, options) {
  return new Promise((resolveCommand, reject) => {
    const subprocess = spawn(executable, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => subprocess.kill(), options.timeout);
    subprocess.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    subprocess.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    subprocess.on('error', reject);
    subprocess.stdin.on('error', (error) => { if (error.code !== 'EPIPE') reject(error); });
    subprocess.on('close', (code) => {
      clearTimeout(timer);
      resolveCommand({ code, stdout, stderr });
    });
    subprocess.stdin.end(options.input ?? '');
  });
}

test('live Codex to Career Ops tracker and real PDF using synthetic facts', {
  skip: !upstreamPresent || (process.env.CAREER_OPS_LIVE_SMOKE !== '1' && process.env.CAREER_OPS_SMOKE_TELEGRAM !== '1'),
  timeout: 11 * 60_000,
}, async (t) => {
  const config = await fixture(t);
  const liveConfig = loadConfig();
  if (liveConfig.codex) config.codex = liveConfig.codex;
  const liveJd = syntheticJd + '\nThe product domain is healthcare. Build clinical document retrieval and evaluate search quality against reviewed clinical questions.\n';
  const bank = prepareProjectBank([
    { name: 'Clinical retrieval evaluation', domain: 'Healthcare', tech: 'Python, FastAPI, PostgreSQL',
      description: 'Built a clinical document retrieval prototype and evaluated retrieval against 24 synthetic clinical questions.',
      evidence: 'A reproducible local evaluation fixture covers retrieval quality on synthetic clinical documents.' },
    { name: 'Transaction review dashboard', domain: 'Fintech', tech: 'Python, PostgreSQL',
      description: 'Built a transaction review dashboard with 12 synthetic transaction fixtures.',
      evidence: 'A local repository includes synthetic transaction data and reproducible dashboard checks.' },
  ], 1);
  await mkdir(join(config.dataRoot, '.harness'), { recursive: true });
  await Promise.all([
    writeFile(join(config.dataRoot, 'cv.md'), syntheticCv),
    writeFile(join(config.dataRoot, 'config', 'cv-facts.json'), '{}\n'),
    writeFile(join(config.dataRoot, 'config', 'profile.yml'), `candidate:
  full_name: Candidate Example
  location: Dublin, Ireland
location:
  authorized_in: [IE]
  needs_sponsorship: false
cv:
  page_format: a4
  output_format: pdf
language:
  output: en
`),
    writeFile(join(config.dataRoot, 'data', 'pipeline.md'), scanBody()),
    writeFile(join(config.dataRoot, 'modes', '_profile.md'), 'Target: Applied AI Engineer roles in Dublin building RAG, evaluations and reliable API services.'),
    writeFile(join(config.dataRoot, '.harness', 'project-bank.txt'), bank.text),
    writeFile(join(config.dataRoot, '.harness', 'project-bank-settings.json'), JSON.stringify(bank.settings)),
  ]);
  const calls = [];
  const adapter = makeCareerOps(config, async (executable, args, options) => {
    const file = basename(args[0]);
    if (file === 'fetch-jd.mjs') return done(liveJd);
    if (file === 'check-liveness.mjs') return done('Results: 1 active  0 expired  0 uncertain');
    const output = await realCommand(executable, args, options);
    calls.push(file);
    if (output.code !== 0 && process.env.CAREER_OPS_SMOKE_DEBUG === '1') {
      t.diagnostic(`${file}: ${output.stderr.slice(-4_000)}`);
    }
    return output;
  });
  const result = await adapter.prepare(candidate, { onMatch: async (match) => {
    assert.equal(match.url, direct);
    assert.ok(match.score >= config.minScore);
    t.diagnostic(`Matched ${match.score}/5 before PDF`);
    assert.ok(!calls.includes('generate-pdf.mjs'));
  } });
  assert.equal(result.status, 'ready', JSON.stringify(result));
  assert.equal(result.url, direct);
  assert.equal((await readFile(result.pdf)).subarray(0, 5).toString(), '%PDF-');
  const tracker = await readFile(join(config.dataRoot, 'data', 'applications.md'), 'utf8');
  assert.ok(tracker.includes(direct));
  assert.ok(tracker.includes('✅'));
  assert.ok(calls.includes('generate-pdf.mjs'));
  assert.ok(calls.includes('mark-pdf-ready.mjs'));
  const receiptName = (await readdir(join(config.dataRoot, '.harness'))).find(name => /^report-projects-used-\d+\.json$/.test(name));
  assert.ok(receiptName, 'The successful PDF must have an actual project selection receipt.');
  const receiptFile = join(config.dataRoot, '.harness', receiptName);
  const receipt = JSON.parse(await readFile(receiptFile, 'utf8'));
  assert.equal(receipt.mode, 'auto');
  assert.equal(receipt.provider, 'codex');
  assert.equal(receipt.projects.length, 1);
  assert.equal(receipt.projects[0].name, 'Clinical retrieval evaluation');
  assert.ok(liveJd.includes(receipt.projects[0].jdQuote));
  assert.equal(receipt.pdfDigest, projectDigest(await readFile(result.pdf)));
  assert.ok((await readFile(result.pdf.replace(/\.pdf$/i, '.html'), 'utf8')).includes(bank.entries[0].description));
  t.diagnostic(`Selected ${receipt.projects[0].name}. Reason: ${receipt.projects[0].reason}`);
  t.diagnostic(`Exact JD quote: ${receipt.projects[0].jdQuote}`);
  t.diagnostic(`Exact approved-project quote: ${receipt.projects[0].projectQuote}`);
  const artifactDir = process.env.CAREER_OPS_SMOKE_ARTIFACT_DIR;
  if (artifactDir) {
    await mkdir(artifactDir, { recursive: true });
    await Promise.all([
      copyFile(result.pdf, join(artifactDir, 'synthetic-healthcare-cv.pdf')),
      copyFile(result.pdf.replace(/\.pdf$/i, '.html'), join(artifactDir, 'synthetic-healthcare-cv.html')),
      copyFile(receiptFile, join(artifactDir, 'project-selection-receipt.json')),
    ]);
    t.diagnostic(`Preserved fictional PDF and selection receipt in ${artifactDir}`);
  }
  if (process.env.CAREER_OPS_SMOKE_TELEGRAM === '1') {
    const telegram = makeTelegram(liveConfig);
    await telegram.check();
    await telegram.sendText('Career Ops test. This alert uses a fictional job and candidate.');
    await telegram.sendPdf(result.pdf, 'Career Ops test PDF. Fictional candidate and job.');
    t.diagnostic('Synthetic text and PDF acknowledged by the configured private Telegram destination.');
  }
});
