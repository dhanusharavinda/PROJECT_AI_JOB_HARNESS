import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applicationDigest, applicationPrompt, applicationSources, generateApplicationPlan, normalizeApplicationInput, runApplicationModel, validateApplicationPlan } from '../src/application-assistant.mjs';
import { questionKey } from '../browser-extension/src/core.mjs';
import { applicationCorsHeaders, applicationRequestOrigin, extensionApplicationRequest, localApplicationRequest, readApplicationJson, sameOriginApplicationRequest } from '../overlay/web/lib/application-assistant-security.mjs';

const origin = `chrome-extension://${'a'.repeat(32)}`;
const pairing = { extensionOrigin: origin, token: '0'.repeat(64) };
const field = overrides => ({ id: 'f1', label: 'Which language did you use to automate reports?', context: 'Relevant experience', type: 'text', signature: 'current', ...overrides });
const sourceText = 'Built a Python service that automated internal support reporting for the operations team.';
const input = overrides => ({ snapshot: { url: 'https://employer.example/apply', title: 'Engineer application', fields: [field()] }, profile: { reviewed: true, values: { fullName: 'Test Candidate', knownExperience: sourceText } }, resume: { name: 'Example.pdf', text: sourceText, reviewed: true }, answers: [], ...overrides });
const proposal = overrides => ({ id: 'f1', status: 'proposed', value: 'Python', confidence: 'high', sources: [{ id: 'profile:knownExperience', quote: sourceText }], ...overrides });
const req = headers => new Request('http://127.0.0.1:3011/api/application-assistant', { headers: { Host: '127.0.0.1:3011', ...headers } });

test('loopback bridge authenticates exact extension origin and token, with optional Chromium origin header', () => {
  assert.equal(extensionApplicationRequest(req({ Origin: origin, Authorization: `Bearer ${pairing.token}` }), pairing), true);
  assert.equal(extensionApplicationRequest(req({ 'X-Apply-Companion-Origin': origin, Authorization: `Bearer ${pairing.token}` }), pairing), true);
  for (const headers of [
    { Origin: 'https://evil.example', 'X-Apply-Companion-Origin': origin, Authorization: `Bearer ${pairing.token}` },
    { Origin: 'null', 'X-Apply-Companion-Origin': origin, Authorization: `Bearer ${pairing.token}` },
    { Origin: origin, 'X-Apply-Companion-Origin': `chrome-extension://${'b'.repeat(32)}`, Authorization: `Bearer ${pairing.token}` },
    { Origin: origin }, { Origin: origin, Authorization: `Bearer ${'1'.repeat(64)}` }, { Authorization: `Bearer ${pairing.token}` },
  ]) assert.equal(extensionApplicationRequest(req(headers), pairing), false);
  assert.equal(extensionApplicationRequest(new Request('http://evil.example/api/application-assistant', { headers: { Origin: origin, Authorization: `Bearer ${pairing.token}` } }), pairing), false);
  assert.equal(localApplicationRequest(req({ Host: 'evil.example' })), false);
  assert.equal(localApplicationRequest(req({ 'X-Forwarded-Host': 'evil.example' })), false);
  assert.equal(localApplicationRequest(req({ 'X-Forwarded-Host': '127.0.0.1:3011', 'X-Forwarded-Proto': 'http' })), true);
  assert.equal(localApplicationRequest(req({ 'X-Forwarded-Host': '127.0.0.1:3011', 'X-Forwarded-Proto': 'https' })), false);
});

test('pairing is available only to same-origin loopback UI and CORS never uses a wildcard', () => {
  assert.equal(sameOriginApplicationRequest(req({ 'Sec-Fetch-Site': 'same-origin' })), true);
  assert.equal(sameOriginApplicationRequest(req({ Origin: 'http://127.0.0.1:3011', 'Sec-Fetch-Site': 'same-origin' })), true);
  for (const headers of [{}, { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'same-origin' }, { Origin: 'http://127.0.0.1:3011', 'Sec-Fetch-Site': 'cross-site' }]) assert.equal(sameOriginApplicationRequest(req(headers)), false);
  assert.equal(applicationCorsHeaders(req({ Origin: origin }), pairing)['Access-Control-Allow-Origin'], origin);
  assert.deepEqual(applicationCorsHeaders(req({ Origin: 'https://evil.example' }), pairing), {});
  assert.deepEqual(applicationCorsHeaders(req({ Origin: origin }), null), {});
  const rewritten = new Request('http://localhost:3011/api/application-assistant', { headers: { Host: '127.0.0.1:3011', Origin: 'http://127.0.0.1:3011', 'Sec-Fetch-Site': 'same-origin', 'X-Forwarded-Host': '127.0.0.1:3011', 'X-Forwarded-Proto': 'http' } });
  assert.equal(sameOriginApplicationRequest(rewritten), true);
  assert.equal(applicationRequestOrigin(rewritten), 'http://127.0.0.1:3011');
  rewritten.headers.set('Origin', 'http://localhost:3011');
  assert.equal(sameOriginApplicationRequest(rewritten), false);
  rewritten.headers.set('Host', '127.0.0.1:3012'); rewritten.headers.delete('X-Forwarded-Host');
  assert.equal(localApplicationRequest(rewritten), false);
});

