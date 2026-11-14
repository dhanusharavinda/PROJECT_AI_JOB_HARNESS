import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { parseProjectBank } from "@/lib/harness-job-settings.mjs";
import { readJsonObject } from "@/lib/json-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const file = () => join(careerOpsRoot(), ".harness", "project-bank.txt");
const selectionFile = (input: string) => {
  const report = /^\d{1,10}$/.test(input) ? findReportFile(input) : null;
  const number = report && /^(\d{1,10})-/.exec(basename(report))?.[1];
  return number ? join(careerOpsRoot(), ".harness", `report-projects-${Number(number)}.json`) : null;
};

export function GET(request: Request) {
  const report = new URL(request.url).searchParams.get("report");
  try {
    let text = "";
    let projects: string[] = [];
    try { text = readFileSync(file(), "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    if (report) {
      const path = selectionFile(report);
      if (!path) return Response.json({ error: "Open a saved report first." }, { status: 404, headers });
      try { projects = JSON.parse(readFileSync(path, "utf8")); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    return Response.json({ text, projects }, { headers });
  } catch (error) {
    return Response.json({ error: "Could not read the project bank." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ text?: string; report?: string; projects?: string[] }>(request);
  if (typeof body?.report === "string" && /^\d{1,10}$/.test(body.report)) {
    try {
      const path = selectionFile(body.report);
      if (!path) return Response.json({ error: "Open a saved report first." }, { status: 404, headers });
      const bank = parseProjectBank(readFileSync(file(), "utf8")) ?? [];
      const chosen = body.projects;
      if (!Array.isArray(chosen) || chosen.length > 3 || new Set(chosen).size !== chosen.length
        || chosen.some(name => !bank.some(project => project.name === name))) {
        return Response.json({ error: "Choose up to three current projects." }, { status: 400, headers });
      }
      atomicWrite(path, JSON.stringify(chosen));
      return Response.json({ ok: true }, { headers });
    } catch {
      return Response.json({ error: "Could not save the project selection." }, { status: 500, headers });
    }
  }
  const projects = parseProjectBank(body?.text);
  if (!projects) return Response.json({ error: "Use one unique project per line with name, stack, description and an optional HTTPS link." }, { status: 400, headers });
  try {
    const text = projects.map(project => [project.name, project.tech, project.description, project.url].filter(Boolean).join(" | ")).join("\n");
    atomicWrite(file(), text);
    return Response.json({ text, count: projects.length }, { headers });
  } catch {
    return Response.json({ error: "Could not save the project bank." }, { status: 500, headers });
  }
}
