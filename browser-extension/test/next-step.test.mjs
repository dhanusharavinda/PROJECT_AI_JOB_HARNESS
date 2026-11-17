import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { nextStepTask } from '../src/next-step.mjs';
import { navigationGuard } from '../src/navigation-guard.mjs';

const html = await readFile(new URL('../fixtures/wizard.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../fixtures/wizard.js', import.meta.url), 'utf8');
function setup(url = 'https://careers.example.com/application') {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getClientRects = function () { return [{ width: 100, height: 30 }]; };
  dom.window.eval(script); dom.window.eval(`globalThis.runNextStepTask = (${nextStepTask.toString()})`);
  const doc = dom.window.document;
  doc.querySelector('#first-name').value = 'Alex'; doc.querySelector('#email').value = 'alex@example.com';
  const run = async request => JSON.parse(JSON.stringify(await dom.window.runNextStepTask(request)));
  const inspect = () => run({ action: 'inspect-next', url: dom.window.location.href });
  const advance = observation => run({ action: 'next', url: observation.url, token: observation.token, candidate: observation.candidate });
  return { dom, doc, run, inspect, advance };
}

test('serialized function advances one verified client-side step and stops for required fields and final submission', async () => {
  const { dom, doc, inspect, advance } = setup();
  const first = await inspect(); assert.equal(first.ok, true); assert.equal(first.step.index, 1);
  const second = await advance(first); assert.equal(second.ok, true); assert.equal(second.advanced, true); assert.equal(second.step.index, 2);
  assert.equal(second.inspection.ok, false); assert.match(second.inspection.reason, /required fields/); assert.equal(dom.window.wizardState.clicks, 1);
  doc.querySelector('#website').value = 'https://example.com';
  const third = await advance(await inspect()); assert.equal(third.ok, true); assert.equal(third.step.index, 3); assert.equal(third.inspection.ok, false);
  assert.equal(dom.window.wizardState.clicks, 2); assert.equal(dom.window.wizardState.submits, 0); assert.equal(doc.querySelector('#declaration').checked, false);
  dom.window.close();
});

test('immutable action and candidate schemas reject caller-defined policies and selectors', async () => {
  const { dom, run, inspect } = setup(); const observation = await inspect();
  for (const request of [
    { action: 'submit', url: observation.url },
    { action: 'inspect-next', url: observation.url, allowedLabels: ['Submit'] },
    { action: 'next', url: observation.url, token: observation.token, candidate: observation.candidate, actions: ['submit'] },
    { action: 'next', url: observation.url, token: observation.token, candidate: { ...observation.candidate, selector: '#send-application' } },
  ]) assert.equal((await run(request)).ok, false);
  assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
});

test('LinkedIn including dotted subdomains, child frames and changed URLs cannot inspect or advance', async () => {
  for (const url of ['https://linkedin.com/jobs', 'https://x.linkedin.com./jobs']) {
    const { dom, inspect } = setup(url); assert.match((await inspect()).reason, /excluded/); dom.window.close();
  }
  const { dom, inspect, advance } = setup(); const snap = await inspect();
  dom.reconfigure({ url: 'https://careers.example.com/other' }); assert.match((await advance(snap)).reason, /changed/);
  dom.reconfigure({ windowTop: {} }); assert.match((await inspect()).reason, /excluded/); dom.window.close();
});

test('an active or unreadable service worker refuses inspection before a candidate is recorded', async () => {
  for (const descriptor of [
    { configurable: true, value: { controller: {} } },
    { configurable: true, get() { throw new Error('Unavailable'); } },
  ]) {
    const { dom, inspect } = setup(); Object.defineProperty(dom.window.navigator, 'serviceWorker', descriptor);
    const result = await inspect(); assert.equal(result.ok, false); assert.match(result.reason, /service worker/i);
    assert.equal(result.candidate, undefined); assert.equal(dom.window.__applyCompanionNext_v1, undefined); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
  }
});

test('a service worker gaining control after inspection prevents Next before the click', async () => {
  const { dom, inspect, advance } = setup(); const observation = await inspect();
  Object.defineProperty(dom.window.navigator, 'serviceWorker', { configurable: true, value: { controller: {} } });
  const result = await advance(observation); assert.equal(result.ok, false); assert.equal(result.clicked, false); assert.match(result.reason, /service worker/i);
  assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
});

test('candidate token, signature, element identity and stepper fingerprint are observed-state requirements', async () => {
  for (const mutate of [
    ({ snap }) => { snap.token = 'stale'; },
    ({ snap }) => { snap.candidate.signature += 'stale'; },
    ({ snap }) => { snap.candidate.stepperFingerprint += 'stale'; },
    ({ doc }) => { const button = doc.querySelector('#next-step'); button.replaceWith(button.cloneNode(true)); },
    ({ doc }) => { doc.querySelector('#stage-details').textContent = 'Changed stage'; },
    ({ doc }) => { doc.querySelector('#next-step').name = 'changed'; },
  ]) {
    const context = setup(); const snap = await context.inspect(); mutate({ ...context, snap });
    assert.equal((await context.advance(snap)).ok, false); assert.equal(context.dom.window.wizardState.clicks, 0); context.dom.window.close();
  }
});

