import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function loadConfig() {
  const defaults = JSON.parse(readFileSync(resolve(root, 'config/harness.example.json'), 'utf8'));
  const localPath = process.env.JOB_HARNESS_CONFIG || resolve(root, 'private/harness.json');
  let local = {};
  try {
    local = JSON.parse(readFileSync(localPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' || process.env.JOB_HARNESS_CONFIG) throw error;
  }
  const config = { ...defaults, ...local,
    telegram: { ...defaults.telegram, ...local.telegram },
    gmail: { ...defaults.gmail, ...local.gmail }
  };
  for (const key of ['careerOps', 'dataRoot', 'stateDir', 'fastPortals', 'eventsInbox']) {
    config[key] = resolve(root, config[key]);
  }
  if (config.codex && (isAbsolute(config.codex) || /[/\\]/.test(config.codex))) {
    config.codex = resolve(root, config.codex);
  }
  if (!(Number.isFinite(config.minScore) && config.minScore >= 1 && config.minScore <= 5)) {
    throw new Error('minScore must be between 1 and 5');
  }
  for (const key of ['broadEveryMinutes', 'broadMaxMinutes', 'jobsPerTick', 'maxAttempts', 'dashboardPort']) {
    if (!Number.isSafeInteger(config[key]) || config[key] < 1) {
      throw new Error(`${key} must be a positive integer`);
    }
  }
  if (config.dashboardPort > 65535) throw new Error('dashboardPort is out of range');
  if (typeof config.gmail.enabled !== 'boolean' || typeof config.gmail.eventbriteEnabled !== 'boolean'
    || !Number.isSafeInteger(config.gmail.intervalMinutes)
    || config.gmail.intervalMinutes < 5) throw new Error('Gmail needs enabled true or false and an interval of at least five minutes');
  return config;
}
