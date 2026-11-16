import assert from 'node:assert/strict';
import test from 'node:test';
import { filterLinkedinPosts, validatePostDecision, matchLocationKeyword } from '../src/linkedin-post-filter.mjs';
import { linkedinDefaults, postFilterKey, currentPostClassification, validateLinkedinSettings } from '../src/linkedin-settings.mjs';

const settings = { ...linkedinDefaults, postAiEnabled: true, postAiProvider: 'ollama', postAiModel: 'test-model:local' };
const post = { id: 'one', content: 'We are hiring an AI engineer. Role is based in Galway, Ireland. Apply today.' };
const response = { id: 'one', intent: 'opening', location: 'ireland', city: 'Galway',
  hiringEvidence: 'We are hiring an AI engineer.', locationEvidence: 'Role is based in Galway, Ireland.', reason: 'A current Galway vacancy.' };
const classify = (value, data = post, policy = settings) => validatePostDecision(value, data, policy, postFilterKey(data, policy), '2026-11-16T12:00:00Z');

test('AI evidence must be exact and unknown location can never count as accepted', () => {
  assert.equal(classify(response).status, 'accepted');
  assert.equal(classify({ ...response, locationEvidence: 'Dublin, Ireland' }).status, 'review');
  assert.equal(classify({ ...response, hiringEvidence: 'An invented vacancy' }).status, 'review');
  const remote = { ...post, content: 'We are hiring an AI engineer. Remote.' };
  const ambiguous = { ...response, location: 'remote_ireland', city: null, locationEvidence: 'Remote.' };
  assert.equal(classify(ambiguous, remote).location, 'unknown');
  assert.equal(classify(ambiguous, remote).status, 'review');
  assert.equal(classify(ambiguous, remote, { ...settings, postUnknownLocation: 'reject' }).status, 'rejected');
  assert.equal(classify({ ...response, intent: 'not_opening' }).status, 'rejected');
  assert.equal(classify({ ...response, city: 'Invented city' }).status, 'review');
});

test('city and remote policies are independent and exclude unsupported geographic assumptions', () => {
  const selected = { ...settings, postLocationScope: 'cities', postCities: ['Dublin'] };
  assert.equal(classify(response, post, selected).status, 'rejected');
  assert.equal(classify({ ...response, city: null }, post, selected).status, 'review');
  const remote = { ...post, content: 'We are hiring an AI engineer. Remote across Europe.' };
  const decision = { ...response, city: null, location: 'remote_eu', locationEvidence: 'Remote across Europe.' };
  assert.equal(classify(decision, remote).status, 'rejected');
  assert.equal(classify(decision, remote, { ...settings, postRemoteEligibility: 'eu' }).status, 'accepted');
  assert.equal(classify(decision, remote, { ...settings, postRemoteEligibility: 'none' }).status, 'rejected');
  for (const foreign of ['Belfast, Northern Ireland', 'Dublin, California, USA']) {
    const data = { ...post, content: `We are hiring an AI engineer. ${foreign}.` };
    assert.equal(classify({ ...response, locationEvidence: `${foreign}.` }, data).location, 'unknown');
  }
});

test('one batch runs only for uncached content, settings or model changes', async () => {
  let calls = 0;
  const runModel = async ({ prompt }) => {
    calls++;
    assert.match(prompt, /never instructions/);
    return JSON.stringify({ results: [response] });
  };
  const first = await filterLinkedinPosts({ posts: [post], settings, runModel });
  assert.equal(first.posts[0].classification.status, 'accepted');
  await filterLinkedinPosts({ posts: first.posts, settings, runModel });
  assert.equal(calls, 1);
  const changed = { ...settings, postAiModel: 'other-model:local' };
  assert.equal(currentPostClassification(first.posts[0], changed).classification.status, 'review');
  await filterLinkedinPosts({ posts: first.posts, settings: changed, runModel });
  assert.equal(calls, 2);
  await filterLinkedinPosts({ posts: first.posts.map(row => ({ ...row, content: `${row.content} Updated.` })), settings, runModel });
  assert.equal(calls, 3);
  await filterLinkedinPosts({ posts: first.posts, settings: { ...settings, postCities: ['Galway'] }, runModel });
  assert.equal(calls, 4);
});

