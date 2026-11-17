import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssistantRequest, mergeAgentPlan, preserveReviewedPlan, requestAssistantPlan } from '../src/agent-client.mjs';

test('model context excludes bytes, unreviewed imports and unreviewed resume text', () => {
  const state = { profile: { firstName: 'Alex' }, context: 'Reviewed context', resume: { name: 'cv.pdf', text: 'Private text', base64: 'FILE_BYTES', reviewed: false }, answers: [{ id: 'a', label: 'Question', value: 'Approved', reviewed: true }, { id: 'b', label: 'Imported', value: 'Not reviewed', reviewed: false }] };
  const request = buildAssistantRequest({ fields: [] }, state);
  assert.equal(request.resume, null); assert.equal(request.profile.values.knownExperience, 'Reviewed context'); assert.equal(request.answers.length, 1); assert.equal(JSON.stringify(request).includes('FILE_BYTES'), false);
  state.resume.reviewed = true;
  assert.deepEqual(buildAssistantRequest({}, state).resume, { name: 'cv.pdf', text: 'Private text', reviewed: true });
  state.profileNeedsReview = true; assert.deepEqual(buildAssistantRequest({}, state).profile.values, {});
  Object.assign(state.answers[0], { help: 'Choose all that apply', section: 'Recent work', nearbyText: 'Platform delivery', multiple: true });
  const memory = buildAssistantRequest({}, state).answers[0];
  assert.equal(memory.help, 'Choose all that apply'); assert.equal(memory.section, 'Recent work'); assert.equal(memory.nearbyText, 'Platform delivery'); assert.equal(memory.multiple, true);
});

test('planner cannot override consent, existing values or infer sensitive answers', () => {
  const local = [{ id: 'consent', label: 'I agree to privacy terms', type: 'checkbox', status: 'manual' }, { id: 'salary', label: 'Expected salary', type: 'text', status: 'question' }, { id: 'filled', label: 'First name', type: 'text', filled: true, value: 'Preserve', status: 'existing' }];
  const merged = mergeAgentPlan(local, { fields: local.map(field => ({ id: field.id, status: 'proposed', value: 'Invented', confidence: 'high' })) });
  assert.equal(merged[0].status, 'manual'); assert.equal(merged[1].status, 'question'); assert.equal(merged[1].value, undefined); assert.equal(merged[2].value, 'Preserve');
});

test('multiple choices use canonical available option values and reject invented choices', () => {
  const field = { id: 'tools', label: 'Tools', type: 'select', multiple: true, status: 'question', options: [{ label: 'Kubernetes', value: 'k8s' }, { label: 'Terraform', value: 'tf' }] };
  const result = mergeAgentPlan([field], { fields: [{ id: 'tools', status: 'proposed', value: ['Kubernetes', 'Terraform'], confidence: 'high' }] })[0];
  assert.deepEqual(result.optionValues, ['k8s', 'tf']); assert.equal(result.status, 'proposed'); assert.equal(result.reviewRequired, true);
  const invented = mergeAgentPlan([field], { fields: [{ id: 'tools', status: 'proposed', value: ['Unknown'] }] })[0];
  assert.equal(invented.status, 'copy'); assert.equal(invented.copyOnly, true);
});

test('prose drafts can be approved later while unsupported controls remain copy only', () => {
  const fields = [{ id: 'essay', label: 'Why this role?', type: 'textarea', status: 'question' }, { id: 'editor', label: 'Relevant experience', type: 'custom', status: 'manual', unsupported: true, copyOnly: true }];
  const merged = mergeAgentPlan(fields, { fields: fields.map(field => ({ id: field.id, status: 'copy', value: 'A draft', sources: [{ kind: 'resume', label: 'Reviewed resume', quote: 'Evidence' }] })) });
  assert.equal(merged[0].status, 'copy'); assert.equal(Boolean(merged[0].copyOnly), false); assert.equal(merged[1].copyOnly, true); assert.equal(merged[0].sources[0].quote, 'Evidence');
});

test('rescan preserves reviewed answers only while field signatures remain unchanged', () => {
  const prior = [{ id: 'f1', signature: 'same', status: 'proposed', value: 'Reviewed', source: 'Your answer, this review' }];
  const keep = preserveReviewedPlan([{ id: 'f1', signature: 'same', status: 'question' }], prior, new Set(['f1']));
  assert.equal(keep.fields[0].value, 'Reviewed'); assert.equal(keep.checked.has('f1'), true);
  const changed = preserveReviewedPlan([{ id: 'f1', signature: 'changed', status: 'question' }], prior, new Set(['f1']));
  assert.equal(changed.fields[0].value, undefined); assert.equal(changed.checked.size, 0);
  const local = { id: 'local', signature: 'local', status: 'proposed', value: 'Alex', source: 'Reviewed profile: First name' };
  assert.equal(preserveReviewedPlan([local], [local], new Set(['local'])).checked.has('local'), true);
});

test('transport fixes destination, excludes cookies and blocks redirects without model fallback', async () => {
  let captured;
  const response = await requestAssistantPlan({ snapshot: {} }, { token: 'example', extensionOrigin: 'chrome-extension://example', fetcher: async (url, options) => { captured = { url, options }; return new Response(JSON.stringify({ ok: true, plan: { fields: [] } })); } });
  assert.equal(response.ok, true); assert.equal(captured.url, 'http://127.0.0.1:3011/api/application-assistant'); assert.equal(captured.options.credentials, 'omit'); assert.equal(captured.options.redirect, 'error');
  await assert.rejects(requestAssistantPlan({}, { token: 'example', fetcher: async () => new Response(JSON.stringify({ error: 'Provider unavailable' }), { status: 503 }) }), /Provider unavailable/);
});