test('Next is never a submit, default-submit, reset, link, or generic role button', async () => {
  for (const markup of ['<button id="next-step">Next</button>', '<button type="submit" id="next-step">Next</button>', '<input type="submit" id="next-step" value="Next">', '<button type="reset" id="next-step">Next</button>', '<a href="#details-panel" id="next-step">Next</a>', '<div role="button" id="next-step">Next</div>']) {
    const { dom, doc, inspect } = setup(); doc.querySelector('#next-step').outerHTML = markup;
    assert.equal((await inspect()).ok, false); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
  }
});

test('all visible and accessible labels and final identifiers are checked', async () => {
  for (const mutate of [
    button => { button.textContent = 'Submit'; button.setAttribute('aria-label', 'Next'); },
    button => { button.setAttribute('aria-label', 'Send application'); },
    button => { button.id = 'nextSubmit'; },
    button => { button.id = 'nextsubmit'; },
    button => { button.name = 'finishApplication'; },
    button => { button.title = 'Complete'; },
    button => { button.setAttribute('data-action', 'confirm'); },
    button => { button.setAttribute('formaction', '/applications'); },
    button => { button.insertAdjacentHTML('beforebegin', '<p>Please confirm the application before continuing.</p>'); },
  ]) {
    const { dom, doc, inspect } = setup(); mutate(doc.querySelector('#next-step'));
    assert.equal((await inspect()).ok, false); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
  }
  for (const text of ['Next', 'Next step', 'Continue']) {
    const { dom, doc, inspect } = setup(); doc.querySelector('#next-step').textContent = text; assert.equal((await inspect()).ok, true); dom.window.close();
  }
});

test('hidden, disabled and ambiguous visible enabled controls remain unsupported', async () => {
  for (const mutate of [
    button => { button.hidden = true; }, button => { button.disabled = true; }, button => { button.setAttribute('aria-disabled', 'true'); },
    button => { button.style.opacity = '0'; }, button => { button.parentElement.hidden = true; },
    button => { button.insertAdjacentHTML('afterend', '<button type="button">Continue</button>'); },
  ]) {
    const { dom, doc, inspect } = setup(); mutate(doc.querySelector('#next-step'));
    assert.equal((await inspect()).ok, false); dom.window.close();
  }
  const { dom, doc, inspect } = setup();
  doc.querySelector('#next-step').insertAdjacentHTML('afterend', '<button type="button" hidden>Next</button><button type="button" disabled>Continue</button>');
  assert.equal((await inspect()).ok, true); dom.window.close();
});

test('missing, ambiguous, nested or unlinked step evidence does not authorize Next', async () => {
  for (const mutate of [
    doc => doc.querySelector('ol').remove(),
    doc => doc.querySelector('#stage-profile').removeAttribute('aria-current'),
    doc => doc.querySelector('#stage-details').setAttribute('aria-current', 'step'),
    doc => doc.querySelector('#stage-details').removeAttribute('aria-controls'),
    doc => doc.querySelector('#stage-details').setAttribute('aria-controls', 'profile-panel'),
    doc => { doc.querySelector('#details-panel').hidden = false; },
    doc => doc.body.append(doc.querySelector('ol')),
    doc => doc.querySelector('#wizard').append(doc.querySelector('#next-step')),
  ]) {
    const { dom, doc, inspect } = setup(); mutate(doc); assert.equal((await inspect()).ok, false); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
  }
});

test('an explicit linked tablist is recognized and the last step cannot authorize Next', async () => {
  const { dom, doc, inspect } = setup(); const list = doc.querySelector('ol'); list.setAttribute('role', 'tablist');
  for (const step of list.children) { step.setAttribute('role', 'tab'); step.setAttribute('aria-selected', step.hasAttribute('aria-current') ? 'true' : 'false'); step.removeAttribute('aria-current'); }
  assert.equal((await inspect()).ok, true);
  doc.querySelector('#stage-profile').setAttribute('aria-selected', 'false'); doc.querySelector('#profile-panel').hidden = true;
  doc.querySelector('#stage-review').setAttribute('aria-selected', 'true'); doc.querySelector('#review-panel').hidden = false;
  doc.querySelector('#review-panel').append(doc.querySelector('#next-step'));
  const final = await inspect(); assert.equal(final.ok, false); assert.match(final.reason, /final step/); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
});

test('native required, invalid optional values, inferred required, file and radio validity block advancement', async () => {
  for (const markup of [
    '<label>Missing<input required></label>', '<label>Optional email<input type="email" value="invalid"></label>',
    '<label>Required answer<input></label>', '<label>Upload<input type="file" required></label>',
    '<label>Choice<input type="radio" name="choice" required></label>', '<label>Terms<input type="checkbox" required></label>',
  ]) {
    const { dom, doc, inspect } = setup(); doc.querySelector('#profile-panel').insertAdjacentHTML('afterbegin', markup);
    const result = await inspect(); assert.equal(result.ok, false); assert.ok(result.blockers.length); dom.window.close();
  }
});

