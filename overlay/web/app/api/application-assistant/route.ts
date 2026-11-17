import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { careerOpsRoot, isRegularContainedFile } from '@/lib/career-ops';
import { applicationCorsHeaders, applicationRequestOrigin, extensionApplicationRequest, extensionOriginPattern, localApplicationRequest, readApplicationJson, sameOriginApplicationRequest } from '@/lib/application-assistant-security.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Pairing = { version: number; extensionOrigin: string; token: string; createdAt: string };
const baseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
let active = false;
const starts: number[] = [];
const pairingFile = () => join(careerOpsRoot(), '.harness/application-assistant-pairing.json');
async function pairing(): Promise<Pairing | null> {
  try {
    const result = JSON.parse(await readFile(pairingFile(), 'utf8'));
    return result.version === 1 && extensionOriginPattern.test(result.extensionOrigin) && /^[a-f0-9]{64}$/.test(result.token) ? result : null;
  } catch { return null; }
}
async function providerStatus() {
  let defaults: Record<string, unknown> = {};
  let saved: Record<string, unknown> = {};
  try { defaults = JSON.parse(process.env.CAREER_OPS_HARNESS_PROVIDER_DEFAULTS || '{}'); } catch { /* use defaults */ }
  try { saved = JSON.parse(await readFile(join(careerOpsRoot(), '.harness/model-settings.json'), 'utf8')); } catch { /* runner validates */ }
  const settings = { ...defaults, ...saved };
  const provider = ['codex', 'ollama', 'deepseek'].includes(String(settings.provider)) ? String(settings.provider) : 'codex';
  const model = provider === 'codex' ? 'Codex CLI default' : provider === 'ollama' ? settings.ollamaModel || 'qwen3.5:9b' : settings.deepseekModel || 'deepseek-flash';
  return { provider, model };
}
function reply(request: Request, saved: Pairing | null, body: object, status = 200) {
  return Response.json(body, { status, headers: { ...baseHeaders, ...applicationCorsHeaders(request, saved) } });
}

export async function OPTIONS(request: Request) {
  const saved = await pairing();
  const cors = applicationCorsHeaders(request, saved);
  const allowedHeaders = new Set(['authorization', 'content-type', 'x-apply-companion-origin']);
  const requested = (request.headers.get('access-control-request-headers') || '').toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
  if (!Object.keys(cors).length || !['GET', 'POST'].includes(request.headers.get('access-control-request-method') || '') || requested.some(header => !allowedHeaders.has(header))) return new Response(null, { status: 403, headers: baseHeaders });
  return new Response(null, { status: 204, headers: { ...baseHeaders, ...cors } });
}

export async function GET(request: Request) {
  const saved = await pairing();
  if (!sameOriginApplicationRequest(request) && !extensionApplicationRequest(request, saved)) return reply(request, saved, { error: 'Open local Config or connect the paired extension.' }, 403);
  return reply(request, saved, { ok: true, paired: Boolean(saved), extensionOrigin: saved?.extensionOrigin ?? null, ...await providerStatus() });
}

export async function POST(request: Request) {
  let saved = await pairing();
  const local = sameOriginApplicationRequest(request);
  if (!localApplicationRequest(request) || (!local && !extensionApplicationRequest(request, saved))) return reply(request, saved, { error: 'This request requires local Config access or the paired extension token.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readApplicationJson(request); } catch { return reply(request, saved, { error: 'Send valid JSON application context within the 384 KB size limit.' }, 400); }
  if (body.action === 'pair' || body.action === 'revoke') {
    if (!local) return reply(request, saved, { error: 'Pairing can only be changed from the local Config page.' }, 403);
    if (body.action === 'revoke') {
      await rm(pairingFile(), { force: true });
      return reply(request, null, { ok: true, paired: false });
    }
    if (typeof body.extensionOrigin !== 'string' || !extensionOriginPattern.test(body.extensionOrigin)) return reply(request, saved, { error: 'Enter the installed extension ID from Chrome or Brave.' }, 400);
    saved = { version: 1, extensionOrigin: body.extensionOrigin, token: randomBytes(32).toString('hex'), createdAt: new Date().toISOString() };
    await mkdir(join(careerOpsRoot(), '.harness'), { recursive: true });
    const temporary = `${pairingFile()}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, JSON.stringify(saved), { mode: 0o600 });
    await rename(temporary, pairingFile());
    return reply(request, saved, { ok: true, paired: true, token: saved.token, extensionOrigin: saved.extensionOrigin, endpoint: new URL('/api/application-assistant', applicationRequestOrigin(request)!).href, ...await providerStatus() });
  }
  if (body.action !== undefined) return reply(request, saved, { error: 'Unsupported application assistant action.' }, 400);
  if (!extensionApplicationRequest(request, saved)) return reply(request, saved, { error: 'Plan forms from the paired extension.' }, 403);
  const now = Date.now();
  while (starts.length && now - starts[0] > 60000) starts.shift();
  if (active || starts.length >= 4) return reply(request, saved, { error: active ? 'A form plan is already running. Wait for it to finish.' : 'Please wait a minute before planning another form.' }, 429);
  const harness = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!harness || !isAbsolute(harness)) return reply(request, saved, { error: 'Start the dashboard through the job harness to enable application planning.' }, 503);
  const script = join(harness, 'scripts/plan-application.mjs');
  if (!isRegularContainedFile(script, join(harness, 'scripts'))) return reply(request, saved, { error: 'The application planning runner is unavailable.' }, 503);
  if (request.signal.aborted) return reply(request, saved, { error: 'Application planning was cancelled.' }, 499);
  active = true; starts.push(now);
  return new Promise<Response>(resolve => {
    const child = spawn(process.execPath, [script, careerOpsRoot()], { cwd: harness, env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore', 'ipc'] });
    let output = ''; let stopped = ''; let kill: ReturnType<typeof setTimeout> | undefined;
    function stop(reason: string) {
      if (stopped) return;
      stopped = reason;
      if (child.connected) { try { child.send('cancel', () => {}); } catch { /* already closed */ } }
      kill = setTimeout(() => child.kill(), 3000);
    }
    const cancel = () => stop('Application planning was cancelled.');
    const timer = setTimeout(() => stop('Application planning timed out. Check the selected provider and try again.'), 920000);
    request.signal.addEventListener('abort', cancel, { once: true });
    child.stdout?.setEncoding('utf8').on('data', chunk => { output += chunk; if (output.length > 512 * 1024) stop('The application plan response was too large.'); });
    child.once('error', () => { stopped = 'Could not start the application planning runner.'; });
    child.once('close', code => {
      active = false; clearTimeout(timer); if (kill) clearTimeout(kill);
      request.signal.removeEventListener('abort', cancel);
      if (stopped) return resolve(reply(request, saved, { error: stopped }, 503));
      try {
        const result = JSON.parse(output.trim().split(/\r?\n/).at(-1) || '');
        if (code === 0 && result.ok === true && Array.isArray(result.plan?.fields)) return resolve(reply(request, saved, result));
        return resolve(reply(request, saved, { error: typeof result.error === 'string' ? result.error.slice(0, 400) : 'The application plan could not be generated.' }, 422));
      } catch { return resolve(reply(request, saved, { error: 'The application planning runner did not return a plan.' }, 500)); }
    });
    try { child.send({ type: 'plan', input: body }, error => { if (error) stop('Could not deliver the application context.'); }); }
    catch { stop('Could not deliver the application context.'); }
    if (request.signal.aborted) cancel();
  });
}
