import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseEmployerScan, parsePortalChecks, parseLinkedinReceipt, readSourceHealth } from '../overlay/web/lib/source-health.mjs';

const now = Date.parse('2026-11-16T20:30:00Z');

test('scan counts follow headers and preserve genuine zero and unknown values', () => {
  const result = parseEmployerScan('timestamp\tstatus\tnew_added\terrors\tfound\tfiltered_title\tfiltered_location\tdupes\n2026-11-16T20:07:35Z\tcompleted\t0\t0\t2581\t2522\t47\t12', now);
  assert.equal(result.state, 'available');
  assert.equal(result.counts.new_added, 0);
  assert.equal(result.counts.found, 2581);
  assert.equal(result.counts.filtered_title, 2522);
  assert.equal(result.counts.companies, null);
  assert.equal(result.stale, false);
  assert.equal(parseEmployerScan('garbled', now).state, 'unavailable');
});

test('latest checks never blend historical successes into a new failed batch', () => {
  const result = parsePortalChecks('timestamp\tcompany\tstatus\n2026-11-15T08:00:00Z\tOld Company\treachable\n2026-11-16T20:00:00Z\tCurrent Company\terror: secret-token\n2026-11-16T20:00:00Z\tOther Company\treachable', now);
  assert.equal(result.total, 2);
  assert.equal(result.reachable, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.sources[0].status, 'failed');
  assert.doesNotMatch(JSON.stringify(result), /secret-token|Old Company/);
  assert.equal(parsePortalChecks('timestamp\tcompany\tstatus', now).state, 'missing');
});

test('LinkedIn receipt exposes only known fields, counts and safe recovery copy', () => {
  const result = parseLinkedinReceipt(JSON.stringify({ startedAt: '2026-11-16T20:00:00Z', finishedAt: '2026-11-16T20:01:00Z',
    jobs: { due: true, attempted: false, completed: false, fetched: 0, admitted: 0, token: 'secret-key' },
    posts: { due: false, attempted: false, completed: false, fetched: 0, added: 0, accepted: 0, review: 0, rejected: 0 },
    warnings: ['https://private.example?token=secret-key failed'], token: 'secret-key' }), now);
  assert.equal(result.jobs.attempted, false);
  assert.equal(result.jobs.completed, false);
  assert.equal(result.warningCount, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret-key|private\.example/);
  assert.equal(parseLinkedinReceipt('{}', now).state, 'unavailable');
});

test('missing receipts stay unknown and old receipts are marked stale', async () => {
  const root = await mkdtemp(join(tmpdir(), 'source-health-'));
  try {
    const missing = await readSourceHealth(root, now);
    assert.equal(missing.employers.state, 'missing');
    assert.equal(missing.linkedin.state, 'missing');
    await mkdir(join(root, 'data'));
    await writeFile(join(root, 'data', 'scan-runs.tsv'), 'timestamp\tstatus\tfound\tnew_added\terrors\n2026-11-14T20:00:00Z\tfailed\t0\t0\t1');
    const result = await readSourceHealth(root, now);
    assert.equal(result.employers.status, 'incomplete');
    assert.equal(result.employers.stale, true);
    assert.equal(result.checks.state, 'missing');
  } finally { await rm(root, { recursive: true, force: true }); }
});