test('ARIA required custom controls, unknown required controls and visible errors block unless verifiable', async () => {
  for (const markup of [
    '<div role="combobox" aria-required="true" aria-label="Office"></div>',
    '<div role="combobox" aria-required="true" aria-label="Office" aria-valuetext="Choose one"></div>',
    '<div role="checkbox" aria-required="true" aria-label="Acknowledgement" aria-checked="false"></div>',
    '<div aria-required="true" aria-label="Unknown widget">Already filled</div>',
    '<p role="alert">Enter a valid answer</p>', '<input aria-invalid="true" value="bad">',
  ]) {
    const { dom, doc, inspect } = setup(); doc.querySelector('#profile-panel').insertAdjacentHTML('afterbegin', markup);
    assert.equal((await inspect()).ok, false); dom.window.close();
  }
  const { dom, doc, inspect } = setup(); doc.querySelector('#profile-panel').insertAdjacentHTML('afterbegin', '<div role="combobox" aria-required="true" aria-label="Office" aria-valuetext="Dublin"></div>');
  assert.equal((await inspect()).ok, true); dom.window.close();
});

test('changed required values or validation errors after inspection prevent the click', async () => {
  const { dom, doc, inspect, advance } = setup(); const observation = await inspect(); doc.querySelector('#email').value = '';
  assert.equal((await advance(observation)).ok, false); assert.equal(dom.window.wizardState.clicks, 0); dom.window.close();
});

test('one click is consumed even when the handler fails to expose a successor', async () => {
  const { dom, doc, inspect, advance } = setup(); const button = doc.querySelector('#next-step'); const copy = button.cloneNode(true); button.replaceWith(copy);
  let clicks = 0; copy.addEventListener('click', () => clicks++);
  const observation = await inspect(); const result = await advance(observation);
  assert.equal(result.clicked, true); assert.equal(result.advanced, false); assert.equal(clicks, 1);
  assert.equal((await advance(observation)).clicked, false); assert.equal((await inspect()).ok, false); assert.equal(clicks, 1); dom.window.close();
});

test('a deceptive Next requestSubmit handler is locally fenced and no progress is reported', async () => {
  const { dom, inspect, advance } = setup('https://careers.example.com/application?mode=deceptive');
  const result = await advance(await inspect()); assert.equal(result.ok, false); assert.equal(result.clicked, true); assert.equal(result.advanced, false);
  assert.match(result.reason, /submission attempt was blocked/); assert.equal(dom.window.wizardState.submits, 0); assert.equal(dom.window.wizardState.step, 1); dom.window.close();
});

test('a synchronous URL mutation stops progress without a second click', async () => {
  const { dom, doc, inspect, advance } = setup(); doc.querySelector('#next-step').addEventListener('click', () => dom.reconfigure({ url: 'https://linkedin.com/jobs' }));
  const result = await advance(await inspect()); assert.equal(result.ok, false); assert.equal(result.clicked, true); assert.equal(dom.window.wizardState.clicks, 1); dom.window.close();
});

test('joint MAIN guard and Next inspection allow the explicit client-side wizard', async () => {
  const { dom, inspect, advance } = setup();
  dom.window.eval(`globalThis.runNavigationGuard = (${navigationGuard.toString()})`);
  const guard = dom.window.runNavigationGuard({ action: 'install', url: dom.window.location.href });
  assert.equal(guard.installed, true);
  const result = await advance(await inspect()); assert.equal(result.ok, true); assert.equal(result.step.index, 2);
  const status = dom.window.runNavigationGuard({ action: 'status', url: dom.window.location.href, token: guard.token });
  assert.equal(Object.values(status.blockedCounts).reduce((sum, count) => sum + count, 0), 0);
  assert.equal(status.installed, true); assert.equal(dom.window.wizardState.submits, 0); dom.window.close();
});

test('joint MAIN guard catches a deceptive Next requestSubmit before any submission reaches the page', async () => {
  const { dom, inspect, advance } = setup('https://careers.example.com/application?mode=deceptive');
  dom.window.addEventListener('error', event => event.preventDefault());
  dom.window.eval(`globalThis.runNavigationGuard = (${navigationGuard.toString()})`);
  const guard = dom.window.runNavigationGuard({ action: 'install', url: dom.window.location.href }); assert.equal(guard.installed, true);
  const result = await advance(await inspect()); assert.equal(result.ok, false); assert.equal(result.clicked, true);
  const status = dom.window.runNavigationGuard({ action: 'status', url: dom.window.location.href, token: guard.token });
  assert.equal(status.blockedCounts.requestSubmit, 1); assert.equal(dom.window.wizardState.submits, 0); assert.equal(dom.window.wizardState.step, 1);
  assert.equal(status.installed, true); dom.window.close();
});
