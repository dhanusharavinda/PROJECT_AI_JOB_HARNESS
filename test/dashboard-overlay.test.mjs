import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { installDashboardOverlay } from '../src/install-dashboard-overlay.mjs';

const nav = [
  'import { Settings, CalendarClock } from "lucide-react";',
  'const NAV_ITEMS = [',
  '  { href: "/scheduled-scans", label: "Scheduled scans", icon: CalendarClock },',
  '  { href: "/pipeline", label: "Pipeline" },',
  '];',
  'export const other = "keep this";',
  '',
].join('\r\n');

const layout = [
  'import { readFollowupsEnabled } from "@/lib/followups-server";',
  'import "./globals.css";',
  'const metadata = {',
  '  title: "career-ops \u2014 official web experience",',
  '};',
  '    <>',
  '        <RouteProgressHost />',
  '        <ThemeProvider>{children}</ThemeProvider>',
  '    </>',
  '',
].join('\n');

const explorePortals = [
  'export function seedExploreFilters() {',
  '  const portals = loadYaml(path.join(careerOpsRoot(), "portals.yml"));',
  '  if (portals) {',
  '    const tf = portals.title_filter;',
  '  }',
  '}',
].join('\r\n');

const exploreView = [
  '            <DegradedCard',
  '              onRetry={() => void discover()}',
  '              companiesScanned={companiesScanned}',
  '            />',
  'function DegradedCard({',
  '  onRetry,',
  '  companiesScanned,',
  '}: {',
  '  onRetry: () => void;',
  '  companiesScanned: number;',
  '}) {',
  '    body = `The scan is capped, so it only searched ${companiesScanned.toLocaleString()}${companiesAvailable > companiesScanned ? ` of ${companiesAvailable.toLocaleString()}` : ""} companies \u2014 not the whole network. Raise scan depth (Refine search) or narrow your roles, then re-cast to look deeper.`;',
  '      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">{body}</p>',
  '      <button onClick={onRetry} className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-brand-soft px-3 py-1.5 text-sm font-medium text-brand-text">',
  '        <RotateCcw className="size-4" /> Retry the scan',
  '      </button>',
  '}',
  '<FailedCard onRetry={() => void discover()} />',
].join('\n');

const configPage = [
  'import { ConfigForm } from "@/components/config-form";',
  '',
  'export default function ConfigPage() {',
  '  return <ConfigForm />;',
  '}',
].join('\r\n');

const nativeRun = [
  'import { spawn } from "node:child_process";',
  'import fs from "node:fs";',
  'async function POST(req) {',
  '  if (!input || !requestedCliId) {',
  '    return new Response("bad input");',
  '  }',
  '  const userData = careerOpsRoot();',
  '  if (!fs.existsSync(userData)) {',
  '    return new Response("missing root");',
  '  }',
  '  const resolved = resolveCliOrFallback(requestedCliId);',
  '  if (!resolved) {',
  '    return new Response("CLI unavailable");',
  '  }',
  '  return nativeCliStream(resolved);',
  '}',
].join('\n');

const jobStore = [
  '        const cliId = await resolveCliId((stale, replacement) => {',
  '          addNotice(stale, replacement);',
  '        });',
  '        if (!cliId) {',
  '          feedback.current?.push({ ...job, status: "error" });',
  '          return;',
  '        }',
  '        return dispatchJob(opts, cliId);',
].join('\n');

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dashboard-overlay-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const checkout = join(dir, 'career-ops');
  const overlayDir = join(dir, 'overlay');
  const relativeBase = join('web', 'src');
  const overlayPage = join(overlayDir, 'web', 'app', 'events', 'page.tsx');
  const installedPage = join(checkout, relativeBase, 'app', 'events', 'page.tsx');
  const navPath = join(checkout, relativeBase, 'lib', 'nav-items.ts');
  const layoutPath = join(checkout, relativeBase, 'app', 'layout.tsx');
  const eventsPath = join(checkout, relativeBase, 'lib', 'hermes-events.mjs');
  const explorePortalsPath = join(checkout, relativeBase, 'lib', 'core', 'portals.ts');
  const exploreViewPath = join(checkout, relativeBase, 'components', 'explore', 'explorer-view.tsx');
  const configPagePath = join(checkout, relativeBase, 'app', 'config', 'page.tsx');
  const nativeRunPath = join(checkout, relativeBase, 'app', 'api', 'run', 'route.ts');
  const jobStorePath = join(checkout, relativeBase, 'components', 'jobs', 'job-store.tsx');
  for (const [path, contents] of [
    [navPath, nav],
    [layoutPath, layout],
    [explorePortalsPath, explorePortals],
    [exploreViewPath, exploreView],
    [configPagePath, configPage],
    [nativeRunPath, nativeRun],
    [jobStorePath, jobStore],
    [join(overlayDir, 'events-data.mjs'), 'export const version = 1;\n'],
    [overlayPage, 'export default function Page() { return null; }\n'],
  ]) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
  }
  return {
    overlayDir, checkout, overlayPage, installedPage, navPath, layoutPath, eventsPath,
    explorePortalsPath, exploreViewPath, configPagePath, nativeRunPath, jobStorePath,
  };
}

