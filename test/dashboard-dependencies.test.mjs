import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { dashboardDependencyPlan, dashboardNpmCli, ensureDashboardDependencies } from '../src/dashboard-dependencies.mjs';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-deps-'));
  await mkdir(join(root, 'web', 'node_modules', 'next'), { recursive: true });
  return root;
}
async function metadata(root, version, declared = version) {
  const web = join(root, 'web');
  await Promise.all([
    writeFile(join(web, 'package.json'), JSON.stringify({ dependencies: { next: declared, react: '19.2.5' } })),
    writeFile(join(web, 'node_modules', 'next', 'package.json'), JSON.stringify({ version })),
    writeFile(join(web, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { next: declared } }, 'node_modules/next': { version } } })),
  ]);
}

test('exact vulnerable version is repaired once, with install and lock verification', async () => {
  const root = await fixture();
  try {
    await metadata(root, '16.4.1');
    let installs = 0;
    const install = async web => { assert.equal(web, join(root, 'web')); installs++; await metadata(root, '16.4.6'); };
    assert.equal(await ensureDashboardDependencies(root, { install }), true);
    assert.equal(await ensureDashboardDependencies(root, { install }), false);
    assert.equal(installs, 1);
    assert.equal(JSON.parse(await readFile(join(root, 'web', 'package.json'), 'utf8')).dependencies.react, '19.2.5');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('higher versions and different user pins stay unchanged with an honest notice', async () => {
  const root = await fixture();
  try {
    for (const [installed, declared] of [['16.4.7', '16.4.7'], ['17.0.0', '17.0.0'], ['16.4.1', '^16.4.1'], ['16.3.1', '16.3.1']]) {
      await metadata(root, installed, declared);
      const warnings = [];
      assert.equal(await ensureDashboardDependencies(root, { install: () => assert.fail('Must not install'), warn: message => warnings.push(message) }), false);
      assert.equal(warnings.length, 1);
      assert.equal(JSON.parse(await readFile(join(root, 'web', 'package.json'), 'utf8')).dependencies.next, declared);
    }
    assert.equal(dashboardDependencyPlan('16.4.6', '16.4.1').action, 'patch');
    assert.equal(dashboardDependencyPlan('16.4.1', undefined).action, 'preserve');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('failed or incomplete npm installs cannot be reported as a successful patch', async () => {
  const root = await fixture();
  try {
    await metadata(root, '16.4.1');
    await assert.rejects(ensureDashboardDependencies(root, { install: async () => {} }), /could not be verified/);
    await assert.rejects(ensureDashboardDependencies(root, { install: async () => { throw new Error('npm failed'); } }), /npm failed/);
    await metadata(root, '16.4.6');
    await writeFile(join(root, 'web', 'package-lock.json'), '{}');
    await assert.rejects(ensureDashboardDependencies(root), /lockfile disagrees/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('npm launcher resolves the native JavaScript entrypoint without a shell shim', async () => {
  const root = await fixture();
  try {
    const directory = join(root, 'node_modules', 'npm', 'bin');
    await mkdir(directory, { recursive: true });
    const cli = join(directory, 'npm-cli.js');
    await writeFile(cli, '');
    assert.equal(await dashboardNpmCli(join(root, 'node.exe')), cli);
  } finally { await rm(root, { recursive: true, force: true }); }
});
