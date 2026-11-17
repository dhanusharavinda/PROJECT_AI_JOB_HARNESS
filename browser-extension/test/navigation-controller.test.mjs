import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigationController } from '../src/navigation-controller.mjs';

function setup() {
  const url = 'https://careers.example.org/apply'; const documentId = 'doc-1';
  const data = {}; const log = []; let sessionRules = []; let blocked = false; let matched = false; let final = false;
  const api = {
    storage: { session: { async get(key) { return { [key]: data[key] }; }, async set(value) { Object.assign(data, value); }, async remove(key) { delete data[key]; } } },
    declarativeNetRequest: {
      async getSessionRules() { return sessionRules; },
      async updateSessionRules({ addRules = [], removeRuleIds = [] }) { log.push(addRules.length ? 'network-block' : 'network-release'); sessionRules = sessionRules.filter(rule => !removeRuleIds.includes(rule.id)).concat(addRules); },
      async getMatchedRules() { return { rulesMatchedInfo: matched ? [{ rule: { ruleId: sessionRules[0]?.id } }] : [] }; },
    },
    tabs: { async get() { return { id: 3, url, windowId: 1, index: 2 }; }, async remove() { log.push('discard-document'); }, async create() { log.push('open-fresh'); return { id: 4 }; } },
    scripting: { async executeScript({ target, world, func, args: [request] }) {
      assert.deepEqual(target.documentIds, [documentId]);
      let result;
      if (func.name === 'nextStepTask') {
        if (request.action === 'inspect-next') result = final ? { ok: false, reason: 'Final review. Submit manually.' } : { ok: true, token: 'inspection-token', candidate: { id: 'next', signature: 'current' } };
        else { assert.equal(sessionRules.length, 1); log.push('click-next'); result = { ok: true, advanced: true }; }
      } else {
        assert.equal(world, 'MAIN'); log.push(`guard-${request.action}`);
        result = request.action === 'restore' ? { restored: true } : { installed: true, token: 'guard-secret-1234567890', tampered: [], blockedCounts: { submit: request.action === 'status' && blocked ? 1 : 0 } };
      }
      return [{ frameId: 0, documentId, result }];
    } },
  };
  return { controller: createNavigationController(api), log, data, api, url, documentId,
    setBlocked(value) { blocked = value; }, setMatched(value) { matched = value; }, setFinal(value) { final = value; } };
}

test('Next installs both barriers before clicking and leaves them active after advancement', async () => {
  const f = setup();
  assert.equal((await f.controller.next(3, f.documentId, { url: f.url })).advanced, true);
  assert.deepEqual(f.log, ['network-block', 'guard-install', 'click-next', 'guard-status']);
  assert.equal((await f.controller.status(3)).guardActive, true);
  const condition = (await f.api.declarativeNetRequest.getSessionRules())[0].condition;
  assert.deepEqual(condition.tabIds, [3]);
  for (const type of ['main_frame', 'sub_frame', 'xmlhttprequest', 'ping', 'websocket', 'other']) assert.ok(condition.resourceTypes.includes(type));
  assert.equal(JSON.stringify(await f.controller.status(3)).includes('guard-secret'), false);
});
test('final or unsupported steps never click or install new barriers', async () => {
  const f = setup(); f.setFinal(true);
  const result = await f.controller.next(3, f.documentId, { url: f.url });
  assert.equal(result.ok, false); assert.deepEqual(f.log, []);
});
test('a deceptive Next attempt remains blocked even if its handler advances the DOM', async () => {
  const f = setup(); f.setBlocked(true);
  const result = await f.controller.next(3, f.documentId, { url: f.url });
  assert.equal(result.advanced, false); assert.equal(result.needsReload, true);
  assert.equal((await f.controller.resume(3)).needsReload, true);
  assert.equal(f.log.includes('network-release'), false);
  await f.controller.resume(3, true);
  assert.ok(f.log.indexOf('discard-document') < f.log.indexOf('network-release'));
  assert.ok(f.log.indexOf('network-release') < f.log.indexOf('open-fresh'));
});
test('even an apparently clean page must be discarded before unblocking delayed work', async () => {
  const f = setup(); await f.controller.next(3, f.documentId, { url: f.url });
  assert.equal((await f.controller.resume(3)).needsReload, true);
  assert.equal(f.log.includes('guard-restore'), false);
  assert.equal(f.log.includes('network-release'), false);
  await f.controller.resume(3, true);
  assert.deepEqual(f.log.slice(-3), ['discard-document', 'network-release', 'open-fresh']);
  assert.equal(f.log.filter(item => item === 'click-next').length, 1);
});

test('orphaned network rules are never removed from a live guarded document', async () => {
  const f = setup(); await f.controller.next(3, f.documentId, { url: f.url });
  delete f.data['navigationProtection:3'];
  assert.equal((await f.controller.resume(3)).needsReload, true);
  assert.equal(f.log.includes('network-release'), false);
  await f.controller.resume(3, true);
  assert.deepEqual(f.log.slice(-3), ['discard-document', 'network-release', 'open-fresh']);
});
test('missing MAIN protection or a failed network barrier never proceeds to Next', async () => {
  const f = setup(); f.api.declarativeNetRequest.updateSessionRules = async () => { throw new Error('Permission not granted'); };
  const result = await f.controller.next(3, f.documentId, { url: f.url });
  assert.equal(result.ok, false); assert.equal(f.log.includes('click-next'), false);
});
