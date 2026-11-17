import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { openState } from '../src/state.mjs';
import { queueDiscoveryEvaluations, processDiscoveryEvaluations } from '../src/discovery-evaluations.mjs';
import { jobSourceDefaults, validateJobSourceSettings } from '../src/job-source-settings.mjs';

test('evaluation queue deduplicates, meters retries and persists the source run across restarts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'job-eval-queue-'));
  const url = 'https://job-boards.greenhouse.io/example/jobs/123';
  const job = { url, company: 'Example', title: 'ML Engineer', location: 'Galway, Ireland' };
  let state = openState(dir);
  state.add(job);
  queueDiscoveryEvaluations({ state, urls: [url, url + '?gh_src=mail'], runStartedAt: 'run-1' });
  queueDiscoveryEvaluations({ state, urls: [url], runStartedAt: 'run-2' });
  state.close(); state = openState(dir); t.after(async () => { state.close(); await rm(dir, { recursive: true, force: true }); });
  let time = Date.now(), attempts = 0;
  const careerOps = { readPending: async () => [job], prepare: async (input, hooks) => {
    assert.equal(input.url, url); assert.equal(hooks.scoreOnly, true); assert.equal(hooks.onMatch, undefined);
    hooks.usage.started(); attempts++;
    if (attempts === 1) throw new Error('temporary failure');
    hooks.usage.measured({input: 150, output: 20, cached: 40});
    return {status: 'evaluated', score: 3.4};
  }};
  const run = () => processDiscoveryEvaluations({state, config: {}, now: () => time, careerOps, recover: false, limit: 5});
  assert.equal((await run()).processed, 1); assert.equal((await run()).processed, 0);
  time += 60_001;
  assert.equal((await run()).processed, 1); assert.equal((await run()).processed, 0);
  const reader = new DatabaseSync(join(dir, 'state.sqlite'), {readOnly:true});
  try {
    const row = reader.prepare('SELECT * FROM discovery_evaluations').get();
    assert.equal(row.run_started_at, 'run-1'); assert.equal(row.status, 'evaluated'); assert.equal(row.score, 3.4);
    assert.equal(row.model_calls, 2); assert.equal(row.unknown_usage, 1); assert.equal(row.input_tokens, 150);
    assert.equal(row.output_tokens, 20); assert.equal(row.cached_tokens, 40); assert.equal(attempts, 2);
  } finally { reader.close(); }
});

test('persisted source options reject unknown actor fields and incompatible location settings', () => {
  const value = structuredClone(jobSourceDefaults);
  assert.deepEqual(validateJobSourceSettings(value), value);
  value.fantastic.input.proxyConfiguration = {};
  assert.equal(validateJobSourceSettings(value), null);
  delete value.fantastic.input.proxyConfiguration;
  value.fantastic.input.hasNoLocation = true;
  assert.equal(validateJobSourceSettings(value), null);
  delete value.fantastic.input.locationSearch;
  assert.ok(validateJobSourceSettings(value));
  value.fantastic.input.aiExperienceLevelFilter = ['junior'];
  assert.equal(validateJobSourceSettings(value), null);
});

test('broad ATS upgrades preserve old scheduler choices and enforce the native directory list', () => {
  const old = structuredClone(jobSourceDefaults);
  delete old.broad;
  old.employer.enabled = false;
  const migrated = validateJobSourceSettings(old);
  assert.equal(migrated.broad.enabled, false);
  assert.equal(migrated.broad.scheduled, false);
  assert.equal(migrated.broad.maxMinutes, null);
  old.employer.enabled = true;
  assert.equal(validateJobSourceSettings(old).broad.scheduled, true);
  const invalid = { ...migrated, broad: { ...migrated.broad, platforms: ['not-an-ats'] } };
  assert.equal(validateJobSourceSettings(invalid), null);
  invalid.broad.platforms = ['greenhouse', 'workday'];
  assert.deepEqual(validateJobSourceSettings(invalid).broad.platforms, invalid.broad.platforms);
});
