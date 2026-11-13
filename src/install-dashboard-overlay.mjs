import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultOverlayDir = fileURLToPath(new URL('../overlay/', import.meta.url));
const receiptName = '.harness-dashboard-overlay.json';
const dash = '\u2014';
const explorePortalsPath = 'lib/core/portals.ts';
const exploreViewPath = 'components/explore/explorer-view.tsx';
const configPagePath = 'app/config/page.tsx';
const nativeRunPath = 'app/api/run/route.ts';
const jobStorePath = 'components/jobs/job-store.tsx';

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

function installExploreDefaults(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return replaceAnchor(source,
    ['  const portals = loadYaml(path.join(careerOpsRoot(), "portals.yml"));', '  if (portals) {'].join(newline),
    [
      '  const configuredPortals = process.env.CAREER_OPS_PORTALS?.trim();',
      '  const portals = loadYaml(configuredPortals || path.join(careerOpsRoot(), "portals.yml"));',
      '  if (portals) {',
      '    if (configuredPortals) filters.sinceDays = 14;',
    ].join(newline),
    explorePortalsPath,
  );
}

function installExploreActions(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return [
    [
      ['            <DegradedCard', '              onRetry={() => void discover()}'],
      [
        '            <DegradedCard',
        '              limitPerAts={filters.limitPerAts}',
        '              onRetry={() => {',
        '                if (companiesScanned > 0 && capHit && filters.limitPerAts < 500) {',
        '                  setFilters({ ...filters, limitPerAts: Math.min(500, Math.max(300, 2 * filters.limitPerAts)) });',
        '                }',
        '                void discover();',
        '              }}',
      ],
    ],
    [
      ['function DegradedCard({', '  onRetry,', '  companiesScanned,'],
      ['function DegradedCard({', '  onRetry,', '  limitPerAts,', '  companiesScanned,'],
    ],
    [
      ['  onRetry: () => void;', '  companiesScanned: number;'],
      ['  onRetry: () => void;', '  limitPerAts: number;', '  companiesScanned: number;'],
    ],
    [
      [
        `    body = \`The scan is capped, so it only searched \${companiesScanned.toLocaleString()}\${companiesAvailable > companiesScanned ? \` of \${companiesAvailable.toLocaleString()}\` : ""} companies ${dash} not the whole network. Raise scan depth (Refine search) or narrow your roles, then re-cast to look deeper.\`;`,
      ],
      [
        '    body = `This scan checked a sample of ${companiesScanned.toLocaleString()}${companiesAvailable > companiesScanned ? ` of ${companiesAvailable.toLocaleString()}` : ""} companies. A wider or different sample may find matches.`;',
      ],
    ],
    [
      [
        '      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">{body}</p>',
        '      <button onClick={onRetry} className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-brand-soft px-3 py-1.5 text-sm font-medium text-brand-text">',
        '        <RotateCcw className="size-4" /> Retry the scan',
        '      </button>',
      ],
      [
        '      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">{body}</p>',
        '      <div className="mt-3 flex flex-wrap items-center justify-center gap-3">',
        '        <button onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-md bg-brand-soft px-3 py-1.5 text-sm font-medium text-brand-text">',
        '          <RotateCcw className="size-4" /> {companiesScanned > 0 && capHit ? limitPerAts < 500 ? "Search deeper" : "Search another sample" : "Retry the scan"}',
        '        </button>',
        '        {companiesScanned > 0 && capHit && (',
        '          <Link href="/pipeline" className="text-sm font-medium text-brand-text hover:underline">See Ireland watchlist results</Link>',
        '        )}',
        '      </div>',
      ],
    ],
  ].reduce((text, [before, after]) => replaceAnchor(text, before.join(newline), after.join(newline), exploreViewPath), source);
}

function installModelPanel(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return replaceAnchor(source,
    [
      'import { ConfigForm } from "@/components/config-form";',
      '',
      'export default function ConfigPage() {',
      '  return <ConfigForm />;',
      '}',
    ].join(newline),
    [
      'import { ConfigForm } from "@/components/config-form";',
      'import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";',
      '',
      'export default function ConfigPage() {',
      '  return (',
      '    <>',
      '      <div className="mx-auto max-w-2xl px-6 pt-8">',
      '        <TailoringProviderPanel />',
      '      </div>',
      '      <ConfigForm />',
      '    </>',
      '  );',
      '}',
    ].join(newline),
    configPagePath,
  );
}

function installModelTailoring(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return [
    [
      ['import { spawn } from "node:child_process";', 'import fs from "node:fs";'],
      [
        'import { spawn } from "node:child_process";',
        'import { runHarnessTailoring } from "@/lib/harness-tailoring-route";',
        'import fs from "node:fs";',
      ],
    ],
    [
      ['  if (!input || !requestedCliId) {'],
      ['  if (!input || (kind !== "pdf" && !requestedCliId)) {'],
    ],
    [
      ['  }', '  const resolved = resolveCliOrFallback(requestedCliId);', '  if (!resolved) {'],
      [
        '  }',
        '  if (kind === "pdf") return runHarnessTailoring({ input, signal: req.signal, root: userData, findReportFile });',
        '  if (!requestedCliId) return Response.json({ error: "cliId required" }, { status: 400 });',
        '  const resolved = resolveCliOrFallback(requestedCliId);',
        '  if (!resolved) {',
      ],
    ],
  ].reduce((text, [before, after]) => replaceAnchor(text, before.join(newline), after.join(newline), nativeRunPath), source);
}

function installModelJobGate(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return [
    [
      ['        const cliId = await resolveCliId((stale, replacement) => {'],
      ['        const cliId = opts.kind === "pdf" ? null : await resolveCliId((stale, replacement) => {'],
    ],
    [
      ['        });', '        if (!cliId) {', '          feedback.current?.push({ ...job, status: "error" });'],
      ['        });', '        if (!cliId && opts.kind !== "pdf") {', '          feedback.current?.push({ ...job, status: "error" });'],
    ],
  ].reduce((text, [before, after]) => replaceAnchor(text, before.join(newline), after.join(newline), jobStorePath), source);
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
  const transforms = [
    [explorePortalsPath, installExploreDefaults],
    [exploreViewPath, installExploreActions],
    [configPagePath, installModelPanel],
    [nativeRunPath, installModelTailoring],
    [jobStorePath, installModelJobGate],
  ];
  const managedPaths = new Set(['lib/nav-items.ts', 'app/layout.tsx', ...transforms.map(([name]) => name)]);
  for (const name of (await filesUnder(source)).sort()) {
    if (owned.has(name) || managedPaths.has(name)) {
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

  const appliedHashes = new Map([[navPath, hash(changedNav)], [layoutPath, hash(changedLayout)]]);
  if (nav !== changedNav) pendingWrites.set(join(src, navPath), changedNav);
  if (layout !== changedLayout) pendingWrites.set(join(src, layoutPath), changedLayout);
  for (const [name, transform] of transforms) {
    const path = join(src, name);
    const before = await readFile(path, 'utf8');
    const after = transform(before);
    appliedHashes.set(name, hash(after));
    if (before !== after) pendingWrites.set(path, after);
  }
  for (const [path, contents] of pendingWrites) await atomicWrite(path, contents);

  const receipt = JSON.stringify({
    version: 1,
    files: Object.fromEntries([...owned].map(([name, text]) => [name, hash(text)])),
    transforms: Object.fromEntries(appliedHashes),
  }) + '\n';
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
