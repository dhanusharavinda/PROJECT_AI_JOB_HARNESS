import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { readApifyToken, readLinkedinSettings } from "@/lib/harness-linkedin-settings.mjs";
import { readJsonObject } from "@/lib/json-body";
import { canonicalJobKey } from "@/lib/core/url-key.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);

function reportContext(n: string) {
  if (!/^\d{1,10}$/.test(n)) return null;
  const root = careerOpsRoot();
  const name = readdirSync(join(root, "reports")).find(file => new RegExp(`^${n}-[a-z0-9-]+\\.md$`, "i").test(file));
  if (!name) return null;
  const report = readFileSync(join(root, "reports", name), "utf8");
  const url = report.match(/^\*\*URL:\*\*[ \t]+(https:\/\/\S+)[ \t]*$/m)?.[1];
  const sourceUrl = report.match(/^\*\*Discovered via:\*\*[ \t]+(https:\/\/\S+)[ \t]*$/m)?.[1];
  const company = report.match(/^company:\s*["']?([^\r\n"']+)["']?\s*$/m)?.[1]?.trim();
  return url ? { url, sourceUrl, company: company?.slice(0, 150) ?? "" } : null;
}

function savedObject(name: string): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(join(careerOpsRoot(), ".harness", name), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

function savedForUrl(name: string, ...urls: (string | undefined)[]) {
  const keys = new Set(urls.filter(Boolean).map(url => canonicalJobKey(url!)));
  const value = Object.entries(savedObject(name)).find(([url]) => keys.has(canonicalJobKey(url)))?.[1];
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function GET(request: Request) {
  const n = new URL(request.url).searchParams.get("report") ?? "";
  try {
    const context = reportContext(n);
    if (!context) return Response.json({ error: "Open an evaluated job report." }, { status: 404, headers });
    const detail = savedForUrl("linkedin-job-details.json", context.url, context.sourceUrl);
    const source = typeof detail?.sourceUrl === "string" ? detail.sourceUrl : context.sourceUrl;
    const settings = readLinkedinSettings(careerOpsRoot());
    return Response.json({ context, detail, companyLookupEnabled: settings.companyLookupEnabled,
      profileLookupEnabled: settings.profileLookupEnabled, contact: savedForUrl("linkedin-contacts.json", context.url, source),
      company: savedForUrl("linkedin-companies.json", context.url, source),
      tokenSet: Boolean(readApifyToken(careerOpsRoot())) }, { headers });
  } catch { return Response.json({ error: "Could not load job research." }, { status: 500, headers }); }
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ report?: string; kind?: string }>(request);
  const kind = body?.kind;
  let context;
  try { context = body?.report && reportContext(body.report); }
  catch { context = null; }
  if (!context || !["company", "poster"].includes(kind ?? "")) {
    return Response.json({ error: "Choose a valid evaluated job and research action." }, { status: 400, headers });
  }
  const root = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!root) return Response.json({ error: "Start Career Ops through the harness and retry." }, { status: 503, headers });
  try {
    const detail = savedForUrl("linkedin-job-details.json", context.url, context.sourceUrl);
    const lookupUrl = typeof detail?.jobUrl === "string" ? detail.jobUrl : context.sourceUrl ?? context.url;
    const { stdout } = await run(process.execPath, [join(root, "scripts", "run.mjs"), "linkedin-research", kind!, lookupUrl, context.company], {
      cwd: root, env: process.env, windowsHide: true, timeout: 240_000, maxBuffer: 100_000,
    });
    return Response.json(JSON.parse(stdout), { headers });
  } catch (error) {
    const reason = String((error as { stderr?: string })?.stderr ?? "");
    const safe = reason.match(/(?:Company lookups are off in Config|Poster profile lookups are off in Config|Save an Apify token in Config first|No job poster profile was captured|No matching (?:company details|poster profile) (?:were|was) returned|Today’s profile lookup limit is reached|Apify monthly cap reached|The worker is busy)[^.\r\n]*\.?/)?.[0];
    return Response.json({ error: safe ?? "Lookup did not finish. Check the Apify token, limits and worker status." }, { status: 502, headers });
  }
}
