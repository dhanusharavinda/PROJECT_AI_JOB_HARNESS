import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDashboardEvaluation } from './dashboard-evaluation-overlay.mjs';

const defaultOverlayDir = fileURLToPath(new URL('../overlay/', import.meta.url));
const receiptName = '.harness-dashboard-overlay.json';
const dash = '\u2014';
const explorePortalsPath = 'lib/core/portals.ts';
const exploreViewPath = 'components/explore/explorer-view.tsx';
const configPagePath = 'app/config/page.tsx';
const nativeRunPath = 'app/api/run/route.ts';
const jobStorePath = 'components/jobs/job-store.tsx';
const todayPath = 'components/home/today-dashboard.tsx';
const portalsPagePath = 'app/portals/page.tsx';
const explorePagePath = 'app/explore/page.tsx';
const pdfButtonPath = 'components/generate-pdf-button.tsx';
const pipelinePagePath = 'app/pipeline/page.tsx';
const assistantRoutePath = 'app/api/assistant/route.ts';
const spawnCliPath = 'lib/spawn-cli.mjs';
const cvPdfRoutePath = 'app/api/cv-pdf/route.ts';
const coverButtonPath = 'components/cover-draft-button.tsx';
const proxyPath = 'proxy.ts';

function installApplicationAssistantProxy(source) {
  if (source.includes('isApplicationAssistantBridgeRequest')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return replaceAnchor(source,
    'import { NextResponse } from "next/server";',
    'import { NextResponse } from "next/server";' + newline
      + 'import { isApplicationAssistantBridgeRequest } from "@/lib/application-assistant-proxy.mjs";', proxyPath)
    .replace('export function proxy(req: NextRequest) {', [
      'export function proxy(req: NextRequest) {',
      '  // This route authenticates its paired extension token itself.',
      '  if (isApplicationAssistantBridgeRequest({ pathname: req.nextUrl.pathname,',
      '    host: req.headers.get("host"), origin: req.headers.get("origin"),',
      '    claimedOrigin: req.headers.get("x-apply-companion-origin"),',
      '    authorization: req.headers.get("authorization"), method: req.method })) return NextResponse.next();',
    ].join(newline));
}

function installShortCoverButton(source) {
  if (source.includes('HarnessCoverDraftButton as CoverDraftButton')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const result = replaceAnchor(source, 'export function CoverDraftButton(', 'function NativeCoverDraftButton(', coverButtonPath);
  return result + newline + 'export { HarnessCoverDraftButton as CoverDraftButton } from "@/components/harness-cover-draft-button";' + newline;
}

function installDocumentDownloadName(source) {
  if (source.includes('harnessDocumentName(selectors, located.file)')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let result = replaceAnchor(source, 'import { cvPdfSelectors } from "@/lib/cv-pdf-query.mjs";',
    'import { cvPdfSelectors } from "@/lib/cv-pdf-query.mjs";' + newline + 'import { harnessDocumentName } from "@/lib/harness-document-name";', cvPdfRoutePath);
  result = replaceAnchor(result, 'function servePdf(file: string, downloadFlag: string | null): Response {',
    'function servePdf(file: string, downloadFlag: string | null, downloadName: string): Response {', cvPdfRoutePath);
  result = replaceAnchor(result, 'cvPdfDisposition(file, downloadFlag)', 'cvPdfDisposition(downloadName, downloadFlag)', cvPdfRoutePath);
  result = replaceAnchor(result, '  const located = await locateTailoredPdf(cvPdfSelectors(req.nextUrl.searchParams));',
    '  const selectors = cvPdfSelectors(req.nextUrl.searchParams);' + newline + '  const located = await locateTailoredPdf(selectors);', cvPdfRoutePath);
  return replaceAnchor(result, 'return servePdf(located.file, req.nextUrl.searchParams.get("download"));',
    'return servePdf(located.file, req.nextUrl.searchParams.get("download"), harnessDocumentName(selectors, located.file));', cvPdfRoutePath);
}

function installAssistantRoute(source) {
  if (source.includes('return runHarnessAssistant({ root: careerOpsRoot()')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let result = replaceAnchor(source, 'import { pathToFileURL } from "node:url";',
    'import { pathToFileURL } from "node:url";' + newline + 'import { runHarnessAssistant } from "@/lib/harness-assistant-route";', assistantRoutePath);
  const anchor = '  const substitution = cliSubstitutionNotice(resolved);';
  return replaceAnchor(result, anchor, anchor + newline
    + '  if (cliId === "codex") return runHarnessAssistant({ root: careerOpsRoot(), binPath, signal: req.signal, message, history: body.history, pageContext, substitution, setup: doctorState(), personalization: await personalizationGeneric() });', assistantRoutePath);
}

function installCliStdin(source) {
  if (source.includes('finishHarnessCliInput(child, transport.input)')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let result = replaceAnchor(source, 'import { spawn } from "node:child_process";',
    'import { spawn } from "node:child_process";' + newline + 'import { prepareHarnessCliInput, finishHarnessCliInput } from "./harness-assistant-input.mjs";', spawnCliPath);
  const anchor = '  const { args: fencedArgs } = fenceArgs({ ...fencing, args });';
  result = replaceAnchor(result, anchor, anchor + newline + '  const transport = prepareHarnessCliInput(fencing.cliId, fencedArgs);', spawnCliPath);
  result = replaceAnchor(result, 'prepareCliLaunch(binPath, fencedArgs)', 'prepareCliLaunch(binPath, transport.args)', spawnCliPath);
  return replaceAnchor(result, '  child.stdin?.end();', '  finishHarnessCliInput(child, transport.input);', spawnCliPath);
}

function installKanban(source) {
  if (source.includes('if (view !== "table") return <Suspense><JobKanban /></Suspense>;')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let result = replaceAnchor(source, 'import { PipelineView } from "@/components/pipeline-view";',
    'import { PipelineView } from "@/components/pipeline-view";' + newline + 'import { JobKanban } from "@/components/job-kanban";', pipelinePagePath);
  result = replaceAnchor(result, 'Promise<{ tab?: string | string[] }>', 'Promise<{ tab?: string | string[]; view?: string }>', pipelinePagePath);
  return replaceAnchor(result, '  const { tab } = await searchParams;',
    '  const { tab, view } = await searchParams;' + newline
    + '  if (view !== "table") return <Suspense><JobKanban /></Suspense>;', pipelinePagePath);
}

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

function installProfileSearch(source) {
  return replaceAnchor(replaceAnchor(source,
    'export function seedExploreFilters():',
    'export function seedExploreFilters(useProfile = false):', explorePortalsPath),
    'if (filters.positive.length === 0) {',
    'if (useProfile || filters.positive.length === 0) {', explorePortalsPath);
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
  if (source.includes('<TailoringProviderPanel />')) return source;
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

function installApplicationAssistantPanel(source) {
  if (source.includes('<ApplicationAssistantPanel />')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return replaceAnchor(source,
    'import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";',
    'import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";' + newline
      + 'import { ApplicationAssistantPanel } from "@/components/application-assistant-panel";', configPagePath)
    .replace('<TailoringProviderPanel />', '<TailoringProviderPanel />' + newline + '        <ApplicationAssistantPanel />');
}

function installTaskConfig(source) {
  if (source.includes('<HarnessConfigWorkspace nativeSettings={<ConfigForm />} />')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const page = installApplicationAssistantPanel(installJobControls(installModelPanel(source)));
  const panels = ['TailoringProviderPanel', 'ApplicationAssistantPanel', 'JobSettingsPanel', 'ProjectBank', 'ReferralContacts', 'LinkedinSettingsPanel'];
  const block = page.match(/    <>\r?\n      <div className="mx-auto max-w-2xl px-6 pt-8">([\s\S]*?)<\/div>\s*<ConfigForm \/>\s*<\/>/);
  if (!block || block[1].trim().split(/\s*\r?\n\s*/).sort().join('') !== panels.map(name => '<' + name + ' />').sort().join('')) {
    throw new Error('Review the Config page before moving its settings into task sections.');
  }
  return page.replace(block[0], '    <HarnessConfigWorkspace nativeSettings={<ConfigForm />} />')
    .replace(/^import \{ (?:TailoringProviderPanel|ApplicationAssistantPanel|JobSettingsPanel|ProjectBank|ReferralContacts|LinkedinSettingsPanel) \} from "[^"]+";\r?\n/gm, '')
    .replace('import { ConfigForm }', 'import { HarnessConfigWorkspace } from "@/components/harness-config-workspace";' + newline + 'import { ConfigForm }');
}

function installTaskConfigForm(source) {
  if (source.includes('id="native-model-config"')) return source;
  const single = source.replaceAll('\r\n', '\n');
  const start = single.indexOf('    <div className="mx-auto max-w-2xl px-6 py-10">\n      <h1');
  const end = single.indexOf('      {/* Engine mode */}', start);
  if (start < 0 || end < 0) throw new Error('Review upstream model settings before rebuilding Config.');
  const result = single.slice(0, start) + [
    '    <div id="native-model-config" className="mt-6 border-t border-border pt-6">',
    '      <h2 className="font-display text-xl text-landing">Dashboard assistant and evaluation</h2>',
    '      <p className="mt-1 text-sm text-muted">Choose the installed AI tool for interactive dashboard runs.</p>',
    '',
  ].join('\n') + single.slice(end);
  return result.replace(/^import \{ (?:CadenceSettings|TemplatesSection) \} from "[^"]+";\n/gm, '')
    .replace(/^      <(?:CadenceSettings|TemplatesSection)(?: kind="(?:cv|cover)")? \/>\n/gm, '')
    .replace('        <span className="text-xs text-faint">Local-first · on our roadmap</span>\n', '')
    .replaceAll('\n', source.includes('\r\n') ? '\r\n' : '\n');
}

function installSearchEntry(source) {
  let result = replaceAnchor(source,
    '<Link href="/explore" className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-foreground transition hover:bg-brand-200 max-sm:min-h-[44px]">',
    '<Link href="/explore?profile=1" className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-foreground transition hover:bg-brand-200 max-sm:min-h-[44px]">',
    todayPath,
  ).replace('Find new roles <ArrowRight', 'Find jobs for my CV <ArrowRight');
  if (!result.includes('<JobPipelineRunner />')) {
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    result = replaceAnchor(result, 'import { LinkedInPaste } from "@/components/linkedin-paste";',
      'import { LinkedInPaste } from "@/components/linkedin-paste";' + newline + 'import { JobPipelineRunner } from "@/components/job-pipeline-runner";', todayPath);
    result = replaceAnchor(result, '    <div className="mx-auto max-w-5xl px-6 py-10 max-sm:pb-24">',
      '    <div className="mx-auto max-w-5xl px-6 py-10 max-sm:pb-24">' + newline + '      <JobPipelineRunner />', todayPath);
  }
  return result;
}

function installExplorePipeline(source) {
  if (source.includes('<JobPipelineRunner />')) return source;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const result = replaceAnchor(source, 'import { LinkedinPostsFeed } from "@/components/linkedin-discovery-panel";',
    'import { LinkedinPostsFeed } from "@/components/linkedin-discovery-panel";' + newline + 'import { JobPipelineRunner } from "@/components/job-pipeline-runner";', explorePagePath);
  return replaceAnchor(result, '    <main>', '    <main>' + newline + '      <div className="mx-auto max-w-5xl px-6 pt-8"><JobPipelineRunner /></div>', explorePagePath);
}

function installPortalsEditor(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const next = newline + 'import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";';
  return replaceAnchor(source, 'import { PortalsView } from "@/components/portals-view";' + next,
    'import { PortalsView } from "@/components/portals-view";' + newline
      + 'import { CareerSiteForm } from "@/components/career-site-form";' + next, portalsPagePath)
    .replace(/^(\s*)<PortalsView watched=\{watched\} missing=\{missing\} target=\{target\} \/>$(?!\r?\n\s*<CareerSiteForm)/m,
      '$&' + newline + '        <CareerSiteForm />');
}

function installProjectPicker(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  // This component's n is the tracker-row selector used by generation and
  // CV Studio. Resolve its document through that row as well, rather than
  // treating the same digits as an unrelated report number.
  source = replaceAnchor(source,
    '  const viewHref = `/api/cv-pdf?n=${encodeURIComponent(n)}&company=${encodeURIComponent(company)}`;',
    '  const viewHref = `/api/cv-pdf?application=${encodeURIComponent(n)}`;', pdfButtonPath);
  const anchor = 'import { pipelineQuery } from "@/lib/pipeline-navigation.mjs";';
  const configured = source.includes('import { ProjectPicker }') ? source
    : replaceAnchor(source, anchor, anchor + newline + 'import { ProjectPicker } from "@/components/project-picker";', pdfButtonPath)
    .replace(/^( +)<FailureNote failure=\{state.failure\} jobQuery=\{jobQuery\} \/>$/gm,
      '$&' + newline + '$1<ProjectPicker report={n} company={company} />');
  const withReferrals = configured.includes('import { ReferralContacts }') ? configured
    : configured.replace('import { ProjectPicker } from "@/components/project-picker";',
      'import { ProjectPicker } from "@/components/project-picker";' + newline + 'import { ReferralContacts } from "@/components/referral-contacts";')
      .replace(/^( +)<ProjectPicker report=\{n\} company=\{company\} \/>$/gm,
        '$&' + newline + '$1<ReferralContacts company={company} />');
  const complete = withReferrals.includes('import { LinkedinContact }') ? withReferrals : withReferrals.replace('import { ReferralContacts } from "@/components/referral-contacts";',
    'import { ReferralContacts } from "@/components/referral-contacts";' + newline + 'import { LinkedinContact } from "@/components/linkedin-contact";')
    .replace(/^( +)<ReferralContacts company=\{company\} \/>$/gm,
      '$&' + newline + '$1<LinkedinContact report={n} />');
  if (complete.includes('const state = useHarnessPdfState(job, n, onDisk);')) return complete;
  let recovery = replaceAnchor(complete,
    'import { pdfButtonState, pdfJobRefreshesReport, type PdfFailure } from "@/lib/pdf-button-state.mjs";',
    'import { pdfJobRefreshesReport, type PdfFailure } from "@/lib/pdf-button-state.mjs";' + newline
      + 'import { useHarnessPdfState } from "@/components/use-harness-pdf-state";' + newline
      + 'import { pdfFailureMessage } from "@/lib/harness-pdf-recovery.mjs";', pdfButtonPath);
  recovery = replaceAnchor(recovery, '  const state = pdfButtonState(job, onDisk);',
    '  const state = useHarnessPdfState(job, n, onDisk);', pdfButtonPath);
  recovery = recovery.replace('<FailureNote failure={state.failure} jobQuery={jobQuery} />',
    '<FailureNote failure={state.failure} jobQuery={jobQuery} savedCv={true} onRetry={generate} />')
    .replace('<FailureNote failure={state.failure} jobQuery={jobQuery} />',
      '<FailureNote failure={state.failure} jobQuery={jobQuery} savedCv={false} onRetry={generate} />');
  return replaceAnchor(recovery, [
    'function FailureNote({ failure, jobQuery }: { failure: PdfFailure; jobQuery: string }) {',
    '  if (!failure) return null;',
    '  return (',
    '    <Link',
    '      href={`/jobs/${failure.jobId}${jobQuery}`}',
    '      role="alert"',
    '      title="Open the run log"',
    '      className="inline-flex max-w-md items-start gap-1 text-xs text-red-700 hover:underline dark:text-red-400"',
    '    >',
    '      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />',
    '      <span>CV not generated. {failure.reason}</span>',
    '    </Link>',
    '  );',
    '}',
  ].join(newline), [
    'function FailureNote({ failure, jobQuery, savedCv, onRetry }: { failure: PdfFailure; jobQuery: string; savedCv: boolean; onRetry: () => void }) {',
    '  if (!failure) return null;',
    '  return (',
    '    <span className="inline-flex flex-wrap items-center gap-2">',
    '      <Link',
    '        href={`/jobs/${failure.jobId}${jobQuery}`}',
    '        role="alert"',
    '        title="Open the run log"',
    '        className="inline-flex max-w-md items-start gap-1 text-xs text-red-700 hover:underline dark:text-red-400"',
    '      >',
    '        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />',
    '        <span>{savedCv ? "Last regeneration failed. Your saved CV is still available." : "CV not generated."} {pdfFailureMessage(failure.reason)}</span>',
    '      </Link>',
    '      <button type="button" onClick={onRetry} className={quietPill}>{savedCv ? "Retry regeneration" : "Retry CV"}</button>',
    '    </span>',
    '  );',
    '}',
  ].join(newline), pdfButtonPath);
}

function installJobControls(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const configured = source.includes('<JobSettingsPanel />') ? source : replaceAnchor(source,
    'import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";' + newline + newline,
    'import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";' + newline
      + 'import { JobSettingsPanel } from "@/components/job-settings-panel";' + newline
      + 'import { ProjectBank } from "@/components/project-bank";' + newline + newline,
    configPagePath,
  ).replace(/^(\s*)<TailoringProviderPanel \/>$(?!\r?\n\s*<JobSettingsPanel)/m,
    '$1<TailoringProviderPanel />' + newline + '        <JobSettingsPanel />' + newline + '        <ProjectBank />');
  const withReferrals = configured.includes('<ReferralContacts />') ? configured : configured.replace('import { ProjectBank } from "@/components/project-bank";',
    'import { ProjectBank } from "@/components/project-bank";' + newline + 'import { ReferralContacts } from "@/components/referral-contacts";')
    .replace('<ProjectBank />', '<ProjectBank />' + newline + '        <ReferralContacts />');
  if (withReferrals.includes('<LinkedinSettingsPanel />')) return withReferrals;
  return withReferrals.replace('import { ReferralContacts } from "@/components/referral-contacts";',
    'import { ReferralContacts } from "@/components/referral-contacts";' + newline + 'import { LinkedinSettingsPanel } from "@/components/linkedin-settings-panel";')
    .replace('<ReferralContacts />', '<ReferralContacts />' + newline + '        <LinkedinSettingsPanel />');
}

function installLinkedinExplore(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const withImport = source.includes('import { LinkedinPostsFeed }') ? source : source.replace(
    'import { ExplorerView } from "@/components/explore/explorer-view";',
    'import { ExplorerView } from "@/components/explore/explorer-view";' + newline
      + 'import { LinkedinPostsFeed } from "@/components/linkedin-discovery-panel";');
  if (withImport.includes('<LinkedinPostsFeed />')) return withImport;
  return withImport.replace(
    /^(\s*)<ExplorerView seed=\{seed\} inboxUrls=\{snap\.inboxUrls\} evaluated=\{snap\.evaluated\} rootExists=\{rootExists\} \/>$/m,
    '$1<main>' + newline + '$1  <ExplorerView seed={seed} inboxUrls={snap.inboxUrls} evaluated={snap.evaluated} rootExists={rootExists} />'
      + newline + '$1  <LinkedinPostsFeed />' + newline + '$1</main>');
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
  owned.set('lib/evaluation-lock-key.mjs', await readFile(new URL('./job-identity.mjs', import.meta.url), 'utf8'));
  owned.set('lib/harness-job-source-settings.mjs', await readFile(new URL('./job-source-settings.mjs', import.meta.url), 'utf8'));
  owned.set('lib/harness-job-settings.mjs', await readFile(new URL('./job-settings.mjs', import.meta.url), 'utf8'));
  owned.set('lib/harness-state.mjs', (await readFile(new URL('./state.mjs', import.meta.url), 'utf8')).replaceAll("'./job-identity.mjs'", "'./evaluation-lock-key.mjs'"));
  owned.set('lib/evaluation-queue.mjs', (await readFile(new URL('./evaluation-queue.mjs', import.meta.url), 'utf8')).replaceAll("'./job-identity.mjs'", "'./evaluation-lock-key.mjs'"));
  owned.set('lib/harness-project-selection.mjs', (await readFile(new URL('./project-selection.mjs', import.meta.url), 'utf8')).replaceAll("'./job-settings.mjs'", "'./harness-job-settings.mjs'"));
  owned.set('lib/harness-linkedin-settings.mjs', await readFile(new URL('./linkedin-settings.mjs', import.meta.url), 'utf8'));
  if (overlayDir === defaultOverlayDir) owned.set('lib/native-jd-archive.mjs', await readFile(join(careerOpsDir, 'lib', 'jd-archive-section.mjs'), 'utf8'));
  const transforms = [
    [explorePortalsPath, contents => {
      const installed = installExploreDefaults(contents);
      return overlayDir === defaultOverlayDir ? installProfileSearch(installed) : installed;
    }],
    [exploreViewPath, contents => {
      const installed = installExploreActions(contents);
      if (overlayDir !== defaultOverlayDir) return installed;
      return replaceAnchor(installed,
        'initFilters(sp.toString() ? paramsToFilters(sp) : seed.filters);',
        'initFilters(sp.get("profile") === "1" ? paramsToFilters(sp, seed.filters) : sp.toString() ? paramsToFilters(sp) : seed.filters);',
        exploreViewPath);
    }],
    [configPagePath, contents => overlayDir === defaultOverlayDir ? installTaskConfig(contents) : installJobControls(installModelPanel(contents))],
    [nativeRunPath, contents => {
      const route = installModelTailoring(contents);
      return overlayDir === defaultOverlayDir ? installDashboardEvaluation(route) : route;
    }],
    [jobStorePath, installModelJobGate],
  ];
  if (overlayDir === defaultOverlayDir) transforms.push([todayPath, installSearchEntry], [portalsPagePath, installPortalsEditor],
    ['components/config-form.tsx', installTaskConfigForm],
    ['lib/report-persist.mjs', contents => {
      const name = 'lib/report-persist.mjs';
      const scoped = replaceAnchor(contents, 'Focused ' + dash + ' ${scope}.', 'Focused (${scope}).', name);
      return replaceAnchor(scoped,
        '.replace(/^\\*\\*Evaluation scope:\\*\\*[^\\n]*\\n?/gmi, "")',
        '.replace(/^(?:\\*\\*)?Evaluation scope:(?:\\*\\*)?[^\\n]*\\n?/gmi, "")', name);
    }],
    [proxyPath, installApplicationAssistantProxy],
    [cvPdfRoutePath, installDocumentDownloadName],
    [coverButtonPath, installShortCoverButton],
    [pipelinePagePath, installKanban],
    [assistantRoutePath, installAssistantRoute], [spawnCliPath, installCliStdin],
    [pdfButtonPath, installProjectPicker],
    [explorePagePath, contents => installExplorePipeline(installLinkedinExplore(replaceAnchor(replaceAnchor(contents,
      'export default function ExplorePage() {',
      'export default async function ExplorePage({ searchParams }: { searchParams: Promise<{ profile?: string }> }) {', explorePagePath),
      'seed = seedExploreFilters();',
      'seed = seedExploreFilters((await searchParams).profile === "1");', explorePagePath)))]);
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
  if (overlayDir === defaultOverlayDir) {
    const pdfPath = join(careerOpsDir, 'generate-pdf.mjs');
    const before = await readFile(pdfPath, 'utf8');
    const after = before.includes("resolve(workspaceRoot, '.harness', 'project-bank.txt')") ? before : replaceAnchor(before,
      "sourcePaths: [resolve(workspaceRoot, 'cv.md'), resolve(workspaceRoot, 'article-digest.md')],",
      "sourcePaths: [resolve(workspaceRoot, 'cv.md'), resolve(workspaceRoot, 'article-digest.md'), resolve(workspaceRoot, '.harness', 'project-bank.txt')],",
      'generate-pdf.mjs');
    appliedHashes.set('../../generate-pdf.mjs', hash(after));
    if (before !== after) pendingWrites.set(pdfPath, after);
  }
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