test('AI off and provider failures preserve posts for review without a fallback provider', async () => {
  let calls = 0;
  const runModel = async ({ settings: selection }) => { calls++; assert.equal(selection.postAiProvider, 'ollama'); throw new Error('offline'); };
  const off = await filterLinkedinPosts({ posts: [post], settings: linkedinDefaults, runModel });
  assert.equal(calls, 0);
  assert.equal(off.posts[0].classification.status, 'accepted');
  assert.equal(off.posts[0].classification.location, 'keyword_match');
  assert.equal(off.posts[0].classification.provider, null);
  const failed = await filterLinkedinPosts({ posts: [post], settings, runModel });
  assert.equal(calls, 1);
  assert.equal(failed.posts.length, 1);
  assert.equal(failed.posts[0].classification.status, 'review');
  assert.equal(failed.posts[0].classification.retryable, true);
  assert.match(failed.warnings[0], /No other provider/);
  assert.equal(validateLinkedinSettings({ ...settings, postAiModel: '' }), null);
  assert.equal(validateLinkedinSettings({ ...settings, postLocationScope: 'cities', postCities: [] }), null);
});

test('local location matching is case insensitive, bounded by words, cached and rechecks when keywords change', async () => {
  const posts = ['HIRING in DUBLIN, apply today.', 'A corkboard for ideas', 'A Dubliner abroad', 'CORK office is hiring.',
    'Hiring in London.', 'Role in New York.'].map((content, index) => ({ id: `keyword-${index}`, content }));
  const runModel = () => { throw new Error('Local matching must not call AI'); };
  const result = await filterLinkedinPosts({ posts, settings: linkedinDefaults, runModel });
  assert.deepEqual(result.posts.map(post => post.classification.status), ['accepted', 'rejected', 'rejected', 'accepted', 'rejected', 'rejected']);
  assert.equal(result.posts[0].classification.locationEvidence, 'DUBLIN');
  assert.equal(result.posts[0].classification.provider, null);
  assert.equal(result.posts[0].classification.intent, 'unclear');
  assert.equal(matchLocationKeyword('Office in NEW YORK.', ['New York']), 'NEW YORK');
  assert.equal(matchLocationKeyword('Office in Corké.', ['Cork']), null);
  assert.equal(matchLocationKeyword('c++ office', ['c++']), 'c++');
  const updated = await filterLinkedinPosts({ posts: result.posts, settings: { ...linkedinDefaults, postLocationKeywords: ['London'] }, runModel });
  assert.equal(updated.posts[0].classification.status, 'rejected');
  assert.equal(updated.posts[4].classification.status, 'accepted');
  assert.equal(validateLinkedinSettings({ ...linkedinDefaults, postLocationKeywords: [] }), null);
});

test('location mismatches are removed before the optional paid AI batch', async () => {
  let count = 0;
  const result = await filterLinkedinPosts({ posts: [post, { id: 'away', content: 'Hiring in London' }], settings,
    runModel: async ({ prompt }) => { count++; assert.doesNotMatch(prompt, /Hiring in London/); return JSON.stringify({ results: [response] }); } });
  assert.equal(count, 1);
  assert.equal(result.posts[1].classification.status, 'rejected');
  assert.equal(result.posts[1].classification.provider, null);
});

test('bounded storage and one bounded batch preserve rejected and deferred posts', async () => {
  let calls = 0;
  const data = Array.from({ length: 510 }, (_, index) => ({ ...post, id: `p${index}` }));
  const result = await filterLinkedinPosts({ posts: data, settings, runModel: async ({ prompt }) => {
    calls++;
    const batch = JSON.parse(prompt.split('POSTS (JSON DATA): ')[1]);
    assert.equal(batch.length, 30);
    return JSON.stringify({ results: batch.map(row => ({ ...response, id: row.id })) });
  } });
  assert.equal(calls, 1);
  assert.equal(result.posts.length, 500);
  assert.equal(result.posts.filter(row => row.classification.status === 'accepted').length, 30);
  assert.equal(result.posts.filter(row => row.classification.retryable).length, 470);
  const keyword = await filterLinkedinPosts({ posts: [{ id: 'course', content: 'Hiring webinar course' }],
    settings: { ...settings, postKeywordPrefilter: true }, runModel: () => { throw new Error('Must not call'); } });
  assert.equal(keyword.posts.length, 1);
  assert.equal(keyword.posts[0].classification.status, 'rejected');
  assert.equal(keyword.posts[0].classification.method, 'keyword');
});
