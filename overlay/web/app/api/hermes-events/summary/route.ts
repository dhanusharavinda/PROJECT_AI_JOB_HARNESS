import { readCalendar, summarizeUpcoming } from "@/lib/hermes-events.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const dir = process.env.CAREER_OPS_HERMES_EVENTS_DIR;
  const calendar = dir ? await readCalendar(dir) : { state: "missing", events: [], updatedAt: null };
  return Response.json(summarizeUpcoming(calendar), { headers: { "Cache-Control": "no-store" } });
}
