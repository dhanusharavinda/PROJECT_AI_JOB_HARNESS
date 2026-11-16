import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const n = new URL(request.url).searchParams.get("report") ?? "";
  if (!/^\d{1,10}$/.test(n)) return Response.json({ error: "Choose a report." }, { status: 400 });
  try {
    const root = careerOpsRoot();
    const name = readdirSync(join(root, "reports")).find(file => new RegExp(`^${n}-[a-z0-9-]+\\.md$`, "i").test(file));
    if (!name) return Response.json({ contact: null }, { headers: { "Cache-Control": "no-store" } });
    const report = readFileSync(join(root, "reports", name), "utf8");
    const url = report.match(/^\*\*URL:\*\*\s+(https:\/\/\S+)$/m)?.[1];
    const saved = JSON.parse(readFileSync(join(root, ".harness", "linkedin-contacts.json"), "utf8"));
    const contact = url && saved && typeof saved === "object" ? saved[url] ?? null : null;
    return Response.json({ contact }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ contact: null }, { headers: { "Cache-Control": "no-store" } }); }
}
