import { readCalendarExport } from "@/lib/hermes-events.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const eventsDir = process.env.CAREER_OPS_HERMES_EVENTS_DIR;
  const calendar = eventsDir ? await readCalendarExport(eventsDir) : null;
  if (!calendar) return Response.json({ error: "No calendar export available yet." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(calendar, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="career-ops-events.ics"',
      "Cache-Control": "no-store",
    },
  });
}
