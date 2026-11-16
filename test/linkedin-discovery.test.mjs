import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPaidActor } from '../src/apify-client.mjs';
import { normalizeJob, normalizePost } from '../src/linkedin-discovery.mjs';
import { linkedinDefaults, validateLinkedinSettings } from '../src/linkedin-settings.mjs';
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
});
