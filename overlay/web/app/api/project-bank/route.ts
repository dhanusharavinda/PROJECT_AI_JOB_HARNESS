import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { parseProjectBank } from "@/lib/harness-job-settings.mjs";
import { optionalProjectJson, parseProjectSelection, prepareProjectBank, projectDigest, readProjectBank } from "@/lib/harness-project-selection.mjs";
import { readJsonObject } from "@/lib/json-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const folder = () => join(careerOpsRoot(), ".harness");
const reportNumber = (input: string) => {
  const report = /^\d{1,10}$/.test(input) ? findReportFile(input) : null;
  const number = report && /^(\d{1,10})-/.exec(basename(report))?.[1];
  return number ? Number(number) : null;
};
const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function GET(request: Request) {
  const report = new URL(request.url).searchParams.get("report");
  try {
    const bank = readProjectBank(careerOpsRoot());
    let selection = { mode: "auto", projects: [] as string[] };
    let selectionError = "";
    let receipt = null;
    let receiptMatchesSettings = false;
    let receiptMatchesPdf = false;
    if (report !== null) {
      const number = reportNumber(report);
      if (number === null) return Response.json({ error: "Open a saved report first." }, { status: 404, headers });
      try { selection = parseProjectSelection(optionalProjectJson(join(folder(), `report-projects-${number}.json`)), bank.entries, bank.maxProjects); }
      catch (error) { selectionError = failure(error, "Choose projects again on this report."); }
      receipt = optionalProjectJson(join(folder(), `report-projects-used-${number}.json`));
      if (receipt?.version === 1 && receipt.reportNumber === number && Array.isArray(receipt.projects)) {
        receiptMatchesSettings = !selectionError && receipt.bankDigest === projectDigest({ entries: bank.entries, maxProjects: bank.maxProjects })
          && projectDigest(receipt.selection) === projectDigest(selection);
        if (typeof receipt.pdfFile === "string" && basename(receipt.pdfFile) === receipt.pdfFile && receipt.pdfFile.endsWith(".pdf")) {
          try { receiptMatchesPdf = receipt.pdfDigest === projectDigest(readFileSync(join(careerOpsRoot(), "output", receipt.pdfFile))); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
        }
      } else receipt = null;
    }
    return Response.json({ ...bank, projects: selection.projects, selection, selectionError, receipt, receiptMatchesSettings, receiptMatchesPdf }, { headers });
  } catch (error) {
    return Response.json({ error: failure(error, "Could not read the project bank.") }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ text?: string; entries?: unknown[]; maxProjects?: number; report?: string; projects?: string[]; mode?: string }>(request);
  if (!body) return Response.json({ error: "Send a valid project bank or selection." }, { status: 400, headers });
  if (body.report !== undefined) {
    if (typeof body.report !== "string") return Response.json({ error: "Open a saved report first." }, { status: 400, headers });
    const number = reportNumber(body.report);
    if (number === null) return Response.json({ error: "Open a saved report first." }, { status: 404, headers });
    try {
      const bank = readProjectBank(careerOpsRoot());
      const value = body.mode === undefined ? body.projects : { mode: body.mode, projects: body.projects };
      if (value === undefined) throw new Error("Choose automatic or manual project selection.");
      const selection = parseProjectSelection(value, bank.entries, bank.maxProjects);
      atomicWrite(join(folder(), `report-projects-${number}.json`), JSON.stringify(selection));
      return Response.json({ ok: true, selection }, { headers });
    } catch (error) {
      return Response.json({ error: failure(error, "Could not save the project selection.") }, { status: 400, headers });
    }
  }
  try {
    const current = readProjectBank(careerOpsRoot());
    let entries = body.entries;
    if (entries === undefined && typeof body.text === "string") {
      const legacy = parseProjectBank(body.text);
      if (!legacy) throw new Error("Every project needs a unique name, tools, contribution and an optional HTTPS link.");
      entries = legacy.map(project => ({ ...project, ...current.entries.find(entry => projectDigest({ name: entry.name,
        tech: entry.tech, description: entry.description, ...(entry.url ? { url: entry.url } : {}) }) === projectDigest(project)) }));
    }
    const saved = prepareProjectBank(entries, body.maxProjects ?? current.maxProjects);
    atomicWrite(join(folder(), "project-bank-settings.json"), JSON.stringify(saved.settings, null, 2));
    atomicWrite(join(folder(), "project-bank.txt"), saved.text);
    return Response.json({ text: saved.text, entries: saved.entries, maxProjects: saved.maxProjects, count: saved.entries.length }, { headers });
  } catch (error) {
    return Response.json({ error: failure(error, "Could not save the project bank.") }, { status: 400, headers });
  }
}
