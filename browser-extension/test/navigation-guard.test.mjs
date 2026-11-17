import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { navigationGuard } from '../src/navigation-guard.mjs';

function setup(url = 'https://careers.example.com/apply') {
  const dom = new JSDOM('<form><input name="email"><button type="button" id="next">Next</button><button type="submit" id="submit">Submit application</button></form>',
    { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const calls = { submit: 0, requestSubmit: 0, fetch: 0, xhr: 0, beacon: 0, webSocket: 0,
    webSocketSend: 0, eventSource: 0, worker: 0, workerMessage: 0, sharedWorker: 0,
    serviceWorkerMessage: 0, webTransport: 0, peerConnection: 0, dataChannelSend: 0 };
  w.HTMLFormElement.prototype.submit = function () { calls.submit++; };
  w.HTMLFormElement.prototype.requestSubmit = function () { calls.requestSubmit++; };
  w.fetch = async function () { calls.fetch++; return { ok: true }; };
  w.XMLHttpRequest.prototype.send = function () { calls.xhr++; };
  Object.defineProperty(w.navigator, 'sendBeacon', { value: function () { calls.beacon++; return true; }, writable: true, configurable: true });
  for (const [name, counter, method, methodCounter] of [
    ['WebSocket', 'webSocket', 'send', 'webSocketSend'], ['EventSource', 'eventSource'],
    ['Worker', 'worker', 'postMessage', 'workerMessage'], ['SharedWorker', 'sharedWorker'],
    ['ServiceWorker', '', 'postMessage', 'serviceWorkerMessage'], ['WebTransport', 'webTransport'],
    ['RTCPeerConnection', 'peerConnection'], ['RTCDataChannel', '', 'send', 'dataChannelSend'],
  ]) {
    w[name] = function () { if (counter) calls[counter]++; };
    if (method) w[name].prototype[method] = function () { calls[methodCounter]++; };
  }
  w.eval(`globalThis.runNavigationGuard = (${navigationGuard.toString()})`);
  const run = request => JSON.parse(JSON.stringify(w.runNavigationGuard(request)));
  const install = () => run({ action: 'install', url: w.location.href });
  return { dom, w, calls, run, install };
}

test('automated Next cannot submit directly, request submission, fetch keepalive, XHR, or beacon', async () => {
  const { dom, w, calls, run, install } = setup();
  const form = w.document.querySelector('form');
  const pending = [];
  let nextRan = false;
  w.document.querySelector('#next').addEventListener('click', () => {
    nextRan = true;
    assert.throws(() => form.submit(), { name: 'SecurityError' });
    assert.throws(() => form.requestSubmit(), { name: 'SecurityError' });
    pending.push(assert.rejects(w.fetch('/final', { method: 'POST', body: 'application', keepalive: true }), { name: 'SecurityError' }));
    const xhr = new w.XMLHttpRequest();
    assert.throws(() => xhr.send('application'), { name: 'SecurityError' });
    assert.equal(w.navigator.sendBeacon('/final', 'application'), false);
    form.querySelector('input').value = 'alex@example.com';
    form.dataset.step = '2';
  });
  const guard = install();
  assert.equal(guard.installed, true);
  w.document.querySelector('#next').click();
  await Promise.all(pending);
  assert.equal(nextRan, true);
  assert.equal(form.dataset.step, '2');
  assert.equal(form.querySelector('input').value, 'alex@example.com');
  assert.equal(Object.values(calls).reduce((sum, value) => sum + value, 0), 0);
  const status = run({ action: 'status', token: guard.token, url: w.location.href });
  for (const name of ['submit', 'requestSubmit', 'fetch', 'xhr', 'beacon']) assert.equal(status.blockedCounts[name], 1);
  assert.deepEqual(status.tampered, []);
  dom.window.close();
});

test('captured submission blocks native default submission and page submit handlers', () => {
  const { dom, w, run, install } = setup();
  let submitted = 0;
  const form = w.document.querySelector('form');
  form.addEventListener('submit', event => { submitted++; event.preventDefault(); });
  const guard = install();
  const event = new w.Event('submit', { bubbles: true, cancelable: true });
  assert.equal(form.dispatchEvent(event), false);
  w.document.querySelector('#submit').click();
  assert.equal(submitted, 0);
  assert.equal(event.defaultPrevented, true);
  assert.equal(run({ action: 'status', token: guard.token, url: w.location.href }).blockedCounts.submitEvent, 2);
  dom.window.close();
});

test('existing sockets and workers, new network transports and worker creation are blocked', () => {
  const { dom, w, calls, run, install } = setup();
  const socket = new w.WebSocket('wss://careers.example.com/socket');
  const worker = new w.Worker('/worker.js');
  const serviceWorker = new w.ServiceWorker();
  const channel = new w.RTCDataChannel();
  const before = { ...calls };
  const guard = install();
  for (const operation of [() => socket.send('application'), () => worker.postMessage('application'),
    () => serviceWorker.postMessage('application'), () => channel.send('application'),
    ...['WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'WebTransport', 'RTCPeerConnection'].map(name => () => new w[name]('/send'))]) {
    assert.throws(operation, { name: 'SecurityError' });
  }
  assert.deepEqual(calls, before);
  const status = run({ action: 'status', token: guard.token, url: w.location.href });
  for (const name of ['webSocketSend', 'workerMessage', 'serviceWorkerMessage', 'dataChannelSend',
    'webSocket', 'eventSource', 'worker', 'sharedWorker', 'webTransport', 'peerConnection']) assert.equal(status.blockedCounts[name], 1);
  dom.window.close();
});

test('guard survives delayed handlers, DOM messages, user-like input and unauthenticated release', async () => {
  const { dom, w, calls, run, install } = setup();
  const guard = install();
  const key = '__applyCompanionNavigationGuard_v1';
  assert.throws(() => Object.defineProperty(w, key, { value: () => ({ installed: false }) }), TypeError);
  assert.equal(w[key]({ action: 'restore' }).installed, true);
  assert.match(run({ action: 'restore', token: 'incorrect-long-enough-token' }).error, /token/);
  w.dispatchEvent(new w.MessageEvent('message', { data: { action: 'restore', token: guard.token } }));
  w.document.body.click();
  w.document.querySelector('input').dispatchEvent(new w.Event('input', { bubbles: true }));
  await new Promise(resolve => w.setTimeout(resolve, 15));
  await assert.rejects(w.fetch('/delayed-submit'), { name: 'SecurityError' });
  assert.equal(calls.fetch, 0);
  assert.equal(run({ action: 'status', token: guard.token, url: w.location.href }).installed, true);
  assert.equal(run({ action: 'install', url: w.location.href }).token, undefined);
  dom.window.close();
});

test('explicit authenticated restoration preserves exact descriptors and manual submission', async () => {
  const { dom, w, calls, run, install } = setup();
  const properties = [[w, 'fetch'], [w, 'WebSocket'], [w.HTMLFormElement.prototype, 'submit'],
    [w.HTMLFormElement.prototype, 'requestSubmit'], [w.XMLHttpRequest.prototype, 'send'],
    [w.navigator, 'sendBeacon'], [w.Worker.prototype, 'postMessage'], [w.Element.prototype, 'attachShadow']];
  const originals = properties.map(([target, property]) => Object.getOwnPropertyDescriptor(target, property));
  const guard = install();
  const restored = run({ action: 'restore', token: guard.token });
  assert.equal(restored.restored, true);
  assert.equal(restored.installed, false);
  properties.forEach(([target, property], index) => assert.deepEqual(Object.getOwnPropertyDescriptor(target, property), originals[index]));
  const form = w.document.querySelector('form');
  form.submit();
  form.requestSubmit();
  await w.fetch('/manual');
  assert.equal(w.navigator.sendBeacon('/manual'), true);
  let submitted = 0;
  form.addEventListener('submit', event => { submitted++; event.preventDefault(); });
  form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(submitted, 1);
  for (const name of ['submit', 'requestSubmit', 'fetch', 'beacon']) assert.equal(calls[name], 1);
  dom.window.close();
});

test('guard detects page replacement of a patched API and does not silently reinstall', () => {
  const { dom, w, run, install } = setup();
  const guard = install();
  w.fetch = async () => ({ ok: true });
  const status = run({ action: 'status', token: guard.token, url: w.location.href });
  assert.equal(status.installed, true);
  assert.deepEqual(status.tampered, ['fetch']);
  assert.match(status.error, /changed navigation protection/);
  assert.deepEqual(run({ action: 'install', token: guard.token, url: w.location.href }).tampered, ['fetch']);
  dom.window.close();
});

test('same-document URL change is detected without releasing the active guard', async () => {
  const { dom, w, run, install } = setup();
  const url = w.location.href;
  const guard = install();
  w.history.pushState(null, '', '/apply/step-2');
  assert.match(run({ action: 'status', token: guard.token, url }).error, /changed/);
  await assert.rejects(w.fetch('/final'), { name: 'SecurityError' });
  assert.equal(run({ action: 'restore', token: guard.token }).restored, true);
  dom.window.close();
});

test('LinkedIn, child frames, stale URLs and active service workers refuse installation', () => {
  for (const url of ['https://linkedin.com/jobs', 'https://a.b.linkedin.com./jobs', 'file:///tmp/application.html']) {
    const fixture = setup(url);
    assert.match(fixture.install().error, /excluded/);
    fixture.dom.window.close();
  }
  const frame = setup();
  frame.dom.reconfigure({ windowTop: {} });
  assert.match(frame.install().error, /excluded/);
  frame.dom.window.close();
  const stale = setup();
  assert.match(stale.run({ action: 'install', url: 'https://careers.example.com/old' }).error, /changed/);
  stale.dom.window.close();
  const controlled = setup();
  Object.defineProperty(controlled.w.navigator, 'serviceWorker', { value: { controller: {} } });
  assert.match(controlled.install().error, /active service worker/);
  assert.equal(controlled.w.__applyCompanionNavigationGuard_v1, undefined);
  controlled.dom.window.close();
});

test('an unpatchable required API aborts installation and restores partial changes', async () => {
  const { dom, w, calls, install } = setup();
  const submit = w.HTMLFormElement.prototype.submit;
  Object.defineProperty(w.HTMLFormElement.prototype, 'requestSubmit', { configurable: false, writable: false });
  const result = install();
  assert.equal(result.installed, false);
  assert.match(result.error, /cannot replace requestSubmit/);
  assert.equal(w.HTMLFormElement.prototype.submit, submit);
  assert.equal(w.__applyCompanionNavigationGuard_v1, undefined);
  await w.fetch('/not-automating');
  assert.equal(calls.fetch, 1);
  dom.window.close();
});

test('non-composed submit events in existing and newly attached shadow roots are blocked', () => {
  const { dom, w, run, install } = setup();
  const host = w.document.createElement('div');
  w.document.body.append(host);
  const existing = host.attachShadow({ mode: 'open' });
  existing.innerHTML = '<form></form>';
  const guard = install();
  const newHost = w.document.createElement('div');
  w.document.body.append(newHost);
  const created = newHost.attachShadow({ mode: 'closed' });
  created.innerHTML = '<form></form>';
  for (const root of [existing, created]) {
    let submitted = false;
    const form = root.querySelector('form');
    form.addEventListener('submit', () => { submitted = true; });
    assert.equal(form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true, composed: false })), false);
    assert.equal(submitted, false);
  }
  assert.equal(run({ action: 'status', token: guard.token, url: w.location.href }).blockedCounts.submitEvent, 2);
  dom.window.close();
});
