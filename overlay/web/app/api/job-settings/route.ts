import { join } from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { jobDefaults, readJobSettings, validateJobSettings } from "@/lib/harness-job-settings.mjs";
import { readJsonObject } from "@/lib/json-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export function GET() {
  const minimum = Number(process.env.CAREER_OPS_HARNESS_MIN_SCORE || jobDefaults.minimumScore);
  try {
    return Response.json(readJobSettings(careerOpsRoot(), minimum), { headers });
  } catch {
    return Response.json({ ...jobDefaults, minimumScore: minimum, repair: true }, { headers });
  }
}

export async function POST(request: Request) {
  const body = await readJsonObject<Record<string, unknown>>(request);
  let candidate = body;
  if (body?.section !== undefined) {
    if (body.section !== "drafts" && body.section !== "schedule") return Response.json({ error: "Unknown settings section." }, { status: 400, headers });
    const minimum = Number(process.env.CAREER_OPS_HARNESS_MIN_SCORE || jobDefaults.minimumScore);
    let saved;
    try { saved = readJobSettings(careerOpsRoot(), minimum); } catch { saved = { ...jobDefaults, minimumScore: minimum }; }
    const draftKeys = ["minimumScore", "autoCv", "autoCover", "dailyLimit"];
    const patch = Object.entries(body).filter(([key]) => Object.hasOwn(jobDefaults, key) &&
      (body.section === "drafts" ? draftKeys.includes(key) : !draftKeys.includes(key)));
    candidate = { ...saved, ...Object.fromEntries(patch) };
  }
  const settings = validateJobSettings(candidate);
  if (!settings) return Response.json({ error: "Check the score, scan intervals and non-overlapping hours." }, { status: 400, headers });
  try {
    atomicWrite(join(careerOpsRoot(), ".harness", "job-settings.json"), JSON.stringify(settings, null, 2) + "\n");
    return Response.json(settings, { headers });
  } catch {
    return Response.json({ error: "Could not save job automation settings." }, { status: 500, headers });
  }
}