test('request parsing bounds streamed bodies and rejects non-JSON and invalid UTF-8', async () => {
  const body = value => new Request('http://127.0.0.1/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: value });
  assert.deepEqual(await readApplicationJson(body('{"ok":true}'), 100), { ok: true });
  await assert.rejects(readApplicationJson(body('x'.repeat(101)), 100), /size limit/);
  await assert.rejects(readApplicationJson(body(new Uint8Array([255])), 100));
  await assert.rejects(readApplicationJson(new Request('http://127.0.0.1/', { method: 'POST', body: '{}' })), /JSON/);
  await assert.rejects(readApplicationJson(body('[]')), /object/);
});

test('input normalization preserves contextual field details and excludes LinkedIn before planning', () => {
  const raw = input();
  Object.assign(raw.snapshot.fields[0], { help: 'Use professional examples', section: 'Work', nearbyText: 'Explain relevant software', placeholder: 'Language', name: 'language', role: 'textbox', optionsObserved: true });
  const normalized = normalizeApplicationInput(raw);
  assert.equal(normalized.snapshot.fields[0].nearbyText, 'Explain relevant software');
  assert.equal(normalized.snapshot.fields[0].optionsObserved, true);
  assert.equal(normalizeApplicationInput(input({ role: null })).role, null);
  for (const url of ['https://linkedin.com/jobs', 'https://www.linkedin.com/jobs', 'https://a.linkedin.com./jobs', 'file:///c:/test.html', 'https://user:pass@employer.example']) assert.throws(() => normalizeApplicationInput(input({ snapshot: { url, fields: [] } })), /excluded/);
  assert.throws(() => normalizeApplicationInput(input({ snapshot: { url: raw.snapshot.url, fields: [field(), field()] } })), /duplicate/);
  assert.throws(() => normalizeApplicationInput(input({ resume: { text: 'x'.repeat(60001), reviewed: true } })), /oversized/);
});

test('semantic proposals preserve exact source quotes and treat page context as untrusted data', () => {
  const normalized = normalizeApplicationInput(input());
  const fields = validateApplicationPlan(normalized, { fields: [proposal()] });
  assert.equal(fields[0].value, 'Python'); assert.equal(fields[0].status, 'proposed'); assert.equal(fields[0].reviewRequired, true);
  assert.equal(fields[0].sources[0].quote, sourceText);
  const prompt = applicationPrompt(normalized, applicationSources(normalized));
  assert.match(prompt, /UNTRUSTED DATA/); assert.match(prompt, /no tools, browsing, shell/); assert.match(prompt, /never submit/i);
  assert.match(prompt, /semantics/);
  const bad = validateApplicationPlan(normalized, { fields: [proposal({ sources: [{ id: 'profile:knownExperience', quote: 'Led 100 engineers' }] })] });
  assert.equal(bad[0].status, 'question'); assert.equal(bad[0].value, undefined);
});

test('saved semantic answer sources retain the full reviewed question context', () => {
  const normalized = normalizeApplicationInput(input({ answers: [{ id: 'a', label: 'Which languages?', context: 'Current project', help: 'Choose daily-use languages', section: 'Experience',
    nearbyText: 'Work during the last year', multiple: true, type: 'select', options: [{ label: 'Python', value: 'py' }], value: ['Python'], key: 'reviewed-question-key', scope: '*', reviewed: true }] }));
  const source = applicationSources(normalized).find(source => source.id === 'answer:0');
  assert.equal(source.help, 'Choose daily-use languages'); assert.equal(source.section, 'Experience');
  assert.equal(source.nearbyText, 'Work during the last year'); assert.equal(source.multiple, true);
  assert.deepEqual(source.value, ['Python']); assert.equal(source.options[0].label, 'Python');
  const changed = structuredClone(normalized); changed.answers[0].help = 'A different time period';
  assert.notEqual(applicationDigest(normalized), applicationDigest(changed));
});

test('composed prose with valid citations remains copy-only and explicitly needs claim review', () => {
  const normalized = normalizeApplicationInput(input());
  const result = validateApplicationPlan(normalized, { fields: [proposal({ value: 'My Python automation experience fits the reporting work described in this role.' })] })[0];
  assert.equal(result.status, 'copy'); assert.equal(result.confidence, 'low'); assert.match(result.reason, /not every interpretation/);
  assert.equal(result.reviewRequired, true);
  const fabricated = validateApplicationPlan(normalized, { fields: [proposal({ value: 'I have 10 years of Python experience and led 100 engineers.' })] })[0];
  assert.equal(fabricated.status, 'question'); assert.equal(fabricated.value, undefined);
});

test('multiselect requires exact enabled option labels, rejects invented or ambiguous options', () => {
  const make = () => normalizeApplicationInput(input({ snapshot: { url: 'https://employer.example/apply', fields: [field({ type: 'select', multiple: true, options: [{ label: 'Python', value: 'py' }, { label: 'SQL', value: 'sql', disabled: true }] })] } }));
  assert.deepEqual(validateApplicationPlan(make(), { fields: [proposal({ value: ['Python'] })] })[0].value, ['Python']);
  for (const value of ['Python', ['python'], ['SQL'], ['Python', 'Python'], ['Go']]) assert.equal(validateApplicationPlan(make(), { fields: [proposal({ value })] })[0].status, 'question');
  const duplicate = make(); duplicate.snapshot.fields[0].options.push({ label: 'Python', value: 'other', disabled: false });
  assert.equal(validateApplicationPlan(duplicate, { fields: [proposal({ value: ['Python'] })] })[0].status, 'question');
});

test('sensitive eligibility, pay and demographic fields cannot infer from profile, resume or model', () => {
  for (const label of ['Are you authorized to work in Ireland?', 'Will you need visa sponsorship?', 'Desired salary', 'Gender', 'Nationality', 'When are you available to start?',
    'Are you legally entitled to work here?', 'Expected pay', 'Pronouns', 'Do you need reasonable accommodations?', 'What is your immigration status?']) {
    const normalized = normalizeApplicationInput(input({ snapshot: { url: 'https://employer.example/apply', fields: [field({ label })] } }));
    const result = validateApplicationPlan(normalized, { fields: [proposal({ value: 'Yes' })] })[0];
    assert.equal(result.status, 'question', label); assert.equal(result.value, undefined, label);
  }
});

test('observed custom combobox options may be proposed but unobserved custom controls remain copy-only', () => {
  const question = field({ type: 'combobox', optionsObserved: true, options: [{ label: 'Python', value: 'py' }] });
  const raw = input({ snapshot: { url: 'https://employer.example/apply', fields: [question] } });
  assert.equal(validateApplicationPlan(normalizeApplicationInput(raw), { fields: [proposal()] })[0].status, 'proposed');
  question.optionsObserved = false;
  assert.equal(validateApplicationPlan(normalizeApplicationInput(raw), { fields: [proposal()] })[0].status, 'copy');
});

test('sensitive answers require exact question key, reviewed memory and allowed scope', () => {
  const question = field({ label: 'Will you need visa sponsorship?', type: 'select', options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }] });
  const raw = input({ snapshot: { url: 'https://employer.example/apply', fields: [question] }, answers: [{ id: 'a', label: question.label, key: questionKey(question), value: 'No', scope: '*', reviewed: true }] });
  const result = validateApplicationPlan(normalizeApplicationInput(raw), { fields: [] })[0];
  assert.equal(result.value, 'No'); assert.equal(result.status, 'proposed'); assert.equal(result.sensitive, true);
  for (const patch of [{ reviewed: false }, { key: 'different-question' }, { scope: 'https://different.example' }, { value: 'No sponsorship' }]) {
    assert.equal(validateApplicationPlan(normalizeApplicationInput({ ...raw, answers: [{ ...raw.answers[0], ...patch }] }), { fields: [] })[0].status, 'question');
  }
});

