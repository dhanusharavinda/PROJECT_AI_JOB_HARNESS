import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export const DASHBOARD_NEXT_VERSION = '16.4.6';
const vulnerableVersion = '16.4.1';

/** This is one explicit maintenance migration, not a general dependency updater.
 * A different user pin or installed version is never overwritten. */
export function dashboardDependencyPlan(declared, installed) {
  if (declared === DASHBOARD_NEXT_VERSION && installed === DASHBOARD_NEXT_VERSION) return { action: 'current' };
  if ([vulnerableVersion, DASHBOARD_NEXT_VERSION].includes(declared) && installed === vulnerableVersion) return { action: 'patch' };
  const stable = /^(\d+)\.(\d+)\.(\d+)$/.exec(installed || '');
  const newer = stable && (Number(stable[1]) > 16 || Number(stable[1]) === 16
    && (Number(stable[2]) > 4 || Number(stable[2]) === 4 && Number(stable[3]) >= 6));
  return { action: 'preserve', warning: newer
    ? `Keeping the dashboard's existing Next selection (${declared || 'not declared'}, installed ${installed}). The automatic repair only changes exact Next 16.4.1.`
    : `The dashboard's Next selection (${declared || 'not declared'}, installed ${installed || 'missing'}) is outside the supported automatic repair. It was left unchanged; review its dependency setup before starting the dashboard.` };
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw new Error('Dashboard dependency metadata could not be read. Repair package.json or package-lock.json before continuing.', { cause: error }); }
}

/** npm's JavaScript entrypoint avoids Windows command shims and shell quoting. */
export async function dashboardNpmCli(nodePath = process.execPath) {
  const base = dirname(nodePath);
  const candidates = [
    join(base, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(base, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(base, '..', 'share', 'nodejs', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const candidate of candidates) {
    try { await access(candidate); return candidate; } catch { /* Try the next standard Node installation layout. */ }
  }
  throw new Error('The npm JavaScript launcher was not found beside Node. Repair this Node/npm installation before applying the dashboard dependency patch.');
}

export async function installDashboardNext(web) {
  const npm = await dashboardNpmCli();
  await new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [npm, 'install', '--save-exact', `next@${DASHBOARD_NEXT_VERSION}`, '--no-audit', '--no-fund'], {
      cwd: web, env: process.env, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', () => reject(new Error('Could not start npm for the dashboard dependency patch.')));
    child.once('close', code => code === 0 ? resolveRun() : reject(new Error('The dashboard dependency patch did not finish. Review npm output and retry before starting the dashboard.')));
  });
}

export async function ensureDashboardDependencies(careerOps, { install = installDashboardNext, warn = console.warn } = {}) {
  const web = join(careerOps, 'web');
  const paths = [join(web, 'package.json'), join(web, 'node_modules', 'next', 'package.json'), join(web, 'package-lock.json')];
  const [manifest, installed, lock] = await Promise.all(paths.map(readJson));
  const plan = dashboardDependencyPlan(manifest?.dependencies?.next, installed?.version);
  if (plan.action === 'preserve') { warn(plan.warning); return false; }
  if (plan.action === 'current') {
    if (lock?.packages?.['node_modules/next']?.version !== DASHBOARD_NEXT_VERSION
      || lock?.packages?.['']?.dependencies?.next !== DASHBOARD_NEXT_VERSION) {
      throw new Error('Installed Next is patched, but the dashboard lockfile disagrees. Reconcile the lockfile before starting the dashboard.');
    }
    return false;
  }
  if (![vulnerableVersion, DASHBOARD_NEXT_VERSION].includes(lock?.packages?.['node_modules/next']?.version)) {
    throw new Error('The dashboard lockfile does not match the supported Next repair. It was left unchanged; reconcile its dependency setup first.');
  }
  await install(web);
  const [afterManifest, afterInstalled, afterLock] = await Promise.all(paths.map(readJson));
  if (afterManifest?.dependencies?.next !== DASHBOARD_NEXT_VERSION || afterInstalled?.version !== DASHBOARD_NEXT_VERSION
    || afterLock?.packages?.['node_modules/next']?.version !== DASHBOARD_NEXT_VERSION
    || afterLock?.packages?.['']?.dependencies?.next !== DASHBOARD_NEXT_VERSION) {
    throw new Error('The dashboard dependency patch could not be verified. Do not start the dashboard until package.json, its lockfile and installed Next all agree.');
  }
  return true;
}
