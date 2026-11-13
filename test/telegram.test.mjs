import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { makeTelegram } from '../src/telegram.mjs';

test('Telegram adapter passes only the operation, text and attachment path to Hermes', async () => {
  const calls = [];
  const telegram = makeTelegram({}, async (command, args, input) => {
    calls.push({ command, args, payload: JSON.parse(input) });
  });
  await telegram.check();
  await telegram.sendText('Role available');
  await telegram.sendPdf('Tailored CV.pdf', 'Role link');
  assert.deepEqual(calls.map(call => call.payload.operation), ['check', 'text', 'pdf']);
  assert.equal(calls[1].payload.text, 'Role available');
  assert.match(calls[2].payload.path, /\/Tailored CV\.pdf$/);
  assert.equal(calls[2].payload.text, 'Role link');
  for (const call of calls) assert.match(call.args.join(' '), /hermes-telegram\.py/);
});

test('Hermes bridge handles recipient checks, PDF staging and delivery receipts', () => {
  const suite = fileURLToPath(new URL('./telegram_bridge_test.py', import.meta.url));
  const commands = process.platform === 'win32' ? ['python', 'py'] : ['python3'];
  for (const command of commands) {
    const result = spawnSync(command, ['-B', suite], { encoding: 'utf8', timeout: 15_000 });
    if (result.error?.code === 'ENOENT') continue;
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return;
  }
  assert.fail('Python 3 is required to run the Hermes delivery bridge tests.');
});
