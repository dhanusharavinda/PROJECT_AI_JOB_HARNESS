import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultOverlayDir = fileURLToPath(new URL('../overlay/', import.meta.url));
const receiptName = '.harness-dashboard-overlay.json';
const dash = '\u2014';

async function readOptional(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function filesUnder(path, names = []) {
  const files = [];
  for (const entry of await readdir(join(path, ...names), { withFileTypes: true })) {
    const relativeNames = [...names, entry.name];
    if (entry.isDirectory()) files.push(...await filesUnder(path, relativeNames));
    else if (entry.isFile()) files.push(relativeNames.join('/'));
    else throw new Error(`Unexpected dashboard overlay entry: ${relativeNames.join('/')}`);
  }
  return files;
}

function replaceAnchor(source, before, after, path) {
  const [oldCount, newCount] = [before, after].map(value => source.split(value).length - 1);
  if (oldCount === 0 && newCount === 1) return source;
  if (oldCount !== 1 || newCount !== 0) {
    throw new Error(`Dashboard overlay could not locate a unique upstream anchor in ${path}. Review the local Career Ops checkout before building.`);
  }
  return source.replace(before, after);
}

function hash(text) {
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
}

async function atomicWrite(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function installDashboardOverlay(careerOpsDir, { overlayDir = defaultOverlayDir } = {}) {
  const web = join(careerOpsDir, 'web');
  const src = join(web, 'src');
  const receiptPath = join(careerOpsDir, receiptName);
  const previousReceipt = await readOptional(receiptPath);
  const previous = previousReceipt ? JSON.parse(previousReceipt) : { version: 1, files: {} };
  if (previous.version !== 1 || !previous.files || typeof previous.files !== 'object' || Array.isArray(previous.files)) {
    throw new Error('Dashboard overlay receipt is incompatible. Review the local Career Ops checkout before building.');
  }

  const source = join(overlayDir, 'web');
  const owned = new Map([['lib/hermes-events.mjs', await readFile(join(overlayDir, 'events-data.mjs'), 'utf8')]]);
  for (const name of (await filesUnder(source)).sort()) {
    if (owned.has(name) || name === 'lib/nav-items.ts' || name === 'app/layout.tsx') {
      throw new Error(`Dashboard overlay conflicts with a managed path: ${name}`);
    }
    owned.set(name, await readFile(join(source, name), 'utf8'));
  }
  const pendingWrites = new Map();
  for (const [name, desired] of owned) {
    const path = join(src, name);
    const existing = await readOptional(path);
    if (existing !== null && hash(existing) === hash(desired)) continue;
    if (existing !== null && hash(existing) !== previous.files[name]) {
      throw new Error(`Dashboard overlay would overwrite local changes in ${name}. Review that file before building.`);
    }
    pendingWrites.set(path, desired);
  }

  const navPath = 'lib/nav-items.ts';
  const nav = await readFile(join(src, navPath), 'utf8');
  let changedNav = replaceAnchor(nav,
    'Settings, CalendarClock } from "lucide-react";',
    'Settings, CalendarClock, CalendarDays } from "lucide-react";',
    navPath,
  );
  const scansNav = '  { href: "/scheduled-scans", label: "Scheduled scans", icon: CalendarClock },';
  const navLineBreak = nav.includes('\r\n') ? '\r\n' : '\n';
  changedNav = replaceAnchor(changedNav,
    scansNav + navLineBreak + '  { href: "/pipeline",',
    scansNav + navLineBreak + '  { href: "/events", label: "Events", icon: CalendarDays },'
      + navLineBreak + '  { href: "/pipeline",',
    navPath,
  );

  const layoutPath = 'app/layout.tsx';
  const layout = await readFile(join(src, layoutPath), 'utf8');
  const layoutLineBreak = layout.includes('\r\n') ? '\r\n' : '\n';
  let changedLayout = replaceAnchor(layout,
    'import { readFollowupsEnabled } from "@/lib/followups-server";' + layoutLineBreak + 'import "./globals.css";',
    'import { readFollowupsEnabled } from "@/lib/followups-server";' + layoutLineBreak
      + 'import { LocallyNormalizedCopy } from "@/components/locally-normalized-copy";'
      + layoutLineBreak + 'import "./globals.css";',
    layoutPath,
  );
  changedLayout = replaceAnchor(changedLayout,
    `title: "career-ops ${dash} official web experience",`,
    'title: "Career Ops, local dashboard",',
    layoutPath,
  );
  changedLayout = replaceAnchor(changedLayout,
    '        <RouteProgressHost />' + layoutLineBreak + '        <ThemeProvider>',
    '        <RouteProgressHost />' + layoutLineBreak + '        <LocallyNormalizedCopy />'
      + layoutLineBreak + '        <ThemeProvider>',
    layoutPath,
  );

  if (nav !== changedNav) pendingWrites.set(join(src, navPath), changedNav);
  if (layout !== changedLayout) pendingWrites.set(join(src, layoutPath), changedLayout);
  for (const [path, contents] of pendingWrites) await atomicWrite(path, contents);

  const receipt = JSON.stringify({ version: 1, files: Object.fromEntries([...owned].map(([name, text]) => [name, hash(text)])) }) + '\n';
  if (receipt !== previousReceipt) await atomicWrite(receiptPath, receipt);
  return pendingWrites.size > 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const careerOps = process.argv[2];
    if (!careerOps) throw new Error('Usage: node src/install-dashboard-overlay.mjs <career-ops-dir>');
    console.log(JSON.stringify({ changed: await installDashboardOverlay(resolve(careerOps)) }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
