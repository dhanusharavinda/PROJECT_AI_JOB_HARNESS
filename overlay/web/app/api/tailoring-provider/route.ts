import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const defaults = { provider: "codex", ollamaModel: "qwen3.5:9b", deepseekModel: "deepseek-flash" } as const;
const providers = new Set(["codex", "ollama", "deepseek"]);
const ollamaId = /^[a-z0-9][a-z0-9._:-]*(?:\/[a-z0-9][a-z0-9._:-]*)*$/i;
const deepseekId = /^[a-z0-9][a-z0-9._-]*$/i;
const headers = { "Cache-Control": "no-store" };

function settingsPath() {
  return join(careerOpsRoot(), ".harness", "model-settings.json");
}

function validate(body: Record<string, unknown>) {
  const { provider } = body;
  const ollamaModel = typeof body.ollamaModel === "string" ? body.ollamaModel.trim() : "";
  const deepseekModel = typeof body.deepseekModel === "string" ? body.deepseekModel.trim() : "";
  if (typeof provider !== "string" || !providers.has(provider)) return null;
  if (ollamaModel.length > 160 || !ollamaId.test(ollamaModel) || /(?:-|:)cloud$/i.test(ollamaModel)) return null;
  if (deepseekModel.length > 160 || !deepseekId.test(deepseekModel)) return null;
  return { provider, ollamaModel, deepseekModel };
}

function response(settings: { provider: string; ollamaModel: string; deepseekModel: string }) {
  return Response.json({
    ...settings,
    deepseekConfigured: launcherSettings().deepseekConfigured,
  }, { headers });
}

function launcherSettings() {
  try {
    const input = JSON.parse(process.env.CAREER_OPS_HARNESS_PROVIDER_DEFAULTS ?? "{}");
    return { settings: validate(input) ?? defaults, deepseekConfigured: input.deepseekConfigured === true };
  } catch {
    return { settings: defaults, deepseekConfigured: false };
  }
}

export async function GET() {
  const initial = launcherSettings().settings;
  try {
    const saved: unknown = JSON.parse(await readFile(settingsPath(), "utf8"));
    const settings = saved && typeof saved === "object" && !Array.isArray(saved)
      ? validate({ ...initial, ...saved }) : null;
    if (!settings) return Response.json({ error: "Saved CV provider settings are invalid." }, { status: 500, headers });
    return response(settings);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return response(initial);
    return Response.json({ error: "Could not read CV provider settings." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const body = await readJsonObject(request);
  if (!body || Object.keys(body).some(key => !Object.hasOwn(defaults, key))) {
    return Response.json({ error: "Send only the CV provider and model names." }, { status: 400, headers });
  }
  const settings = validate(body);
  if (!settings) return Response.json({ error: "Choose a supported provider and valid model names. Ollama must use a model installed locally." }, { status: 400, headers });

  try {
    atomicWrite(settingsPath(), JSON.stringify(settings, null, 2) + "\n");
    return response(settings);
  } catch {
    return Response.json({ error: "Could not save CV provider settings." }, { status: 500, headers });
  }
}
