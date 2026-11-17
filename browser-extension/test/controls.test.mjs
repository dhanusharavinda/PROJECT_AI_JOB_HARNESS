import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { pageTask } from '../src/page-task.mjs';
import { matchingOption, classify, questionKey } from '../src/core.mjs';
const html = await readFile(new URL('../fixtures/application.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../fixtures/application.js', import.meta.url), 'utf8');
function setup() {
  const dom = new JSDOM(html, { url: 'https://careers.example.com/apply', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getClientRects = function () { return [{ width: 100, height: 30 }]; };
  dom.window.eval(script); dom.window.eval(`globalThis.runPageTask = (${pageTask.toString()})`);
  const run = async request => JSON.parse(JSON.stringify(await dom.window.runPageTask(request)));
  return { dom, doc: dom.window.document, run };
}
const action = (field, value) => ({ id: field.id, signature: field.signature, ...matchingOption(field, value) });
const request = (snap, actions, operation = 'fill') => ({ action: operation, token: snap.token, url: snap.url, actions });
const byLabel = (snap, label) => snap.fields.find(field => field.label === label);

test('rich metadata includes helper, section, constraints and unsupported editor context', async () => {
  const { dom, doc, run } = setup(); doc.querySelector('#salary').setAttribute('maxlength', '12');
  const snap = await run({ action: 'scan' }); const skills = byLabel(snap, 'Technical skills');
  assert.equal(skills.multiple, true); assert.equal(skills.optionsObserved, true);
  assert.match(skills.help, /support with your experience/); assert.equal(skills.section, 'Capabilities and preferences');
  assert.equal(skills.options.find(option => option.value === 'retired').disabled, true);
  const editor = byLabel(snap, 'Additional relevant experience');
  assert.equal(editor.type, 'custom'); assert.equal(editor.unsupported, true); assert.match(editor.help, /personally delivered/);
  assert.match(editor.nearbyText, /Additional relevant experience/);
  assert.equal(classify(editor, { profile: {}, answers: [] }, 'https://careers.example.com').copyOnly, true);
  assert.equal(byLabel(snap, 'Expected annual salary (EUR)').maxLength, 12); dom.window.close();
});

test('native multiselect and checkbox group fill exact choices and exclude disabled options', async () => {
  const { dom, doc, run } = setup(); let clicks = 0; doc.addEventListener('click', () => clicks++);
  const snap = await run({ action: 'scan' }); const skills = byLabel(snap, 'Technical skills'); const group = byLabel(snap, 'Tools you use');
  assert.equal(group.type, 'checkbox-group'); assert.equal(group.multiple, true);
  assert.equal(matchingOption(skills, ['Python', 'Retired tool']), null);
  const result = await run(request(snap, [action(skills, ['JavaScript', 'Python']), action(group, ['Git', 'Docker'])]));
  assert.deepEqual(result.results.map(item => item.ok), [true, true]);
  assert.deepEqual([...doc.querySelector('#skills').selectedOptions].map(option => option.value), ['js', 'py']);
  assert.deepEqual([...doc.querySelectorAll('[name=tools]:checked')].map(input => input.value), ['git', 'docker']);
  assert.equal(doc.querySelector('#consent').checked, false); assert.equal(clicks, 0);
  assert.equal((await run(request(snap, [action(skills, ['SQL'])]))).results[0].ok, false); dom.window.close();
});

test('inspection exposes dynamic options and custom single and multiple choices retain selection', async () => {
  const { dom, doc, run } = setup(); let submits = 0; let pageButtons = 0;
  doc.querySelector('#application').addEventListener('submit', () => submits++);
  for (const button of doc.querySelectorAll('button:not([role=combobox])')) button.addEventListener('click', () => pageButtons++);
  const initial = await run({ action: 'scan' }); const office = byLabel(initial, 'Preferred office'); const teams = byLabel(initial, 'Teams of interest');
  assert.equal(office.canInspect, true); assert.equal(office.optionsObserved, false); assert.equal(office.unsupported, true);
  const inspected = await run(request(initial, [office, teams].map(field => ({ id: field.id, signature: field.signature })), 'inspect'));
  assert.deepEqual(inspected.results.map(item => item.ok), [true, true]);
  const currentOffice = byLabel(inspected.snapshot, 'Preferred office'); const currentTeams = byLabel(inspected.snapshot, 'Teams of interest');
  assert.deepEqual(currentOffice.options.map(option => option.label), ['Dublin', 'Galway', 'Closed office']);
  assert.equal(currentOffice.unsupported, false); assert.equal(matchingOption(currentOffice, 'Closed office'), null);
  assert.equal((await run(request(initial, [action(office, 'Dublin')]))).results[0].ok, false);
  const filled = await run(request(inspected.snapshot, [action(currentOffice, 'Galway'), action(currentTeams, ['Platform', 'Data'])]));
  assert.deepEqual(filled.results.map(item => item.ok), [true, true]);
  assert.equal(doc.querySelector('#office').getAttribute('aria-valuetext'), 'Galway'); assert.equal(doc.querySelector('#teams').getAttribute('aria-valuetext'), 'Platform, Data');
  assert.equal(submits, 0); assert.equal(pageButtons, 0); dom.window.close();
});

test('custom dropdown choices remain bound to enabled state, token and URL', async () => {
  const { dom, doc, run } = setup(); const first = await run({ action: 'scan' }); const field = byLabel(first, 'Preferred office');
  assert.match((await run({ ...request(first, [field], 'inspect'), token: 'stale' })).error, /changed/);
  const { snapshot } = await run(request(first, [field], 'inspect')); const office = byLabel(snapshot, 'Preferred office');
  doc.querySelector('[data-value=gal]').setAttribute('aria-disabled', 'true');
  assert.equal((await run(request(snapshot, [action(office, 'Galway')]))).results[0].ok, false);
  assert.equal(doc.querySelector('#office').getAttribute('aria-valuetext'), null);
  dom.reconfigure({ url: 'https://deep.linkedin.com./jobs' });
  assert.match((await run(request(snapshot, [office], 'inspect'))).error, /excluded/);
  assert.match((await run(request(snapshot, [action(office, 'Dublin')]))).error, /excluded/); dom.window.close();
});

test('consent within checkbox groups, CAPTCHA and default-submit comboboxes remain manual', async () => {
  const { dom, doc, run } = setup();
  doc.querySelector('#application').insertAdjacentHTML('beforeend', '<fieldset><legend>Preferences</legend><label><input type="checkbox" value="a">Product updates</label><label><input type="checkbox" value="b">I consent to marketing</label></fieldset><button role="combobox" aria-label="Danger dropdown" aria-haspopup="listbox" aria-controls="danger-list">Choose</button><div id="danger-list" role="listbox"></div><input aria-label="CAPTCHA response">');
  let clicked = 0; doc.addEventListener('click', () => clicked++);
  const snap = await run({ action: 'scan' }); const group = byLabel(snap, 'Preferences'); const danger = byLabel(snap, 'Danger dropdown'); const captcha = byLabel(snap, 'CAPTCHA response');
  assert.equal(group.unsupported, true); assert.match(group.manualReason, /consent/); assert.equal(danger.canInspect, false); assert.equal(captcha.unsupported, true);
  assert.deepEqual((await run(request(snap, [action(group, ['Product updates']), { ...captcha, value: '1234' }]))).results.map(item => item.ok), [false, false]);
  assert.equal((await run(request(snap, [danger], 'inspect'))).results[0].ok, false); assert.equal(clicked, 0); dom.window.close();
});

test('native setter bypasses React-style own setter and detects asynchronous site rejection', async () => {
  const { dom, doc, run } = setup(); const first = doc.querySelector('#first'); let ownSetterCalls = 0;
  const descriptor = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value');
  Object.defineProperty(first, 'value', { configurable: true, get() { return descriptor.get.call(this); }, set() { ownSetterCalls++; } });
  let snap = await run({ action: 'scan' });
  assert.equal((await run(request(snap, [action(byLabel(snap, 'First name'), 'Alex')]))).results[0].ok, true); assert.equal(ownSetterCalls, 0);
  const last = doc.querySelector('#last'); last.addEventListener('input', () => setTimeout(() => { last.value = ''; }, 10));
  snap = await run({ action: 'scan' }); const rejected = await run(request(snap, [action(byLabel(snap, 'Last name'), 'Example')]));
  assert.equal(rejected.results[0].ok, false); assert.match(rejected.results[0].reason, /did not retain/); dom.window.close();
});

test('open shadow roots retain scoped labels and hidden hosts remain excluded', async () => {
  const { dom, doc, run } = setup(); const host = doc.createElement('div'); doc.body.append(host);
  const root = host.attachShadow({ mode: 'open' }); root.innerHTML = '<label for="shadow-first">Given name</label><input id="shadow-first" aria-describedby="hint"><span id="hint">Name for your applicant profile</span>';
  const snap = await run({ action: 'scan' }); const field = byLabel(snap, 'Given name');
  assert.equal(field.shadow, true); assert.equal(snap.shadowCount, 1); assert.match(field.help, /applicant profile/);
  assert.equal((await run(request(snap, [action(field, 'Alex')]))).results[0].ok, true);
  host.hidden = true; assert.equal(byLabel(await run({ action: 'scan' }), 'Given name'), undefined); dom.window.close();
});

test('choice memory separates multiple questions and rejects duplicate labels and mismatched arrays', () => {
  const options = [{ label: 'Python', value: 'py' }, { label: 'SQL', value: 'sql' }, { label: 'Old', value: 'old', disabled: true }];
  const field = { label: 'Skills', context: '', type: 'select', multiple: true, options };
  assert.notEqual(questionKey(field), questionKey({ ...field, multiple: false }));
  assert.equal(matchingOption(field, 'Python'), null); assert.equal(matchingOption(field, ['Python', 'python']), null); assert.equal(matchingOption(field, ['Old']), null);
  assert.deepEqual(matchingOption(field, ['python', 'SQL']), { value: ['Python', 'SQL'], optionValues: ['py', 'sql'] });
  assert.equal(matchingOption({ ...field, options: [...options, { label: 'PYTHON', value: 'ambiguous' }] }, ['Python']), null);
});

test('custom inspection stops immediately if opening navigates to LinkedIn', async () => {
  const { dom, doc, run } = setup(); const snap = await run({ action: 'scan' });
  doc.querySelector('#office').addEventListener('click', () => dom.reconfigure({ url: 'https://linkedin.com/jobs' }));
  let secondClicks = 0; doc.querySelector('#teams').addEventListener('click', () => secondClicks++);
  const result = await run(request(snap, [byLabel(snap, 'Preferred office'), byLabel(snap, 'Teams of interest')], 'inspect'));
  assert.match(result.error, /Page changed/); assert.equal(result.results[0].ok, false); assert.equal(secondClicks, 0); dom.window.close();
});

test('direct requests cannot choose disabled native options or ambiguous duplicate values', async () => {
  const { dom, doc, run } = setup(); let snap = await run({ action: 'scan' }); const skills = byLabel(snap, 'Technical skills');
  const result = await run(request(snap, [{ id: skills.id, signature: skills.signature, value: ['Retired tool'], optionValues: ['retired'] }]));
  assert.equal(result.results[0].ok, false); assert.equal(doc.querySelector('#skills').selectedOptions.length, 0);
  doc.querySelector('#country').insertAdjacentHTML('beforeend', '<option value="IE">Duplicate Ireland value</option>');
  snap = await run({ action: 'scan' }); const country = byLabel(snap, 'Country');
  assert.equal(matchingOption(country, 'Ireland'), null);
  assert.equal((await run(request(snap, [{ id: country.id, signature: country.signature, value: 'Ireland', optionValue: 'IE' }]))).results[0].ok, false); dom.window.close();
});

test('async dynamic options and standalone accessible listbox are supported without typing or buttons', async () => {
  const { dom, doc, run } = setup();
  doc.querySelector('#application').insertAdjacentHTML('beforeend', '<div role="combobox" aria-label="Async location" aria-haspopup="listbox" aria-controls="async-list" id="async-combo" tabindex="0"></div><div role="listbox" aria-label="Preferred working pattern" id="working-pattern"><div role="option" data-value="hybrid" aria-selected="false">Hybrid</div><div role="option" data-value="remote" aria-selected="false">Remote</div></div>');
  doc.querySelector('#async-combo').addEventListener('click', () => setTimeout(() => {
    const list = doc.createElement('div'); list.id = 'async-list'; list.setAttribute('role', 'listbox'); list.innerHTML = '<div role="option" data-value="cork" aria-selected="false">Cork</div>'; doc.body.append(list);
  }, 60));
  for (const option of doc.querySelectorAll('#working-pattern [role=option]')) option.addEventListener('click', () => option.setAttribute('aria-selected', 'true'));
  const snap = await run({ action: 'scan' }); const inspected = await run(request(snap, [byLabel(snap, 'Async location')], 'inspect'));
  assert.equal(inspected.results[0].ok, true); assert.deepEqual(byLabel(inspected.snapshot, 'Async location').options.map(option => option.label), ['Cork']);
  const standalone = byLabel(inspected.snapshot, 'Preferred working pattern');
  assert.equal(standalone.unsupported, false); assert.equal((await run(request(inspected.snapshot, [action(standalone, 'Remote')]))).results[0].ok, true); dom.window.close();
});
