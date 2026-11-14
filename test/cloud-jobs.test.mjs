import assert from 'node:assert/strict';
import test from 'node:test';
import { jobDefaults, intervalFor, parseProjectBank, validateJobSettings } from '../src/job-settings.mjs';
import { makeCloudGmail } from '../src/gmail.mjs';
import { cloudTelegram } from '../src/telegram-cloud.mjs';

test('Dublin peak hours follow daylight saving and respect the weekend setting', () => {
  assert.equal(intervalFor(jobDefaults, Date.parse('2026-07-13T05:11:00Z')), 10);
  assert.equal(intervalFor(jobDefaults, Date.parse('2026-11-16T05:11:00Z')), 60);
  assert.equal(intervalFor(jobDefaults, Date.parse('2026-11-16T12:11:00Z')), 10);
  assert.equal(intervalFor(jobDefaults, Date.parse('2026-11-14T08:00:00Z')), 60);
  assert.equal(validateJobSettings({ ...jobDefaults, secondStart: '09:00' }), null);
  assert.equal(validateJobSettings({ ...jobDefaults, dailyLimit: '5' }), null);
});

test('project bank accepts evidence links and rejects duplicate projects and unsupported URLs', () => {
  const good = 'Search | Python | Built a retrieval index | https://example.org/repo';
  assert.deepEqual(parseProjectBank(good), [{ name: 'Search', tech: 'Python', description: 'Built a retrieval index', url: 'https://example.org/repo' }]);
  assert.equal(parseProjectBank(good + '\n' + good), null);
  assert.equal(parseProjectBank(good.replace('https://', 'file://')), null);
});

test('cloud Gmail checks the intended mailbox before searching only the LinkedIn sender', async () => {
  const config = { gmail: { enabled: true }, dataRoot: 'unused' };
  const env = { CAREER_OPS_GMAIL_CLIENT_ID: 'client', CAREER_OPS_GMAIL_REFRESH_TOKEN: 'token', CAREER_OPS_GMAIL_ADDRESS: 'jobs@example.org' };
  const requests = [];
  const mock = (email) => async (url, options) => {
    requests.push(url);
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/token')) return Response.json({ access_token: 'test', scope: 'https://www.googleapis.com/auth/gmail.readonly' });
    if (url.endsWith('/profile')) return Response.json({ emailAddress: email });
    assert.equal(new URL(url).searchParams.get('q').split(' ')[0], 'from:jobalerts-noreply@linkedin.com');
    return Response.json({});
  };
  assert.deepEqual(await makeCloudGmail(config, env, mock('jobs@example.org')).collectAlerts(), { count: 0, problems: [] });
  assert.equal(requests.length, 3);
  requests.length = 0;
  const failed = await makeCloudGmail(config, env, mock('other@example.org')).collectAlerts();
  assert.equal(failed.problems.length, 1);
  assert.equal(requests.length, 2);
});

test('cloud Telegram uses a private chat and redacts failures', async () => {
  const env = { CAREER_OPS_TELEGRAM_BOT_TOKEN: '1234:fakeToken', CAREER_OPS_TELEGRAM_CHAT_ID: '42' };
  assert.throws(() => cloudTelegram({ ...env, CAREER_OPS_TELEGRAM_CHAT_ID: '-42' }), /private/);
  const adapter = cloudTelegram(env, async (url, { body }) => {
    assert.match(url, /\/sendMessage$/);
    assert.equal(body.get('chat_id'), '42');
    assert.equal(body.get('text'), 'AI Engineer');
    return Response.json({ ok: true });
  });
  await adapter.sendText('AI Engineer');
  const failure = cloudTelegram(env, async url => { throw Error(url); });
  await assert.rejects(failure.sendText('AI Engineer'), error => !error.message.includes('fakeToken'));
});
