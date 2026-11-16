import { realpath } from 'node:fs/promises';
import { loadConfig } from '../src/config.mjs';
import { CoverDraftError, generateCoverDraft } from '../src/cover-letter.mjs';

const [input, reportPath, expectedRoot, company, role] = process.argv.slice(2);
const controller = new AbortController();
process.on('message', message => { if (message === 'cancel') controller.abort(); });
process.on('disconnect', () => controller.abort());
try {
  const config = loadConfig();
  if (!/^\d{1,10}$/.test(input ?? '') || !reportPath || !company || !role || !expectedRoot
    || await realpath(config.dataRoot) !== await realpath(expectedRoot)) throw new CoverDraftError('Restart the dashboard through the job harness to restore its workspace connection.');
  const draft = await generateCoverDraft({ config, reportPath, company, role, signal: controller.signal });
  console.log(JSON.stringify({ ok: true, draft }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error instanceof CoverDraftError ? error.message : 'Could not read the saved CV, profile or job description. Check those files and try again.' }));
  process.exitCode = 1;
} finally { if (process.connected) process.disconnect(); }
