import { readFileSync } from "node:fs";
import * as yaml from "js-yaml";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
const hosts = new Set(["job-boards.greenhouse.io", "job-boards.eu.greenhouse.io", "boards.greenhouse.io",
  "jobs.lever.co", "jobs.eu.lever.co", "jobs.ashbyhq.com"]);

export async function POST(request: Request) {
  const body = await readJsonObject<{ name?: string; url?: string; save?: boolean }>(request);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const value = typeof body?.url === "string" ? body.url.trim() : "";
  let url;
  try {
    url = new URL(value);
    const workday = /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(url.hostname);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash
      || !(hosts.has(url.hostname) || workday)
      || !(workday ? /^\/(?:[a-z]{2}-[a-z]{2}\/)?[\w.-]+\/?$/i : /^\/[\w.-]+\/?$/).test(url.pathname)) throw new Error();
  } catch {
    return Response.json({ error: "Enter a Greenhouse, Lever, Ashby or Workday board URL, such as the board homepage." }, { status: 400 });
  }
  if (!name || name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    return Response.json({ error: "Enter the company name." }, { status: 400 });
  }
  const board = url.href.replace(/\/$/, "");
  if (body?.save !== true) {
    try {
      const result = await fetch(board, { signal: AbortSignal.timeout(8000), redirect: "manual" });
      await result.body?.cancel();
      if (!result.ok) return Response.json({ error: "The board did not return a successful response. Check the exact careers board URL." }, { status: 422 });
      return Response.json({ message: "The board page responded. Use Check portal health after saving to verify the scanner." });
    } catch {
      return Response.json({ error: "The board could not be reached." }, { status: 422 });
    }
  }
  try {
    const path = portalsConfigPath(careerOpsRoot());
    const config = yaml.load(readFileSync(path, "utf8")) as { tracked_companies?: Array<{ name?: string; careers_url?: string; enabled?: boolean }> };
    if (!config || !Array.isArray(config.tracked_companies)) throw new Error();
    if (config.tracked_companies.some(row => row.careers_url?.replace(/\/$/, "") === board)) {
      return Response.json({ error: "This careers board is already in the watchlist." }, { status: 409 });
    }
    config.tracked_companies.push({ name, careers_url: board, enabled: true });
    atomicWriteWithBackup(path, yaml.dump(config, { lineWidth: 100, noRefs: true }));
    return Response.json({ message: "Career site added." });
  } catch {
    return Response.json({ error: "Could not update the watchlist. Check the configured YAML file." }, { status: 500 });
  }
}
