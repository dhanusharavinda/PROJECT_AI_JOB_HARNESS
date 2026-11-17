import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { readLinkedinSettings, readApifyToken } from "@/lib/harness-linkedin-settings.mjs";
import { readJobSourceSettings, jobSourceDefaults, validateJobSourceSettings, fantasticFields, broadPlatforms } from "@/lib/harness-job-source-settings.mjs";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);
const reply = (payload: unknown, status = 200) => Response.json(payload, { status, headers });
type SourceId = "employer" | "broad" | "linkedin" | "fantastic";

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

function meteredReceipts(result: { startedAt?: string } | null) {
  const evaluations = evaluationUsage();
  const decorate = (item: { startedAt?: string } | null) => item && ({ ...item, evaluation: evaluations.get(item.startedAt) });
  const history = readReceipt("job-pipeline-history.json", []);
  return { result: decorate(result), history: Array.isArray(history) ? history.map(decorate) : [] };
}

function configuration() {
  const settings = readJobSourceSettings(careerOpsRoot());
  const linkedin = readLinkedinSettings(careerOpsRoot());
  const sources: { id: SourceId; label: string; enabled: boolean; paid: boolean }[] = [
    { id: "employer", label: "Career Ops employer boards", enabled: settings.employer.enabled, paid: false },
    { id: "broad", label: "Career Ops broad ATS", enabled: settings.broad.enabled, paid: false },
    { id: "linkedin", label: "LinkedIn Jobs", enabled: linkedin.jobsEnabled, paid: true },
    { id: "fantastic", label: "Fantastic.jobs career sites", enabled: settings.fantastic.enabled, paid: true },
  ];
  return { settings, sources, linkedinEnabled: linkedin.jobsEnabled, tokenSet: Boolean(readApifyToken(careerOpsRoot())), perRunCapUsd: linkedin.perRunCapUsd };
}

export function GET() {
  const { result, history } = meteredReceipts(readReceipt("job-pipeline-status.json", null));
  try { return reply({ ...configuration(), result, history, fantasticFields, broadPlatforms }); }
  catch {
    let settings;
    try { settings = readJobSourceSettings(careerOpsRoot()); } catch { /* Repair only the invalid source preferences. */ }
    return reply({ result, history, settings: settings || jobSourceDefaults, fantasticFields, broadPlatforms, repair: !settings,
      error: settings ? "Review and save LinkedIn discovery settings in Config." : "Review and save job sources in Config." });
  }
}

export async function PUT(request: Request) {
  const settings = validateJobSourceSettings(await readJsonObject(request));
  if (!settings) return reply({ error: "Check the result limits, earliest date and employee range. A missing-location search requires empty location lists." }, 400);
  try {
    atomicWrite(join(careerOpsRoot(), ".harness", "job-sources.json"), JSON.stringify(settings, null, 2) + "\n");
    return reply({ settings });
  } catch { return reply({ error: "Could not write the job source settings." }, 500); }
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
      cwd: root, env: process.env, windowsHide: true, timeout: (14 + (selected.includes("broad") ? Number(config.settings.broad.maxMinutes ?? 60) : 0)) * 60_000, maxBuffer: 1_000_000,
    });
    const result = JSON.parse(stdout);
    return reply(meteredReceipts(result), result.busy ? 409 : 200);
  } catch {
    return reply({ error: "The discovery run did not finish. Refresh the run status before retrying." }, 500);
  }
}
