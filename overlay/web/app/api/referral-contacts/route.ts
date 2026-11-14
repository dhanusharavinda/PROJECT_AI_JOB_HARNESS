import { readFileSync } from "node:fs";
import { join } from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contact = { name: string; company: string; role: string; url: string };
const headers = { "Cache-Control": "no-store" };
const file = () => join(careerOpsRoot(), ".harness", "referral-contacts.json");
const companyKey = (name: string) => name.normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+(?:ltd|limited|inc|corp|plc|llc)$/, "");

function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') { value += '"'; i++; }
    else if (ch === '"' && (quoted || value === "")) quoted = !quoted;
    else if (!quoted && (ch === "," || ch === "\n")) {
      row.push(value.trim());
      value = "";
      if (ch === "\n") { rows.push(row); row = []; }
    } else value += ch;
  }
  if (quoted) return null;
  if (row.length || value) rows.push([...row, value.trim()]);
  return rows;
}

export function GET(request: Request) {
  const company = new URL(request.url).searchParams.get("company") ?? "";
  try {
    const contacts: Contact[] = JSON.parse(readFileSync(file(), "utf8"));
    const matches = company ? contacts.filter(contact => companyKey(contact.company) === companyKey(company)).slice(0, 12) : [];
    return Response.json({ count: contacts.length, matches }, { headers });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return Response.json({ count: 0, matches: [] }, { headers });
    return Response.json({ error: "Could not read referral contacts." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const body = await readJsonObject<{ csv?: string }>(request);
  if (typeof body?.csv !== "string" || body.csv.length > 2_000_000) {
    return Response.json({ error: "Choose a LinkedIn Connections CSV under 2 MB." }, { status: 400, headers });
  }
  const rows = csvRows(body.csv.replace(/^\uFEFF/, ""));
  const heading = rows?.findIndex(row => row.includes("First Name") && row.includes("Last Name") && row.includes("Company")) ?? -1;
  if (!rows || heading < 0) return Response.json({ error: "Choose the Connections CSV from your LinkedIn export." }, { status: 400, headers });
  const columns = rows[heading];
  const field = (row: string[], name: string) => (row[columns.indexOf(name)] ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replaceAll("\u2014", ",").slice(0, 300);
  const contacts: Contact[] = [];
  const identities = new Set<string>();
  for (const row of rows.slice(heading + 1)) {
    const name = [field(row, "First Name"), field(row, "Last Name")].filter(Boolean).join(" ");
    const company = field(row, "Company");
    const role = field(row, "Position");
    const link = field(row, "URL");
    const url = /^https:\/\/(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/[\w%.-]+\/?$/i.test(link) ? link : "";
    const id = url || JSON.stringify([name.toLowerCase(), companyKey(company)]);
    if (!name || !company || identities.has(id)) continue;
    contacts.push({ name, company, role, url });
    identities.add(id);
  }
  if (!contacts.length) return Response.json({ error: "No connections with company names were found." }, { status: 400, headers });
  try {
    atomicWrite(file(), JSON.stringify(contacts));
    return Response.json({ count: contacts.length }, { headers });
  } catch {
    return Response.json({ error: "Could not save referral contacts." }, { status: 500, headers });
  }
}
