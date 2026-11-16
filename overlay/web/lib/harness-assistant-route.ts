import { homedir } from "node:os";
import { join } from "node:path";
import { buildSystemPreamble } from "@/lib/assistant-preamble.mjs";
import { buildConversationContext } from "@/lib/assistant-history.mjs";
import { readApplications, readInbox, findReportFile } from "@/lib/career-ops";
import { getProfilePath, profileRef } from "@/lib/core/profile-path.mjs";
import { spawnHeadlessCli } from "@/lib/spawn-cli.mjs";
import { parseCodexEvent } from "@/lib/run-cli-support.mjs";
import { CAPS } from "@/lib/worker-capabilities.mjs";
import { assistantHistory, assistantModelOptions, buildAssistantPrompt, readAssistantSource, selectAssistantPipeline } from "@/lib/harness-assistant-context.mjs";
import { acquireAssistantSlot, assistantResponse } from "@/lib/harness-assistant-stream.mjs";

type AssistantRequest = {
  root: string;
  binPath: string;
  signal: AbortSignal;
  message: string;
  history?: { role: "user" | "assistant"; content: string }[];
  pageContext?: string;
  substitution?: string | null;
  setup: { hasCv: boolean; onboardingNeeded: boolean; missing: string[] };
  personalization: string[] | null;
};

export async function runHarnessAssistant(request: AssistantRequest) {
  const { root, binPath, signal, message, history = [], pageContext = "", setup, personalization } = request;
  if (typeof message !== "string" || !message.trim() || message.length > 32000 || typeof pageContext !== "string" || pageContext.length > 64000) {
    return Response.json({ error: "Enter a message of up to 32,000 characters." }, { status: 400 });
  }
  let conversation: string;
  try { conversation = buildConversationContext(assistantHistory(history)); }
  catch { return Response.json({ error: "Invalid conversation history." }, { status: 400 }); }
  if (signal.aborted) return Response.json({ error: "The assistant request was cancelled." }, { status: 499 });
  const release = acquireAssistantSlot(root);
  if (!release) return Response.json({ error: "The assistant is answering another request. Wait for it to finish, then try again." }, { status: 429 });
  try {
    const [cv, profile, personalized, custom, modelConfig] = await Promise.all([
      readAssistantSource(join(root, "cv.md"), "CV, primary candidate facts", { root }),
      readAssistantSource(getProfilePath(root), "Saved profile, primary preferences and facts"),
      readAssistantSource(join(root, "modes", "_profile.md"), "Personalization and saved user notes", { root }),
      readAssistantSource(join(root, "modes", "_custom.md"), "User procedural and writing preferences, not candidate facts", { root, limit: 24000 }),
      readAssistantSource(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "Codex model selection", { limit: 128000 }),
    ]);
    let modelArgs: string[];
    try {
      if (!["available", "missing"].includes(modelConfig.state)) throw new Error("Unreadable Codex settings");
      modelArgs = assistantModelOptions(modelConfig.text);
    } catch {
      release();
      return Response.json({ error: "The assistant could not preserve your Codex model settings. Check the default model and provider in Codex configuration." }, { status: 503 });
    }
    const sources = [cv, profile, personalized, custom];
    let pipeline;
    try {
      const applications = readApplications();
      const inbox = readInbox(applications);
      pipeline = selectAssistantPipeline(applications, inbox, message, pageContext);
      const reports = await Promise.all(pipeline.reportIds.map(async (n: string) => {
        const file = findReportFile(n);
        return file ? readAssistantSource(file, `Evaluation report #${n}, derived job analysis`, { root, limit: 36000 })
          : { label: `Evaluation report #${n}`, state: "missing", text: "" };
      }));
      sources.push(...reports);
    } catch {
      pipeline = { state: "unavailable", note: "The current pipeline could not be read. Do not infer counts or statuses from old conversation text." };
    }
    const prompt = buildAssistantPrompt({
      preamble: buildSystemPreamble(profileRef(root)), conversation, message, pageContext,
      setup: { ...setup, personalizationMissingSections: personalization, personalizationReadable: personalization !== null },
      sources, pipeline,
    });
    if (signal.aborted) {
      release();
      return Response.json({ error: "The assistant request was cancelled." }, { status: 499 });
    }
    const child = spawnHeadlessCli(binPath, [
      "exec", "--json", "--color", "never", "--strict-config", "--ignore-user-config",
      "--ephemeral", "--skip-git-repo-check", "--disable", "apps", "--disable", "shell_tool",
      "--disable", "unified_exec", "--disable", "skill_mcp_dependency_install", "--disable", "enable_mcp_apps",
      ...modelArgs, prompt,
    ], { cwd: root, env: process.env }, { cliId: "codex", capabilities: CAPS.localReadOnly });
    // No response cache: a repeated action must not replay, and current saved
    // facts, pipeline changes and the user's latest turn must be reconsidered.
    return assistantResponse(child, { signal, parseEvent: parseCodexEvent, onRelease: release, notice: request.substitution || "" });
  } catch {
    release();
    return Response.json({ error: "The assistant could not start Codex. Check the selected CLI in Config and try again." }, { status: 503 });
  }
}
