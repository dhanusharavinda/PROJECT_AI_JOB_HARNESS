import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { careerOpsRoot, findApplication, findReportFile, isRegularContainedFile } from '@/lib/career-ops';
import { readJsonObject } from '@/lib/json-body';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const failure = (error: string, status = 400) => Response.json({ error }, { status, headers });

function resolveReport(n: unknown) {
  if (typeof n !== 'string' || !/^\d{1,10}$/.test(n)) return null;
  const file = findReportFile(n);
  const app = findApplication(n);
  const number = file && /^(\d{1,10})-/.exec(basename(file))?.[1];
  if (!file || !number || !app || !isRegularContainedFile(file, join(careerOpsRoot(), 'reports'))) return null;
  return { file, app, number: Number(number) };
}

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const report = resolveReport(query.get('n'));
  if (!report) return failure('Open a saved evaluation report before drafting a cover letter.', 404);
  const folder = join(careerOpsRoot(), '.harness');
  const file = join(folder, `cover-draft-${report.number}.json`);
  if (!isRegularContainedFile(file, folder)) return Response.json({ draft: null }, { headers });
  try {
    const draft = JSON.parse(readFileSync(file, 'utf8'));
    if (draft.version !== 1 || draft.reportNumber !== report.number || typeof draft.text !== 'string') throw new Error('invalid draft');
    const hash = (text: string) => createHash('sha256').update(text).digest('hex');
    const stale = draft.reportDigest !== hash(readFileSync(report.file, 'utf8')) || draft.cvDigest !== hash(readFileSync(join(careerOpsRoot(), 'cv.md'), 'utf8'))
      || draft.profileDigest !== hash(readFileSync(join(careerOpsRoot(), 'config/profile.yml'), 'utf8'));
    if (query.get('format') === 'text') return new Response(draft.text, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
    return Response.json({ draft: { ...draft, stale } }, { headers });
  } catch { return failure('The saved cover draft could not be read. Generate a new draft.', 500); }
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ n?: string }>(request);
  const report = resolveReport(body?.n);
  if (!report) return failure('Open a saved evaluation report before drafting a cover letter.', 404);
  const harness = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!harness || !isAbsolute(harness)) return failure('Start the dashboard through the job harness to draft a cover letter.', 503);
  const script = join(harness, 'scripts/draft-cover.mjs');
  if (!isRegularContainedFile(script, join(harness, 'scripts'))) return failure('The cover letter runner is unavailable. Restart the dashboard through the job harness.', 503);
  if (request.signal.aborted) return failure('Cover letter generation was cancelled.', 499);
  return new Promise<Response>(resolve => {
    const child = spawn(process.execPath, [script, body!.n!, report.file, careerOpsRoot(), report.app.company, report.app.role],
      { cwd: harness, env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore', 'ipc'] });
    let output = '';
    let stopped = '';
    let kill: ReturnType<typeof setTimeout> | undefined;
    function stop(reason: string) {
      if (stopped) return;
      stopped = reason;
      if (child.connected) { try { child.send('cancel', () => {}); } catch { /* already closed */ } }
      kill = setTimeout(() => child.kill(), 3000);
    }
    const cancel = () => stop('Cover letter generation was cancelled.');
    const timer = setTimeout(() => stop('Cover letter generation timed out. Check the selected AI provider and try again.'), 920_000);
    request.signal.addEventListener('abort', cancel, { once: true });
    child.stdout?.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > 64 * 1024) stop('The cover letter response was too large. Try again.');
    });
    child.once('error', () => { stopped = 'Could not start the cover letter runner.'; });
    child.once('close', code => {
      clearTimeout(timer); if (kill) clearTimeout(kill);
      request.signal.removeEventListener('abort', cancel);
      if (stopped) return resolve(failure(stopped, 503));
      try {
        const result = JSON.parse(output.trim().split(/\r?\n/).at(-1) ?? '');
        if (code === 0 && result.ok === true && typeof result.draft?.text === 'string') return resolve(Response.json(result, { headers }));
        return resolve(failure(typeof result.error === 'string' ? result.error.slice(0, 400) : 'The cover letter could not be generated. Try again.', 422));
      } catch { return resolve(failure('The cover letter runner did not return a draft. Try again.', 500)); }
    });
    if (request.signal.aborted) cancel();
  });
}
