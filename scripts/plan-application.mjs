import { realpath } from 'node:fs/promises';
import { loadConfig } from '../src/config.mjs';
import { ApplicationAssistantError, generateApplicationPlan } from '../src/application-assistant.mjs';

const controller = new AbortController();
process.on('disconnect', () => controller.abort());
process.on('message', message => { if (message === 'cancel') controller.abort(); });
const initial = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new ApplicationAssistantError('Application context was not received.')), 5000);
  const receive = message => {
    if (message?.type !== 'plan') return;
    clearTimeout(timer); process.off('message', receive); resolve(message.input);
  };
  process.on('message', receive);
});
try {
  const input = await initial;
  const config = loadConfig();
  const expectedRoot = process.argv[2];
  if (!expectedRoot || await realpath(config.dataRoot) !== await realpath(expectedRoot)) throw new ApplicationAssistantError('Restart the dashboard through the job harness to restore its workspace connection.');
  const plan = await generateApplicationPlan({ config, input, signal: controller.signal });
  console.log(JSON.stringify({ ok: true, plan }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error instanceof ApplicationAssistantError ? error.message : 'Application planning failed. Check the selected model and reviewed profile, then try again.' }));
  process.exitCode = 1;
} finally { if (process.connected) process.disconnect(); }
