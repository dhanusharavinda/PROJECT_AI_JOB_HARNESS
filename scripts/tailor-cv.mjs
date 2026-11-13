import { realpath } from 'node:fs/promises';
import { makeCareerOps, TailoringError } from '../src/career-ops.mjs';
import { loadConfig } from '../src/config.mjs';

const [input, reportPath, expectedRoot] = process.argv.slice(2);
const controller = new AbortController();
function cancel() {
  controller.abort(new TailoringError('CV tailoring was cancelled.'));
}

process.on('message', (message) => {
  if (message === 'cancel') cancel();
});
process.on('disconnect', cancel);

try {
  const config = loadConfig();
  if (!input || !reportPath || !expectedRoot || await realpath(config.dataRoot) !== await realpath(expectedRoot)) {
    throw new TailoringError('Restart the dashboard from the Career Ops harness to restore its workspace connection.');
  }
  const output = await makeCareerOps(config).tailorReport({
    input,
    reportPath,
    signal: controller.signal,
    onProgress: (stage) => { if (process.connected) process.send({ stage }, () => {}); },
  });
  console.log(JSON.stringify({ ok: true, ...output }));
} catch (error) {
  const isPublic = error instanceof TailoringError;
  if (!isPublic) console.error(error);
  console.log(JSON.stringify({
    ok: false,
    public: isPublic,
    error: isPublic ? error.message : 'Career Ops could not complete the CV tailoring run.',
  }));
  process.exitCode = 1;
} finally {
  if (process.connected) process.disconnect();
}
