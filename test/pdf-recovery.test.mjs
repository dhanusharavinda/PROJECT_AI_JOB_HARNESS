import assert from 'node:assert/strict';
import test from 'node:test';
import { currentSavedCv, cvStatusApplication, pdfFailureMessage, savedCvSupersedesFailure } from '../overlay/web/lib/harness-pdf-recovery.mjs';

test('pending or failed metadata refresh preserves newer server-rendered disk evidence', () => {
  const oldMissing = { revision: 'before-run', exists: false, modifiedAt: null };
  const oldSaved = { revision: 'before-delete', exists: true, modifiedAt: 300 };
  assert.equal(currentSavedCv(oldMissing, 'after-run')?.exists ?? true, true);
  assert.equal(currentSavedCv(oldSaved, 'after-delete')?.exists ?? false, false);
  assert.equal(currentSavedCv(null, 'initial')?.exists ?? true, true);
  assert.equal(currentSavedCv(oldSaved, 'before-delete'), oldSaved);
});

test('a verified newer saved CV supersedes the old failure notice without changing history', () => {
  const job = { status: 'error', startedAt: 100, endedAt: 200, steps: [{ ts: 200, label: 'Connection error' }] };
  const history = structuredClone(job);
  assert.equal(savedCvSupersedesFailure(job, { exists: true, modifiedAt: 300 }), true);
  assert.deepEqual(job, history);
  assert.equal(savedCvSupersedesFailure(job, { exists: true, modifiedAt: 150 }), false);
});

test('unknown, missing and stale file evidence cannot hide a failed regeneration', () => {
  const job = { status: 'error', startedAt: 100, endedAt: 400 };
  for (const saved of [null, { exists: false, modifiedAt: 500 }, { exists: true, modifiedAt: null }, { exists: true, modifiedAt: 200 }]) {
    assert.equal(savedCvSupersedesFailure(job, saved), false);
  }
  assert.equal(savedCvSupersedesFailure({ status: 'error' }, { exists: true, modifiedAt: 500 }), false);
  assert.equal(savedCvSupersedesFailure({ ...job, status: 'running' }, { exists: true, modifiedAt: 500 }), false);
});

test('legacy interrupted jobs use the terminal step time before the start time', () => {
  const job = { status: 'error', startedAt: 100, steps: [{ ts: 400 }] };
  assert.equal(savedCvSupersedesFailure(job, { exists: true, modifiedAt: 300 }), false);
  assert.equal(savedCvSupersedesFailure(job, { exists: true, modifiedAt: 500 }), true);
  assert.equal(savedCvSupersedesFailure({ status: 'error', startedAt: 100 }, { exists: true, modifiedAt: 500 }), true);
});

test('status accepts row identifiers and rejects noncanonical paths or URL fragments', () => {
  assert.equal(cvStatusApplication('1'), '1');
  assert.equal(cvStatusApplication('001'), '1');
  for (const value of [null, '', '0', '-1', '1.0', '1x', '../1', ' 1', '1 ', '1?company=x', '10000000000']) {
    assert.equal(cvStatusApplication(value), null);
  }
});

test('connection failures offer an explicit next step without changing provider errors', () => {
  assert.match(pdfFailureMessage('Connection error'), /Check the saved CV, then retry/);
  assert.equal(pdfFailureMessage('Codex sign-in required.'), 'Codex sign-in required.');
});
