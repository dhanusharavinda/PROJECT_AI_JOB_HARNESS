import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { readLinkedinSettings, readApifyToken } from "@/lib/harness-linkedin-settings.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const run = promisify(execFile);

export function GET() {
  let result = null;
  try { result = JSON.parse(readFileSync(join(careerOpsRoot(), ".harness", "job-pipeline-status.json"), "utf8")); } catch { /* No run yet. */ }
  try {
    const settings = readLinkedinSettings(careerOpsRoot());
    return Response.json({ result, linkedinEnabled: settings.jobsEnabled, tokenSet: Boolean(readApifyToken(careerOpsRoot())),
      perRunCapUsd: settings.perRunCapUsd }, { headers });
  } catch { return Response.json({ result, error: "Review and save LinkedIn settings in Config." }, { headers }); }
}

export async function POST() {
  const root = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!root) return Response.json({ error: "The harness is unavailable. Start Career Ops through the harness and retry." }, { status: 503, headers });
  try {
    const { stdout } = await run(process.execPath, [join(root, "scripts", "run.mjs"), "job-pipeline"], {
      cwd: root, env: process.env, windowsHide: true, timeout: 560_000, maxBuffer: 1_000_000,
    });
    const result = JSON.parse(stdout);
    return Response.json({ result }, { status: result.busy ? 409 : 200, headers });
  } catch {
    return Response.json({ error: "The discovery run did not finish. Refresh the run status before retrying." }, { status: 500, headers });
  }
}
