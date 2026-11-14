import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, root } from '../src/config.mjs';

const pin = '3c376d26af2fd5b89b73458b17af7321352b6e21';
const config = loadConfig();
const { careerOps, dataRoot } = config;
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && command === npm });
  if (result.status !== 0) throw new Error(`${command} could not complete the cloud setup step.`);
}
try {
  mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
  if (!existsSync(join(careerOps, '.git'))) {
    run('git', ['clone', 'https://github.com/career-ops-hq/career-ops.git', careerOps]);
    run('git', ['checkout', '--detach', pin], careerOps);
  }
  const version = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: careerOps, encoding: 'utf8' });
  if (version.stdout?.trim() !== pin) throw new Error('The Career Ops checkout does not match the supported revision.');
  run(npm, ['install', '--package-lock=false', '--no-audit', '--no-fund'], careerOps);
  run(npm, ['ci', '--no-audit', '--no-fund'], join(careerOps, 'web'));
  run(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], careerOps);
  console.log('Cloud worker dependencies installed. Configure the private workspace and run the scan-only check.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
