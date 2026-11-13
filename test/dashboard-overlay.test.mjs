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
  for (const [path, contents] of [
    [navPath, nav],
    [layoutPath, layout],
    [join(overlayDir, 'events-data.mjs'), 'export const version = 1;\n'],
    [overlayPage, 'export default function Page() { return null; }\n'],
  ]) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
  }
  return { overlayDir, checkout, overlayPage, installedPage, navPath, layoutPath, eventsPath };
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