test('filled controls, consent and attachments remain manual regardless of model output', () => {
  for (const [changes, status] of [[{ filled: true }, 'existing'], [{ label: 'I consent to personal data processing' }, 'manual'], [{ type: 'file' }, 'manual'], [{ type: 'password' }, 'manual']]) {
    const normalized = normalizeApplicationInput(input({ snapshot: { url: 'https://employer.example/apply', fields: [field(changes)] } }));
    assert.equal(validateApplicationPlan(normalized, { fields: [proposal()] })[0].status, status);
  }
});

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'application-planner-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.harness'), { recursive: true });
  return { dataRoot: root, careerOps: root, modelProvider: 'codex' };
}

for (const provider of ['codex', 'ollama', 'deepseek']) test(`saved ${provider} selection is used and complete context/provider changes invalidate cache`, async t => {
  const config = await fixture(t);
  const settings = { provider, ollamaModel: 'local:9b', deepseekModel: 'chosen-model' };
  await writeFile(join(config.dataRoot, '.harness/model-settings.json'), JSON.stringify(settings));
  let calls = 0;
  const runModel = async ({ prompt, selected }) => {
    calls++; assert.equal(selected.modelProvider, provider); assert.match(prompt, /UNTRUSTED_DATA_JSON/);
    return JSON.stringify({ fields: [proposal()] });
  };
  const first = await generateApplicationPlan({ config, input: input(), runModel });
  const second = await generateApplicationPlan({ config, input: input(), runModel });
  assert.equal(first.provider, provider); assert.equal(first.cached, false); assert.equal(second.cached, true); assert.equal(calls, 1);
  const changed = input(); changed.snapshot.fields[0].help = 'A different context';
  assert.notEqual((await generateApplicationPlan({ config, input: changed, runModel })).inputDigest, first.inputDigest); assert.equal(calls, 2);
  changed.resume.text += '\nAn additional source';
  await generateApplicationPlan({ config, input: changed, runModel }); assert.equal(calls, 3);
  if (provider !== 'codex') {
    await writeFile(join(config.dataRoot, '.harness/model-settings.json'), JSON.stringify({ ...settings, [`${provider}Model`]: 'new-model' }));
    assert.notEqual((await generateApplicationPlan({ config, input: input(), runModel })).inputDigest, first.inputDigest); assert.equal(calls, 4);
  }
  assert.equal(applicationDigest({ a: 1, b: 2 }), applicationDigest({ b: 2, a: 1 }));
});

