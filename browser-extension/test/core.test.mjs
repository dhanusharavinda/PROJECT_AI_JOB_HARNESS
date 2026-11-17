import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedUrl, classify, questionKey, semanticKey, matchingOption, resumeSuggestions, buildPlan, isSensitive } from '../src/core.mjs';
const f = (label, type = 'text', extra = {}) => ({ label, type, context: '', filled: false, ...extra });
const state = { profile: { firstName: 'Alex', email: 'alex@example.com', country: 'Ireland', fullName: 'Alex Example' }, answers: [] };
test('LinkedIn exclusion covers apex, all subdomains, case, trailing dot and rejects unsafe schemes', () => {
  for (const url of ['https://linkedin.com', 'https://www.linkedin.com/jobs', 'https://ie.linkedin.com', 'https://A.B.LinkedIn.com./', 'http://linkedin.com', 'about:blank', 'data:text/html,a', 'https://user:password@example.com']) assert.equal(isAllowedUrl(url), false, url);
  for (const url of ['https://careers.example.com', 'http://127.0.0.1:3778', 'https://notlinkedin.com', 'https://linkedin.com.example.com']) assert.equal(isAllowedUrl(url), true, url);
});
test('contact mappings use exact reviewed labels and reject conflicting or contextual meanings', () => {
  assert.equal(classify(f('First name *'), state, 'https://example.com').value, 'Alex');
  assert.equal(semanticKey(f('First name', 'text', { autocomplete: 'family-name' })), null);
  assert.equal(semanticKey(f('Name', 'text', { context: 'Emergency reference' })), null);
  assert.equal(classify(f('Legal name'), state, 'https://example.com').status, 'question');
  assert.equal(classify(f('Tell us your email and password'), state, 'https://example.com').status, 'question');
});
test('unknown, salary and eligibility questions cannot be derived from profile or resume text', () => {
  for (const label of ['Expected annual salary', 'Are you authorized to work?', 'Why us?', 'Do you need sponsorship?']) assert.equal(classify(f(label), { ...state, resume: { text: 'Eligible salary 100000' } }, 'https://example.com').status, 'question');
});
test('remembered answers match exact question, context, options and scope; every remembered answer requires review', () => {
  const field = f('Expected salary (EUR)'); const answer = { key: questionKey(field), scope: 'https://example.com', value: '65000' };
  const stored = { ...state, answers: [answer] };
  const hit = classify(field, stored, 'https://example.com'); assert.equal(hit.value, '65000'); assert.equal(hit.sensitive, true); assert.equal(hit.reviewRequired, true);
  assert.equal(classify(field, stored, 'https://other.com').status, 'question');
  assert.equal(classify(f('Expected salary (USD)'), stored, 'https://example.com').status, 'question');
  assert.notEqual(questionKey(f('Salary (€)')), questionKey(f('Salary ($)')));
});
test('exact choice matching never approximates yes/no, currency or ambiguous options', () => {
  const field = f('Choice', 'select', { options: [{ label: 'Yes, with sponsorship', value: 'yes' }, { label: 'No', value: 'no' }] });
  assert.equal(matchingOption(field, 'Yes'), null);
  assert.equal(matchingOption(field, 'No').optionValue, 'no');
  assert.equal(matchingOption(f('Money', 'select', { options: [{ label: '$50', value: '50' }] }), '50'), null);
  assert.equal(matchingOption(f('Duplicate', 'select', { options: [{ label: 'Yes', value: 'a' }, { label: 'YES', value: 'b' }] }), 'yes'), null);
});
test('consent, checkboxes, prefilled fields and custom widgets remain untouched', () => {
  for (const field of [f('I agree to privacy policy'), f('Can we contact you about future roles?', 'radio'), f('Would you like to receive updates?', 'radio'), f('Subscribe', 'checkbox'), f('Email', 'custom', { unsupported: true })]) assert.equal(classify(field, state, 'https://example.com').status, 'manual');
  assert.equal(classify(f('Email', 'email', { filled: true }), state, 'https://example.com').status, 'existing');
});
test('resume attachment identification excludes cover letters and requires explicit review', () => {
  assert.equal(classify(f('Resume', 'file'), { ...state, resume: { name: 'cv.pdf' } }, '').file, true);
  assert.equal(classify(f('Resume', 'file'), { ...state, resume: { name: 'cv.pdf' } }, '').sensitive, true);
  assert.equal(classify(f('Cover letter', 'file'), { ...state, resume: { name: 'cv.pdf' } }, '').status, 'manual');
});
test('local resume suggestions only propose unique contact evidence', () => {
  assert.deepEqual(resumeSuggestions('Alex Example alex@example.com https://github.com/alex'), { email: 'alex@example.com', github: 'https://github.com/alex' });
  assert.equal(resumeSuggestions('a@example.com b@example.com').email, undefined);
  assert.equal(resumeSuggestions('First name Alex\neligible yes\nsalary 100000').firstName, undefined);
  const header = resumeSuggestions('Alex Example\n+353 87 123 4567\nalex@example.com', ['https://alex-portfolio.example.com/', 'https://www.linkedin.com/in/alex']);
  assert.equal(header.fullName, 'Alex Example'); assert.equal(header.phone, '+353 87 123 4567'); assert.equal(header.website, 'https://alex-portfolio.example.com');
  assert.equal(resumeSuggestions('Curriculum Vitae\nAlex Example').fullName, undefined);
});
test('plan refuses LinkedIn even if a caller bypasses the worker', () => assert.throws(() => buildPlan({ url: 'https://a.b.linkedin.com', fields: [] }, state), /excluded/));


test('sensitive paraphrases require explicit answers and contextual memory never crosses changed country hints', () => {
  for (const label of ['Are you legally entitled to work?', 'Expected pay', 'What are your pronouns?', 'Reasonable accommodations', 'Immigration status', 'Resident status', 'Desired pay', 'Hourly rate', 'Annual gross', 'Equal opportunities', 'Self-identification', 'Country of birth']) {
    assert.equal(isSensitive(f(label)), true, label);
    assert.equal(classify(f(label), state, 'https://example.com').status, 'question', label);
  }
  const field = f('Are you legally entitled to work?', 'text', { help: 'For employment in Ireland', section: 'Eligibility', nearbyText: 'Confirm your work rights' });
  const stored = { ...state, answers: [{ key: questionKey(field), scope: '*', value: 'Yes' }] };
  assert.equal(classify(field, stored, 'https://example.com').value, 'Yes');
  assert.equal(classify({ ...field, help: 'For employment in the United States' }, stored, 'https://example.com').status, 'question');
  assert.notEqual(questionKey(field), questionKey({ ...field, nearbyText: 'Confirm your residency status' }));
});
