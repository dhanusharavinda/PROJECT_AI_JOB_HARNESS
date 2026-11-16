import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { linkedinDefaults, readLinkedinSettings, validateLinkedinSettings,
  readApifyToken, writeApifyToken } from "@/lib/harness-linkedin-settings.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);

function posts() {
  try {
    const value = JSON.parse(readFileSync(join(careerOpsRoot(), ".harness", "linkedin-posts.json"), "utf8"));
    return Array.isArray(value) ? value.slice(0, 500) : [];
  } catch { return []; }
}

export function GET() {
  let settings;
  let repair = false;
  try { settings = readLinkedinSettings(careerOpsRoot()); }
  catch { settings = linkedinDefaults; repair = true; }
  return Response.json({ settings, repair, tokenSet: Boolean(readApifyToken(careerOpsRoot())), posts: posts() }, { headers });
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ action?: string; settings?: unknown; token?: string }>(request);
  if (body?.action === "save") {
    const settings = validateLinkedinSettings(body.settings);
    if (!settings) return Response.json({ error: "Check search URLs, queries, intervals and spending limits." }, { status: 400, headers });
    if (body.token && !/^apify_api_[A-Za-z0-9_-]{20,}$/.test(body.token.trim())) {
      return Response.json({ error: "Enter a valid Apify API token." }, { status: 400, headers });
    }
    try {
      atomicWrite(join(careerOpsRoot(), ".harness", "linkedin-settings.json"), JSON.stringify(settings, null, 2) + "\n");
      if (body.token) writeApifyToken(careerOpsRoot(), body.token);
      return Response.json({ settings, tokenSet: Boolean(readApifyToken(careerOpsRoot())) }, { headers });
    } catch { return Response.json({ error: "Could not save LinkedIn discovery settings." }, { status: 500, headers }); }
  }
  if (body?.action === "scan") {
    const root = process.env.CAREER_OPS_HARNESS_ROOT;
    if (!root || !readApifyToken(careerOpsRoot())) return Response.json({ error: "Save your Apify token first." }, { status: 400, headers });
    try {
      const script = join(root, "scripts", "run.mjs");
      const { stdout } = await run(process.execPath, [script, "linkedin-once"], {
        cwd: root, env: process.env, windowsHide: true, timeout: 400_000, maxBuffer: 1_000_000,
      });
      return Response.json({ result: JSON.parse(stdout), posts: posts() }, { headers });
    } catch { return Response.json({ error: "The LinkedIn scan did not finish. Check the harness status and Apify account." }, { status: 500, headers }); }
  }
  return Response.json({ error: "Unknown action." }, { status: 400, headers });
}
