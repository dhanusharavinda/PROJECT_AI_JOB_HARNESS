import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { readLinkedinSettings, readApifyToken } from "@/lib/harness-linkedin-settings.mjs";
import { readJobSourceSettings, jobSourceDefaults, validateJobSourceSettings, fantasticFields, irishjobsFields, indeedFields, broadPlatforms } from "@/lib/harness-job-source-settings.mjs";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);
const reply = (payload: unknown, status = 200) => Response.json(payload, { status, headers });
const storedJobIds = ["employer", "broad", "fantastic", "irishjobs", "indeed"] as const;
type StoredJobId = typeof storedJobIds[number];
type SourceId = StoredJobId | "linkedin";
const linkedSwitches = { linkedin: "jobsEnabled", posts: "postsEnabled", company: "companyLookupEnabled", profile: "profileLookupEnabled" } as const;
const fieldLists = { fantasticFields, irishjobsFields, indeedFields, broadPlatforms };

function readReceipt(name: string, fallback: unknown) {
  try { return JSON.parse(readFileSync(join(careerOpsRoot(), ".harness", name), "utf8")); }
  catch { return fallback; }
}

function evaluationUsage() {
  const dir = process.env.CAREER_OPS_HARNESS_STATE_DIR;
  const stats = new Map();
  if (!dir || !existsSync(join(dir, "state.sqlite"))) return stats;
  let db;
  try {
    db = new DatabaseSync(join(dir, "state.sqlite"), { readOnly: true });
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='discovery_evaluations'").get()) return stats;
    for (const row of db.prepare(`SELECT run_started_at, COUNT(*) AS jobs,
      SUM(CASE WHEN status='evaluated' THEN 1 ELSE 0 END) AS scored,
      SUM(CASE WHEN status IN ('queued','running','retry') THEN 1 ELSE 0 END) AS pending,
      SUM(model_calls) AS calls,SUM(unknown_usage) AS unmetered, SUM(input_tokens + output_tokens) AS tokens,
      SUM(cached_tokens) AS cached FROM discovery_evaluations WHERE run_started_at IS NOT NULL GROUP BY run_started_at`).all()) {
      stats.set(row.run_started_at, { jobs: row.jobs, scored: row.scored, pending: row.pending, calls: row.calls,
        unmetered: row.unmetered, tokens: row.tokens, cached: row.cached });
    }
  } catch { /* A discovery receipt remains readable while a worker migrates its SQLite database. */ }
  finally { db?.close(); }
  return stats;
}

function meteredReceipts(result: { startedAt?: string; finishedAt?: string; usage?: unknown } | null) {
  const evaluations = evaluationUsage();
  const decorate = (item: { startedAt?: string } | null) => item && ({ ...item, evaluation: evaluations.get(item.startedAt) });
  const history = readReceipt("job-pipeline-history.json", []);
  const rows = Array.isArray(history) ? history : [];
  // Reconciliation updates history after Apify posts the final item charges.
  const settled = result?.finishedAt && rows.find(row => row.startedAt === result.startedAt)?.usage;
  const latest = settled ? { ...result, usage: settled } : result;
  return { result: decorate(latest), history: rows.map(decorate) };
}

function configuration() {
  const settings = readJobSourceSettings(careerOpsRoot());
  const linkedin = readLinkedinSettings(careerOpsRoot());
  const sources: { id: SourceId; label: string; enabled: boolean; paid: boolean }[] = [
    { id: "employer", label: "Career Ops employer boards", enabled: settings.employer.enabled, paid: false },
    { id: "broad", label: "Career Ops broad ATS", enabled: settings.broad.enabled, paid: false },
    { id: "linkedin", label: "LinkedIn Jobs", enabled: linkedin.jobsEnabled, paid: true },
    { id: "fantastic", label: "Fantastic.jobs career sites", enabled: settings.fantastic.enabled, paid: true },
    { id: "irishjobs", label: "IrishJobs", enabled: settings.irishjobs.enabled, paid: true },
    { id: "indeed", label: "Indeed Ireland", enabled: settings.indeed.enabled, paid: true },
  ];
  const controls = { ...Object.fromEntries(sources.map(source => [source.id, source.enabled])),
    broad: settings.broad.enabled || settings.broad.scheduled,
    posts: linkedin.postsEnabled, company: linkedin.companyLookupEnabled, profile: linkedin.profileLookupEnabled };
  return { settings, sources, controls, jobIntervalMinutes: linkedin.jobIntervalMinutes, postIntervalMinutes: linkedin.postIntervalMinutes,
    profileMaxPerDay: linkedin.profileMaxPerDay, monthlyCapUsd: linkedin.monthlyCapUsd, linkedinEnabled: linkedin.jobsEnabled, tokenSet: Boolean(readApifyToken(careerOpsRoot())), perRunCapUsd: linkedin.perRunCapUsd };
}

export function GET(request: Request) {
  if (new URL(request.url).searchParams.has("controls")) {
    try { return reply(configuration()); }
    catch { return reply({ error: "Review and save the job and LinkedIn settings below to restore the source switches." }, 409); }
  }
  const { result, history } = meteredReceipts(readReceipt("job-pipeline-status.json", null));
  try { return reply({ ...configuration(), result, history, ...fieldLists }); }
  catch {
    let settings;
    try { settings = readJobSourceSettings(careerOpsRoot()); } catch { /* Repair only the invalid source preferences. */ }
    return reply({ result, history, settings: settings || jobSourceDefaults, ...fieldLists, repair: !settings,
      error: settings ? "Review and save LinkedIn discovery settings in Config." : "Review and save job sources in Config." });
  }
}

