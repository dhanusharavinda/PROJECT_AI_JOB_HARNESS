import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadConfig, root } from '../src/config.mjs';
import { openState } from '../src/state.mjs';
import { makeTelegram } from '../src/telegram.mjs';
import { runTick } from '../src/worker.mjs';
import { installDashboardOverlay } from '../src/install-dashboard-overlay.mjs';
import { ensureDashboardDependencies } from '../src/dashboard-dependencies.mjs';
import { providerSettings } from '../src/model-provider.mjs';
import { readJobSettings } from '../src/job-settings.mjs';
import { scanLinkedinSources, researchLinkedinJob, reclassifyLinkedinPosts } from '../src/linkedin-discovery.mjs';
import { runJobPipeline } from '../src/job-pipeline.mjs';
import { processDiscoveryEvaluations } from '../src/discovery-evaluations.mjs';

const [command = 'help', argument] = process.argv.slice(2);

async function main() {
  if (command === 'help') {
    console.log('Usage: node scripts/run.mjs doctor | ui [--build] | status | enqueue <URL> | tick [--scan-only] | cloud-tick | job-pipeline | linkedin-once | linkedin-posts-once | linkedin-due | linkedin-filter | linkedin-research <company|poster> <job URL> <company name> | gmail-once | eventbrite-once | test-telegram');
    return;
  }

  const config = loadConfig();
  if (command === 'ui') {
    const dependencyChanged = await ensureDashboardDependencies(config.careerOps);
    const tailoring = providerSettings(config);
    const web = join(config.careerOps, 'web');
    const marker = join(web, '.next', 'career-ops-harness-overlay');
    const installed = join(config.careerOps, '.harness-dashboard-overlay.json');
    const options = {
      cwd: web,
      env: { ...process.env, CAREER_OPS_ROOT: config.dataRoot, CAREER_OPS_PORTALS: config.fastPortals,
        CAREER_OPS_PROFILE: join(config.dataRoot, 'config', 'profile.yml'),
        CAREER_OPS_HERMES_EVENTS_DIR: dirname(config.eventsInbox), CAREER_OPS_WEB_ALLOWED_HOSTS: '',
        CAREER_OPS_HARNESS_ROOT: root,
        CAREER_OPS_HARNESS_STATE_DIR: config.stateDir,
        CAREER_OPS_HARNESS_MIN_SCORE: String(config.minScore),
        CAREER_OPS_HARNESS_PROVIDER_DEFAULTS: JSON.stringify(tailoring) },
      stdio: 'inherit'
    };
    const changed = await installDashboardOverlay(config.careerOps);
    const manifest = readFileSync(installed, 'utf8');
    const nextVersion = JSON.parse(readFileSync(join(web, 'node_modules', 'next', 'package.json'), 'utf8')).version;
    const buildFingerprint = `${manifest}\nnext:${nextVersion}`;
    if (dependencyChanged || changed || !existsSync(join(web, '.next', 'BUILD_ID')) || !existsSync(marker) || readFileSync(marker, 'utf8') !== buildFingerprint) {
      const build = spawnSync(process.execPath, [join(web, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build'], options);
      if (build.error || build.status !== 0) throw build.error ?? new Error('Career Ops dashboard build failed');
      writeFileSync(marker, buildFingerprint);
    }
    if (argument === '--build') return;
    const child = spawn(process.execPath, ['server.mjs', 'start', '-p', String(config.dashboardPort)], options);
    // The dashboard owns this timer only while its server is alive. Each subprocess
    // works on one durable row and exits so restarts can recover interrupted work.
    let evaluator;
    const checkEvaluations = () => {
      if (child.exitCode !== null || evaluator) return;
      evaluator = spawn(process.execPath, [join(root, 'scripts/run.mjs'), 'evaluate-pending', '--one'], {
        cwd: root, env: process.env, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
      });
      evaluator.once('error', error => console.error('Career Ops evaluator: ' + error.message));
      evaluator.once('close', () => { evaluator = undefined; });
    };
    const poll = setInterval(checkEvaluations, 15_000);
    const startup = setTimeout(checkEvaluations, 5_000);
    child.once('exit', () => { clearInterval(poll); clearTimeout(startup); });
    child.on('error', error => { console.error(error.message); process.exitCode = 1; });
    child.on('exit', code => { process.exitCode = code ?? 1; });
    return;
  }

  const telegram = makeTelegram(config);
  const loadGmail = async () => (await import('../src/gmail.mjs')).makeGmail(config);
  if (command === 'doctor') {
    const checks = [];
    for (const [label, location] of [
      ['Career Ops scanner', join(config.careerOps, 'scan.mjs')],
      ['Career Ops dependencies', join(config.careerOps, 'node_modules', 'playwright')],
      ['Career Ops dashboard', join(config.careerOps, 'web', '.next', 'BUILD_ID')],
      ['Career Ops watchlist', config.fastPortals],
      ['Private CV', join(config.dataRoot, 'cv.md')],
      ['Private profile', join(config.dataRoot, 'config', 'profile.yml')]
    ]) checks.push([label, existsSync(location) ? 'ok' : 'missing']);
    const login = spawnSync(config.codex || 'codex', ['login', 'status'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    checks.push(['Codex authentication', login.status === 0 ? 'ok' : 'unavailable']);
    try {
      await telegram.check();
      checks.push(['Hermes private Telegram destination', 'ok']);
    } catch (error) {
      checks.push(['Hermes private Telegram destination', error.message]);
    }
    for (const [label, outcome] of checks) console.log(`${label}: ${outcome}`);
    if (checks.some(([, outcome]) => outcome !== 'ok')) process.exitCode = 1;
    return;
  }

  if (command === 'test-telegram') {
    await telegram.sendText('Career Ops job alerts are connected. This is a delivery test.');
    console.log('Telegram acknowledged the test message.');
    return;
  }

  const state = openState(config.stateDir);
  try {
    if (command === 'evaluate-pending') {
      const { makeCareerOps } = await import('../src/career-ops.mjs');
      const preferences = readJobSettings(config.dataRoot, config.minScore);
      const careerOps = makeCareerOps({ ...config, minScore: preferences.minimumScore, autoCv: false, autoCover: false });
      const result = await processDiscoveryEvaluations({ config, state, careerOps, limit: argument === '--one' ? 1 : config.jobsPerTick });
      if (result.warnings?.length) console.error(result.warnings.join('\n'));
      return;
    }
    if (command === 'job-pipeline') {
      const { makeCareerOps } = await import('../src/career-ops.mjs');
      if (argument && !argument.startsWith('--sources=')) throw new Error('Use --sources with a comma-separated selection of employer, broad, linkedin, fantastic, irishjobs and indeed.');
      const sources = argument?.slice('--sources='.length).split(',');
      console.log(JSON.stringify(await runJobPipeline({ config, state, careerOps: makeCareerOps(config), sources })));
      return;
    }
    if (command === 'linkedin-filter') {
      if (!state.acquire('tick')) {
        console.log(JSON.stringify({ operation: 'filter-saved-posts', blocked: true,
          warnings: [{ code: 'worker_busy', message: 'The worker is busy. Retry the saved-post recheck shortly.' }] }));
        return;
      }
      try { console.log(JSON.stringify(await reclassifyLinkedinPosts({ config }))); }
      finally { state.release('tick'); }
      return;
    }
    if (command === 'linkedin-research') {
      if (!state.acquire('tick')) throw new Error('The worker is busy. Retry this lookup shortly.');
      try {
        const [, , , kind, url, companyName] = process.argv;
        console.log(JSON.stringify(await researchLinkedinJob({ config, state, kind, jobUrl: url, companyName })));
      } finally { state.release('tick'); }
      return;
    }
    if (command === 'linkedin-once' || command === 'linkedin-due' || command === 'linkedin-posts-once') {
      if (!state.acquire('tick')) throw new Error('The worker is already running. Retry after this tick.');
      try { console.log(JSON.stringify(await scanLinkedinSources({ config, state, force: command !== 'linkedin-due',
        ...(command === 'linkedin-posts-once' ? { sources: ['posts'] } : {}) }))); }
      finally { state.release('tick'); }
      return;
    }
    if (command === 'gmail-once' || command === 'eventbrite-once') {
      const eventbrite = command === 'eventbrite-once';
      if (!(eventbrite ? config.gmail.eventbriteEnabled : config.gmail.enabled)) {
        throw new Error('Enable the relevant Gmail source in private/harness.json first');
      }
      if (!state.acquire('tick')) throw new Error('The worker is running. Retry after the current tick');
      try {
        const gmail = await loadGmail();
        const receipt = eventbrite ? await gmail.collectEventbrite() : await gmail.collectAlerts();
        state.set(eventbrite ? 'last_eventbrite_attempt' : 'last_gmail_attempt', Date.now());
        console.log(JSON.stringify(receipt));
        if (receipt.problems.length) process.exitCode = 1;
      } finally {
        state.release('tick');
      }
      return;
    }
    if (command === 'status') {
      const timestamp = key => state.get(key) ? new Date(Number(state.get(key))).toISOString() : null;
      console.log(JSON.stringify({
        lastTick: timestamp('last_tick'),
        lastFastAttempt: timestamp('last_fast_attempt'),
        fastBaseline: timestamp('fast_baseline'),
        broadBaseline: timestamp('broad_baseline'),
        lastBroadAttempt: timestamp('last_broad_attempt'),
        lastGmailAttempt: timestamp('last_gmail_attempt'),
        lastEventbriteAttempt: timestamp('last_eventbrite_attempt'),
        lastLinkedinJobsAttempt: timestamp('last_linkedin_jobs_attempt'),
        lastIrishJobsAttempt: timestamp('last_irishjobs_attempt'),
        lastIndeedAttempt: timestamp('last_indeed_attempt'),
        lastLinkedinPostsAttempt: timestamp('last_linkedin_posts_attempt'),
        apifyBudget: state.apifyBudget(),
        counts: state.count(),
        lastSummary: JSON.parse(state.get('last_summary') ?? 'null'),
        recent: state.recent()
      }, null, 2));
      return;
    }
    if (command === 'enqueue') {
      state.enqueue({ url: argument });
      console.log('Job queued for the next tick.');
      return;
    }
    const cloud = command === 'cloud-tick';
    if ((!cloud && command !== 'tick') || (argument && argument !== '--scan-only')) {
      throw new Error('Unknown command. Run node scripts/run.mjs help');
    }
    for (const path of [join(config.dataRoot, 'cv.md'), join(config.dataRoot, 'config', 'profile.yml')]) {
      if (argument !== '--scan-only' && !readFileSync(path, 'utf8').trim()) throw new Error(`Empty input: ${path}`);
    }
    const { makeCareerOps } = await import('../src/career-ops.mjs');
    let gmail;
    if (argument !== '--scan-only' && (config.gmail.enabled || config.gmail.eventbriteEnabled)) {
      gmail = cloud ? (await import('../src/gmail.mjs')).makeCloudGmail(config) : await loadGmail();
    }
    const settings = readJobSettings(config.dataRoot, config.minScore);
    const workerConfig = { ...config, ...settings, minScore: settings.minimumScore };
    const delivery = cloud && argument !== '--scan-only'
      ? (await import('../src/telegram-cloud.mjs')).cloudTelegram()
      : telegram;
    const summary = await runTick({ config: workerConfig, state, careerOps: makeCareerOps(workerConfig),
      telegram: delivery, gmail, scanOnly: argument === '--scan-only', scheduled: cloud });
    if (argument !== '--scan-only' && !summary.busy) {
      summary.evaluations = await processDiscoveryEvaluations({ config: workerConfig, state,
        careerOps: makeCareerOps({ ...workerConfig, autoCv: false, autoCover: false }), limit: config.jobsPerTick });
    }
    console.log(JSON.stringify(summary));
    if (summary.problems.length || cloud && summary.warnings.some(message => message.includes('Gmail collection failed'))) process.exitCode = 1;
  } finally {
    state.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
