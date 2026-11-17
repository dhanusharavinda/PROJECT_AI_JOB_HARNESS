import test from 'node:test';
import assert from 'node:assert/strict';
import { isApplicationAssistantBridgeRequest as allowed } from '../overlay/web/lib/application-assistant-proxy.mjs';

const request = { pathname: '/api/application-assistant', host: '127.0.0.1:3011', origin: `chrome-extension://${'a'.repeat(32)}`,
  authorization: `Bearer ${'b'.repeat(43)}`, method: 'POST' };
test('extension dispatch is scoped to the token-protected loopback bridge only', () => {
  assert.equal(allowed(request), true);
  assert.equal(allowed({ ...request, origin: null, claimedOrigin: request.origin }), true);
  assert.equal(allowed({ ...request, method: 'OPTIONS', authorization: null }), true);
  for (const patch of [{ pathname: '/api/run' }, { pathname: '/api/application-assistant/anything' }, { host: 'example.org' },
    { host: '127.0.0.1:3012' }, { origin: 'https://evil.example' }, { origin: 'null', claimedOrigin: request.origin },
    { authorization: '' }, { method: 'DELETE' }, { claimedOrigin: `chrome-extension://${'b'.repeat(32)}` }]) {
    assert.equal(allowed({ ...request, ...patch }), false, JSON.stringify(patch));
  }
});