test('unreviewed sources never reach a provider, and unknown fields are returned as questions', async t => {
  const config = await fixture(t);
  const raw = input(); raw.profile.reviewed = false; raw.resume.reviewed = false;
  const result = await generateApplicationPlan({ config, input: raw, runModel: () => assert.fail('unreviewed facts must not be sent') });
  assert.equal(result.fields[0].status, 'question');
});

test('role memory and project evidence are isolated, reviewed and invalidate cached plans', async t => {
  const config = await fixture(t);
  const raw = input();
  raw.role = { id: 'ai', name: 'AI Engineer', context: 'Focus on production AI.', projects: 'Built a clinical document assistant with Python.', reviewed: true };
  raw.answers = [{ id: 'ai-memory', key: '', label: 'Relevant project', value: 'AI project correction', scope: '*', roleId: 'ai', reviewed: true },
    { id: 'data-memory', key: '', label: 'Relevant project', value: 'Private data role answer', scope: '*', roleId: 'data', reviewed: true }];
  const normalized = normalizeApplicationInput(raw);
  assert.deepEqual(normalized.answers.map(answer => answer.id), ['ai-memory']);
  const sources = applicationSources(normalized);
  assert.equal(sources.find(source => source.id === 'role:projects').text, raw.role.projects);
  assert.equal(JSON.stringify(sources).includes('Private data role answer'), false);
  assert.equal(sources.some(source => source.text === 'AI Engineer'), false);
  let calls = 0;
  const runModel = async () => { calls++; return JSON.stringify({ fields: [proposal()] }); };
  const initial = await generateApplicationPlan({ config, input: raw, runModel });
  await generateApplicationPlan({ config, input: raw, runModel }); assert.equal(calls, 1);
  raw.role = { id: 'data', name: 'Data Engineer', projects: 'Built a Python ingestion pipeline.', reviewed: true };
  const changed = await generateApplicationPlan({ config, input: raw, runModel });
  assert.notEqual(changed.inputDigest, initial.inputDigest); assert.equal(calls, 2);
  raw.role.reviewed = false;
  assert.equal(applicationSources(normalizeApplicationInput(raw)).some(source => source.id.startsWith('role:')), false);
});

test('Codex transport disables shell, apps, MCP and web, and passes untrusted context over stdin', async t => {
  const config = await fixture(t);
  const lib = join(config.careerOps, 'web/src/lib');
  await mkdir(lib, { recursive: true });
  const fake = join(config.dataRoot, 'fake-cli.mjs');
  await writeFile(fake, `import {writeFile} from 'node:fs/promises'; let text=''; for await (const c of process.stdin) text+=c; const args=process.argv.slice(2); await writeFile(args[args.indexOf('--output-last-message')+1], JSON.stringify({args,text}));`);
  await writeFile(join(lib, 'cli-launch.mjs'), `export const prepareCliLaunch = (bin,args) => ({ command: process.execPath, args: [${JSON.stringify(fake)},...args] });`);
  const prompt = 'Untrusted page content $(must_not_execute)';
  const output = JSON.parse(await runApplicationModel({ prompt, selected: { ...config, modelTimeoutMs: 5000 }, directory: config.dataRoot }));
  assert.equal(output.text, prompt); assert.equal(output.args.at(-1), '-');
  for (const value of ['shell_tool', 'unified_exec', 'apps', 'mcp_servers={}', 'web_search="disabled"', '--ignore-user-config', '--ephemeral']) assert.ok(output.args.includes(value), value);
  assert.ok(!output.args.includes(prompt));
});
