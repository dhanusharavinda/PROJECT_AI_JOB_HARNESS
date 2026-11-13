import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../scripts/hermes-telegram.py', import.meta.url));

function wslPath(path) {
  if (process.platform !== 'win32') return path;
  const drivePath = /^([a-z]):[\\/](.+)$/i.exec(path);
  if (!drivePath) throw new Error('Telegram requires a local Windows drive path accessible to WSL.');
  return `/mnt/${drivePath[1].toLowerCase()}/${drivePath[2].replaceAll('\\', '/')}`;
}

function runHelper(command, args, input, timeoutMs) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error('Hermes Telegram timed out. Delivery may be uncertain.'));
    }, timeoutMs);
    child.stdout.resume();
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
    child.stdin.on('error', () => {});
    child.once('error', (error) => {
      clearTimeout(timer);
      fail(new Error(`Could not start the Hermes Telegram helper (${error.code ?? 'unknown error'}).`));
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) done();
      else fail(new Error(stderr.trim() || `Hermes Telegram helper exited ${code}.`));
    });
    child.stdin.end(input, 'utf8');
  });
}

export function makeTelegram(config = {}, run = runHelper) {
  const { wslDistribution = 'Ubuntu-24.04', wslUser = 'root', hermesPath = '/root/.local/bin/hermes',
    timeoutMs = 130_000 } = config.telegram ?? {};
  const linuxArgs = ['python3', wslPath(helper), hermesPath];
  const command = process.platform === 'win32' ? 'wsl.exe' : linuxArgs[0];
  const args = process.platform === 'win32'
    ? ['-d', wslDistribution, '-u', wslUser, '--exec', ...linuxArgs]
    : linuxArgs.slice(1);
  const invoke = (payload) => run(command, args, JSON.stringify(payload), timeoutMs);

  return {
    check: () => invoke({ operation: 'check' }),
    sendText: (text) => invoke({ operation: 'text', text }),
    sendPdf: (path, caption = '') => invoke({ operation: 'pdf', path: wslPath(resolve(path)), text: caption }),
  };
}
