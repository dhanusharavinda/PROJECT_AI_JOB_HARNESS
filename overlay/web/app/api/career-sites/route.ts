import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { patchPortalFiltersText } from "@/lib/portals-config.mjs";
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


type WatchFilters = { titles: string[]; excludedTitles: string[]; locations: string[]; excludedLocations: string[] };
type Watchlist = {
  tracked_companies?: unknown[];
  title_filter?: { positive?: string[]; negative?: string[] };
  location_filter?: { allow?: string[]; block?: string[] };
};

function readWatchFilters() {
  const path = portalsConfigPath(careerOpsRoot());
  const source = readFileSync(path, "utf8");
  const config = yaml.load(source) as Watchlist;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Invalid watchlist.");
  const filters = { titles: config.title_filter?.positive ?? [], excludedTitles: config.title_filter?.negative ?? [],
    locations: config.location_filter?.allow ?? [], excludedLocations: config.location_filter?.block ?? [] };
  if (!Object.values(filters).every(value => Array.isArray(value) && value.every(item => typeof item === "string"))) throw new Error("Invalid filters.");
  return { path, config, source, filters, revision: createHash("sha256").update(source).digest("hex") };
}

export function GET() {
  try {
    const { config, filters, revision } = readWatchFilters();
    return Response.json({ filters, revision, companies: config.tracked_companies?.length ?? 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Could not read the active employer watchlist." }, { status: 500 }); }
}

export async function PUT(request: Request) {
  const body = await readJsonObject<{ filters?: WatchFilters; revision?: string }>(request);
  const filters = body?.filters;
  if (!filters || ![filters.titles, filters.excludedTitles, filters.locations, filters.excludedLocations].every(list =>
    Array.isArray(list) && list.length <= 250 && list.every(item => typeof item === "string" && item.trim() && item.length <= 300 && !/[\p{Cc}\p{Cf}]/u.test(item))))
    return Response.json({ error: "Enter up to 250 plain-text terms per list, one per line." }, { status: 400 });
  try {
    const watch = readWatchFilters();
    if (watch.revision !== body.revision) return Response.json({ error: "The watchlist changed since you opened Config. Reload the filters and retry." }, { status: 409 });
    if (isDeepStrictEqual(filters, watch.filters)) return Response.json({ revision: watch.revision });
    const merged = { ...watch.config, title_filter: { ...watch.config.title_filter, positive: filters.titles },
      location_filter: { ...watch.config.location_filter, allow: filters.locations } };
    if (watch.config.title_filter?.negative || filters.excludedTitles.length) merged.title_filter.negative = filters.excludedTitles;
    if (watch.config.location_filter?.block || filters.excludedLocations.length) merged.location_filter.block = filters.excludedLocations;
    const patch = patchPortalFiltersText(watch.source, filters.titles, filters.locations);
    const text = patch && isDeepStrictEqual(yaml.load(patch), merged) ? patch : yaml.dump(merged, { lineWidth: 100, noRefs: true });
    atomicWriteWithBackup(watch.path, text);
    return Response.json({ revision: createHash("sha256").update(text).digest("hex") });
  } catch { return Response.json({ error: "Could not update the active employer watchlist." }, { status: 500 }); }
}
