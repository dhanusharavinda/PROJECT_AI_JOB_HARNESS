import test from 'node:test';
import assert from 'node:assert/strict';

const id = 'a'.repeat(32);
const url = 'https://careers.example.org/apply';
const snapshot = { url, token: 'doc-token', fields: [{ id: 'f1', signature: 'sig', filled: false, options: [] }] };
let listener, lastTarget, live = snapshot, tab = { id: 3, url };
globalThis.chrome = {
  storage: { local: { setAccessLevel() {} }, session: { setAccessLevel() {} } },
  action: { onClicked: { addListener() {} } },
  runtime: { id, getURL: path => `chrome-extension://${id}/${path}`, onMessage: { addListener(value) { listener = value; } } },
  tabs: { async get() { return tab; } },
  scripting: { async executeScript({ target }) { lastTarget = target; return [{ frameId: 0, documentId: 'doc-id', result: live }]; } },
};
await import('../src/background.mjs');
const sender = { id, url: `chrome-extension://${id}/panel.html?tab=3` };
const send = message => new Promise(resolve => { if (!listener(message, sender, resolve)) resolve({ ignored: true }); });
test('only exact extension panel can invoke browser actions', () => {
  for (const other of [{ ...sender, url: sender.url.replace('/panel.html', '/panel.html-evil') }, { ...sender, id: 'b'.repeat(32) },
    { ...sender, url: 'https://careers.example.org/panel.html' }]) assert.equal(listener({ action: 'scan', tabId: 3 }, other, () => {}), false);
});
test('scan and planning validation bind to the observed document and preserve current fields', async () => {
  const scan = await send({ action: 'scan', tabId: 3 });
  assert.equal(scan.documentId, 'doc-id'); assert.deepEqual(lastTarget, { tabId: 3, frameIds: [0] });
  const request = { action: 'validate-context', tabId: 3, documentId: 'doc-id', request: { snapshot } };
  assert.deepEqual(await send(request), { ok: true });
  assert.deepEqual(lastTarget, { tabId: 3, documentIds: ['doc-id'] });
  live = { ...snapshot, fields: [{ ...snapshot.fields[0], filled: true }] };
  assert.match((await send(request)).error, /form changed/); live = snapshot;
  assert.match((await send({ ...request, documentId: null })).error, /Page changed/);
});
test('LinkedIn and pending navigation are blocked before page injection', async () => {
  const prior = lastTarget;
  for (const next of ['https://linkedin.com/jobs', 'https://www.linkedin.com/jobs', 'https://ie.linkedin.com./jobs']) {
    tab = { id: 3, url: next }; assert.match((await send({ action: 'scan', tabId: 3 })).error, /excluded/);
    assert.equal(lastTarget, prior);
  }
  tab = { id: 3, url, pendingUrl: 'https://other.example.org' };
  assert.match((await send({ action: 'scan', tabId: 3 })).error, /Navigation/);
  tab = { id: 3, url };
});
