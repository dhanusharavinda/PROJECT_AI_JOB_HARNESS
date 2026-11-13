import type { Metadata } from "next";
import { connection } from "next/server";
import { PageFrame } from "@/components/page-frame";
import { readCalendar, readCalendarExport } from "@/lib/hermes-events.mjs";
import { EventsCalendar, type CalendarData } from "./events-calendar";

export const metadata: Metadata = { title: "Events | career-ops" };

export default async function EventsPage() {
  await connection();
  const eventsDir = process.env.CAREER_OPS_HERMES_EVENTS_DIR ?? "";
  const [calendar, exportFile] = await Promise.all([
    readCalendar(eventsDir),
    readCalendarExport(eventsDir),
  ]);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Dublin" }).format(new Date());

  return (
    <PageFrame className="space-y-6">
      <header>
        <h1 className="font-display text-4xl tracking-tight text-foreground">Events</h1>
        <p className="mt-1.5 text-sm text-muted">AI and careers events from Hermes, in Dublin time.</p>
      </header>
      <EventsCalendar data={{ ...calendar, hasExport: Boolean(exportFile) } as CalendarData} today={today} />
    </PageFrame>
  );
}