export async function PUT(request: Request) {
  const body = await readJsonObject<{ section?: string; settings?: unknown; originalBroad?: { enabled: boolean; scheduled: boolean } }>(request);
  const settings = validateJobSourceSettings(body?.section === "options" ? body.settings : body);
  if (!settings) return reply({ error: "Check each source’s required search terms, dates, limits and filter combinations." }, 400);
  if (body?.section === "options") {
    // An options form can be open while the owner changes switches in another tab.
    try {
      const current = readJobSourceSettings(careerOpsRoot());
      for (const id of storedJobIds) if (id !== "broad") settings[id].enabled = current[id].enabled;
      const original = body.originalBroad;
      const keys = ["enabled", "scheduled"] as const;
      if (original && keys.some(key => typeof original[key] !== "boolean")) return reply({ error: "Reload Config and check the broad ATS settings." }, 400);
      if (original && keys.some(key => settings.broad[key] !== original[key]) && keys.some(key => current.broad[key] !== original[key])) {
        return reply({ error: "The broad ATS switch changed while you were editing. Reload Config and choose its manual and scheduled modes again." }, 409);
      }
      for (const key of keys) if (!original || settings.broad[key] === original[key]) settings.broad[key] = current.broad[key];
    } catch { /* Saving a reviewed options form also repairs an unreadable file. */ }
  }
  try {
    atomicWrite(join(careerOpsRoot(), ".harness", "job-sources.json"), JSON.stringify(settings, null, 2) + "\n");
    return reply({ settings });
  } catch { return reply({ error: "Could not write the job source settings." }, 500); }
}

export async function PATCH(request: Request) {
  const body = await readJsonObject<{ source?: string; enabled?: boolean }>(request);
  if (typeof body?.source !== "string" || typeof body.enabled !== "boolean") return reply({ error: "Choose a source and its on or off state." }, 400);
  const { source, enabled } = body;
  try {
    const root = careerOpsRoot();
    if (Object.hasOwn(linkedSwitches, source)) {
      const settings = readLinkedinSettings(root);
      settings[linkedSwitches[source as keyof typeof linkedSwitches]] = enabled;
      atomicWrite(join(root, ".harness", "linkedin-settings.json"), JSON.stringify(settings, null, 2) + "\n");
    } else if (storedJobIds.includes(source as StoredJobId)) {
      const settings = readJobSourceSettings(root);
      if (source === "broad") {
        if (!enabled) { settings.broad.enabled = false; settings.broad.scheduled = false; }
        else if (!settings.broad.scheduled) settings.broad.enabled = true;
      } else settings[source as StoredJobId].enabled = enabled;
      atomicWrite(join(root, ".harness", "job-sources.json"), JSON.stringify(settings, null, 2) + "\n");
      if (source === "broad") return reply({ source, enabled, broad: { enabled: settings.broad.enabled, scheduled: settings.broad.scheduled } });
    } else return reply({ error: "Choose a listed source." }, 400);
    return reply({ source, enabled });
  } catch { return reply({ error: "Could not save this switch. Review the saved search settings and retry." }, 500); }
}

export async function POST(request: Request) {
  const root = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!root) return reply({ error: "The harness is unavailable. Start Career Ops through the harness and retry." }, 503);
  const config = (() => { try { return configuration(); } catch { return null; } })();
  if (!config) return reply({ error: "Review and save job discovery settings in Config before running." }, 400);
  const body = request.body ? await readJsonObject<{ sources?: unknown }>(request) : {};
  if (!body) return reply({ error: "Invalid job source selection." }, 400);
  const enabled = config.sources.filter(source => source.enabled).map(source => source.id);
  let selected = enabled;
  if (config.settings.mode === "pick") {
    if (!Array.isArray(body.sources) || !body.sources.length || body.sources.some(id => !enabled.includes(id))
      || new Set(body.sources).size !== body.sources.length) return reply({ error: "Select one or more enabled job sources and retry." }, 400);
    selected = body.sources;
  } else if (body.sources !== undefined) {
    return reply({ error: "Source selection changed. Reload the pipeline to use the current settings." }, 409);
  }
  if (!selected.length) return reply({ error: "Enable a job source in Config before running the pipeline." }, 400);
  try {
    const { stdout } = await run(process.execPath, [join(root, "scripts", "run.mjs"), "job-pipeline", "--sources=" + selected.join(",")], {
      cwd: root, env: process.env, windowsHide: true, timeout: (14 + 7 * selected.filter(id => id === "irishjobs" || id === "indeed").length + (selected.includes("broad") ? Number(config.settings.broad.maxMinutes ?? 60) : 0)) * 60_000, maxBuffer: 1_000_000,
    });
    const result = JSON.parse(stdout);
    return reply(meteredReceipts(result), result.busy ? 409 : 200);
  } catch {
    return reply({ error: "The discovery run did not finish. Refresh the run status before retrying." }, 500);
  }
}