test('dashboard overlay adds Events and preserves original navigation, layout and line endings', async t => {
  const paths = await setup(t);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), true);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), false);
  const navText = await readFile(paths.navPath, 'utf8');
  assert.match(navText, /CalendarClock, CalendarDays/);
  assert.match(navText, /label: "Scheduled scans", icon: CalendarClock },\r\n  \{ href: "\/events", label: "Events", icon: CalendarDays },\r\n  \{ href: "\/pipeline"/);
  assert.match(navText, /export const other = "keep this"/);
  const layoutText = await readFile(paths.layoutPath, 'utf8');
  assert.match(layoutText, /import \{ LocallyNormalizedCopy \} from "@\/components\/locally-normalized-copy"/);
  assert.match(layoutText, /<LocallyNormalizedCopy \/>\n        <ThemeProvider>\{children\}/);
  assert.match(layoutText, /title: "Career Ops, local dashboard"/);
  assert.equal(await readFile(paths.installedPage, 'utf8'), await readFile(paths.overlayPage, 'utf8'));
  assert.equal(await readFile(paths.eventsPath, 'utf8'), 'export const version = 1;\n');
});

test('dashboard overlay updates files it owns without overwriting a diverging local version', async t => {
  const paths = await setup(t);
  await installDashboardOverlay(paths.checkout, paths);
  const replacement = 'export default function Page() { return "new calendar"; }\n';
  await writeFile(paths.overlayPage, replacement);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), true);
  assert.equal(await readFile(paths.installedPage, 'utf8'), replacement);
  const customised = 'export default function Page() { return "local calendar"; }\n';
  await writeFile(paths.installedPage, customised);
  await assert.rejects(installDashboardOverlay(paths.checkout, paths), /overwrite local changes/);
  assert.equal(await readFile(paths.installedPage, 'utf8'), customised);
});

test('dashboard overlay validates both anchors before writing any files', async t => {
  const paths = await setup(t);
  await writeFile(paths.layoutPath, layout.replace('<RouteProgressHost />', '<AnotherHost />'));
  await assert.rejects(installDashboardOverlay(paths.checkout, paths), /unique upstream anchor in app\/layout\.tsx/);
  assert.equal(await readFile(paths.navPath, 'utf8'), nav);
  await assert.rejects(readFile(paths.installedPage, 'utf8'), { code: 'ENOENT' });
});

test('Explore uses the configured Ireland watchlist and only increases depth for capped searches', async t => {
  const paths = await setup(t);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), true);
  const portals = await readFile(paths.explorePortalsPath, 'utf8');
  const view = await readFile(paths.exploreViewPath, 'utf8');
  assert.match(portals, /CAREER_OPS_PORTALS\?\.trim\(\);\r\n/);
  assert.match(portals, /loadYaml\(configuredPortals \|\| path\.join\(careerOpsRoot\(\), "portals.yml"\)\)/);
  assert.match(portals, /if \(configuredPortals\) filters\.sinceDays = 14;/);
  assert.match(view, /companiesScanned > 0 && capHit && filters\.limitPerAts < 500/);
  assert.match(view, /Math\.min\(500, Math\.max\(300, 2 \* filters\.limitPerAts\)\)/);
  assert.match(view, /"Search deeper" : "Search another sample" : "Retry the scan"/);
  assert.match(view, /href="\/pipeline".*See Ireland watchlist results/);
  assert.match(view, /<FailedCard onRetry=\{\(\) => void discover\(\)\} \/>/);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), false);
});

test('dashboard overlay inserts the model settings and routes PDF through the harness before checking for a native CLI', async t => {
  const paths = await setup(t);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), true);
  const config = await readFile(paths.configPagePath, 'utf8');
  const run = await readFile(paths.nativeRunPath, 'utf8');
  const store = await readFile(paths.jobStorePath, 'utf8');
  assert.match(config, /import \{ TailoringProviderPanel \} from "@\/components\/tailoring-provider-panel";\r\n/);
  assert.match(config, /<TailoringProviderPanel \/>\r\n        <JobSettingsPanel \/>\r\n        <ProjectBank \/>\r\n        <ReferralContacts \/>\r\n        <LinkedinSettingsPanel \/>\r\n      <\/div>\r\n      <ConfigForm \/>/);
  assert.match(run, /import \{ runHarnessTailoring \} from "@\/lib\/harness-tailoring-route"/);
  assert.match(run, /if \(!input \|\| \(kind !== "pdf" && !requestedCliId\)\)/);
  assert.match(run, /if \(kind === "pdf"\) return runHarnessTailoring\(\{ input, signal: req\.signal, root: userData, findReportFile \}\);\n  if \(!requestedCliId\)/);
  assert.ok(run.indexOf('if (!fs.existsSync(userData))') < run.indexOf('return runHarnessTailoring('));
  assert.ok(run.indexOf('return runHarnessTailoring(') < run.indexOf('const resolved = resolveCliOrFallback('));
  assert.match(run, /return nativeCliStream\(resolved\)/);
  assert.match(store, /const cliId = opts\.kind === "pdf" \? null : await resolveCliId/);
  assert.match(store, /if \(!cliId && opts\.kind !== "pdf"\)/);
  assert.match(store, /return dispatchJob\(opts, cliId\)/);
  assert.equal(await installDashboardOverlay(paths.checkout, paths), false);
});

test('dashboard overlay receipt tracks changes in transformed source even when installation is unchanged', async t => {
  const paths = await setup(t);
  await installDashboardOverlay(paths.checkout, paths);
  const receiptPath = join(paths.checkout, '.harness-dashboard-overlay.json');
  const previous = JSON.parse(await readFile(receiptPath, 'utf8'));
  const run = await readFile(paths.nativeRunPath, 'utf8');
  await writeFile(paths.nativeRunPath, run + '\n// Independent local change\n');
  assert.equal(await installDashboardOverlay(paths.checkout, paths), false);
  const current = JSON.parse(await readFile(receiptPath, 'utf8'));
  assert.deepEqual(previous.files, current.files);
  assert.equal(previous.transforms['app/layout.tsx'], current.transforms['app/layout.tsx']);
  assert.notEqual(previous.transforms['app/api/run/route.ts'], current.transforms['app/api/run/route.ts']);
});
