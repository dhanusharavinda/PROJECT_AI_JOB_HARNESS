import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { linkedinDefaults, readLinkedinSettings, validateLinkedinSettings,
  readApifyToken, writeApifyToken, currentPostClassification } from "@/lib/harness-linkedin-settings.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);

function posts(settings: ReturnType<typeof readLinkedinSettings>) {
  try {
    const value = JSON.parse(readFileSync(join(careerOpsRoot(), ".harness", "linkedin-posts.json"), "utf8"));
    return Array.isArray(value) ? value.slice(0, 500).map(post => currentPostClassification(post, settings)) : [];
  } catch { return []; }
}

export function GET(request: Request) {
  let settings;
  let repair = false;
  try { settings = readLinkedinSettings(careerOpsRoot()); }
  catch { settings = linkedinDefaults; repair = true; }
  const settingsOnly = new URL(request.url).searchParams.has("settings");
  return Response.json({ settings, repair, tokenSet: Boolean(readApifyToken(careerOpsRoot())), ...(settingsOnly ? {} : { posts: posts(settings) }) }, { headers });
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ action?: string; section?: string; settings?: unknown; token?: string }>(request);
  if (body?.action === "save") {
    let candidate = body.settings;
    if (body.section !== undefined) {
      if (!["jobs", "posts", "connection"].includes(body.section) || !candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        return Response.json({ error: "Choose a valid settings section." }, { status: 400, headers });
      }
      let saved;
      try { saved = readLinkedinSettings(careerOpsRoot()); } catch { saved = linkedinDefaults; }
      const scope = body.section;
      const fields = Object.entries(candidate).filter(([key]) => Object.hasOwn(linkedinDefaults, key) &&
        (scope === "jobs" ? key.startsWith("job") : scope === "posts" ? key.startsWith("post") : ["profileMaxPerDay","perRunCapUsd","monthlyCapUsd"].includes(key)));
      candidate = { ...saved, ...Object.fromEntries(fields) };
    }
    const settings = validateLinkedinSettings(candidate);
    if (!settings) return Response.json({ error: "Check search URLs, queries, intervals and spending limits." }, { status: 400, headers });
    if (body.token && !/^apify_api_[A-Za-z0-9_-]{12,500}$/.test(body.token.trim())) {
      return Response.json({ error: "Paste a complete Apify API token from API & Integrations." }, { status: 400, headers });
    }
    try {
      if (body.token && (!body.section || body.section === "connection")) writeApifyToken(careerOpsRoot(), body.token);
      atomicWrite(join(careerOpsRoot(), ".harness", "linkedin-settings.json"), JSON.stringify(settings, null, 2) + "\n");
      return Response.json({ settings, tokenSet: Boolean(readApifyToken(careerOpsRoot())) }, { headers });
    } catch { return Response.json({ error: "Could not save LinkedIn discovery settings." }, { status: 500, headers }); }
  }
  if (body?.action === "test-token") {
    const token = readApifyToken(careerOpsRoot());
    if (!token) return Response.json({ error: "Save the Apify token in Config first." }, { status: 400, headers });
    try {
      const response = await fetch("https://api.apify.com/v2/users/me", {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return Response.json({ error: response.status === 401 ? "Apify rejected this token. Create or rotate it in Apify Console." : `Apify returned HTTP ${response.status}.` }, { status: 400, headers });
      return Response.json({ connected: true }, { headers });
    } catch { return Response.json({ error: "Could not reach Apify. Check your network and try again." }, { status: 502, headers }); }
  }
  if (body?.action === "filter") {
    const root = process.env.CAREER_OPS_HARNESS_ROOT;
    if (!root) return Response.json({ error: "The harness is unavailable. Start Career Ops through the harness and retry." }, { status: 503, headers });
    try {
      const { stdout } = await run(process.execPath, [join(root, "scripts", "run.mjs"), "linkedin-filter"], {
        cwd: root, env: process.env, windowsHide: true, timeout: 950_000, maxBuffer: 1_000_000,
      });
      return Response.json({ result: JSON.parse(stdout), posts: posts(readLinkedinSettings(careerOpsRoot())) }, { headers });
    } catch { return Response.json({ error: "Saved-post filtering did not finish. Check the harness and selected model in Config, then retry." }, { status: 500, headers }); }
  }
  if (body?.action === "scan") {
    const root = process.env.CAREER_OPS_HARNESS_ROOT;
    if (!root || !readApifyToken(careerOpsRoot())) return Response.json({ error: "Save your Apify token first." }, { status: 400, headers });
    try {
      const script = join(root, "scripts", "run.mjs");
      const { stdout } = await run(process.execPath, [script, "linkedin-posts-once"], {
        cwd: root, env: process.env, windowsHide: true, timeout: 400_000, maxBuffer: 1_000_000,
      });
      return Response.json({ result: JSON.parse(stdout), posts: posts(readLinkedinSettings(careerOpsRoot())) }, { headers });
    } catch { return Response.json({ error: "The LinkedIn scan did not finish. Check the harness status and Apify account." }, { status: 500, headers }); }
  }
  return Response.json({ error: "Unknown action." }, { status: 400, headers });
}
