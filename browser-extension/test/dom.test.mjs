import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { pageTask } from '../src/page-task.mjs';
import { buildPlan } from '../src/core.mjs';
const html = await readFile(new URL('../fixtures/application.html', import.meta.url), 'utf8');
function setup(url = 'https://careers.example.com/apply') {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getClientRects = function () { return this.style.display === 'none' ? [] : [{ width: 100, height: 30 }]; };
  dom.window.eval(`globalThis.runPageTask = (${pageTask.toString()})`);
  return { dom, run: request => { const result = dom.window.runPageTask(request); return result?.then ? result.then(value => JSON.parse(JSON.stringify(value))) : JSON.parse(JSON.stringify(result)); } };
}
function action(field, value, optionValue) { return { id: field.id, signature: field.signature, value, optionValue }; }
test('realistic DOM fixture maps contacts, fills radio/select only when chosen, leaves submit/consent alone', async () => {
  const { dom, run } = setup(); const doc = dom.window.document;
  let submitCount = 0; let clicks = 0; doc.addEventListener('submit', event => { submitCount++; event.preventDefault(); }); doc.addEventListener('click', () => clicks++);
  const snap = await run({ action: 'scan' });
  assert.equal(snap.fields.some(field => /submit/i.test(field.label)), false);
  const plan = buildPlan(snap, { profile: { firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', country: 'Ireland' }, answers: [] });
  const contacts = plan.filter(field => field.status === 'proposed').map(field => action(field, field.value, field.optionValue));
  const radio = snap.fields.find(field => field.type === 'radio'); const consent = snap.fields.find(field => field.type === 'checkbox');
  const result = await run({ action: 'fill', token: snap.token, url: snap.url, actions: [...contacts, action(radio, 'Yes', 'yes'), action(consent, true)] });
  assert.equal(result.results.filter(item => item.ok).length, 5);
  assert.equal(doc.querySelector('#first').value, 'Alex'); assert.equal(doc.querySelector('#country').value, 'IE'); assert.equal(doc.querySelector('[name=work][value=yes]').checked, true);
  assert.equal(doc.querySelector('#consent').checked, false); assert.equal(submitCount, 0); assert.equal(clicks, 0); dom.window.close();
});
test('stale URL, document token, relabelled fields and user prefill are fenced', async () => {
  const { dom, run } = setup(); const snap = await run({ action: 'scan' }); const first = snap.fields[0]; const req = { action: 'fill', token: snap.token, url: snap.url, actions: [action(first, 'Alex')] };
  assert.match((await run({ ...req, token: 'wrong' })).error, /changed/);
  dom.window.document.querySelector('#first').setAttribute('aria-label', 'Expected salary'); assert.equal((await run(req)).results[0].ok, false);
  dom.window.document.querySelector('#first').removeAttribute('aria-label'); dom.window.document.querySelector('#first').value = 'Manual value'; assert.equal((await run(req)).results[0].ok, false);
  dom.reconfigure({ url: 'https://careers.example.com/other' }); assert.match((await run(req)).error, /changed/); dom.window.close();
});
test('LinkedIn is refused before scans and after navigation; child frame refused', async () => {
  for (const url of ['https://linkedin.com', 'https://a.b.linkedin.com./']) { const { dom, run } = setup(url); assert.match((await run({ action: 'scan' })).error, /excluded/); dom.window.close(); }
  const { dom, run } = setup(); const snap = await run({ action: 'scan' }); dom.reconfigure({ url: 'https://www.linkedin.com/jobs' });
  assert.match((await run({ action: 'fill', url: snap.url, token: snap.token, actions: [] })).error, /excluded/); dom.window.close();
  const frame = setup(); frame.dom.reconfigure({ windowTop: {} }); assert.match((await frame.run({ action: 'scan' })).error, /excluded/); frame.dom.window.close();
});
test('new questions appear on rescan and hidden/password/iframe fields are excluded', async () => {
  const { dom, run } = setup(); const before = await run({ action: 'scan' });
  dom.window.document.body.insertAdjacentHTML('beforeend', '<label>Notice period<input id="new"></label><input type="password"><input type="hidden"><iframe src="about:blank"></iframe><label style="display:none">Hidden email<input style="display:none"></label>');
  const after = await run({ action: 'scan' }); assert.equal(after.fields.length, before.fields.length + 1); assert.equal(after.frameCount, 1); assert.equal(after.fields.at(-1).label, 'Notice period'); dom.window.close();
});
test('resume rejected for wrong accept type without changing file input', async () => {
  const { dom, run } = setup(); dom.window.document.querySelector('#resume').accept = '.docx';
  const snap = await run({ action: 'scan' }); const file = snap.fields.find(field => field.type === 'file');
  const result = await run({ action: 'fill', token: snap.token, url: snap.url, actions: [{ ...action(file, 'cv.pdf'), file: { name: 'cv.pdf', type: 'application/pdf', base64: 'UERG' } }] });
  assert.equal(result.results[0].ok, false); assert.match(result.results[0].reason, /not accepted/); assert.equal(dom.window.document.querySelector('#resume').files.length, 0); dom.window.close();
});
test('synchronous HTML submit caused by input event is blocked during fill, manual submit after is available', async () => {
  const { dom, run } = setup(); const doc = dom.window.document; const snap = await run({ action: 'scan' }); let reached = 0;
  doc.querySelector('form').addEventListener('submit', event => { reached++; event.preventDefault(); });
  doc.querySelector('#first').addEventListener('input', () => doc.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
  await run({ action: 'fill', token: snap.token, url: snap.url, actions: [action(snap.fields[0], 'Alex')] }); assert.equal(reached, 0);
  doc.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); assert.equal(reached, 1); dom.window.close();
});
