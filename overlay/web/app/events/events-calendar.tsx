"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Code2, Download, ExternalLink, List, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

type Event = {
  id: string;
  title: string;
  organiser: string | null;
  day: string;
  start: string;
  end: string | null;
  city: string | null;
  venue: string | null;
  isGalway: boolean;
  isHackathon: boolean;
  sourceUrl: string | null;
  registrationUrl: string | null;
  registrationStatus: string | null;
  registrationDeadline?: string | null;
  status: string;
  cost: string | null;
  reason: string | null;
};

type Check = { status: string; checkedAt: string | null; note: string | null };

export type CalendarData = {
  state: "ready" | "missing" | "unavailable";
  events: Event[];
  coverage: Record<string, Check | undefined>;
  updatedAt: string | null;
  hasExport?: boolean;
};

const zone = "Europe/Dublin";
const monthLabel = new Intl.DateTimeFormat("en-IE", { month: "long", year: "numeric", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-IE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", timeZone: "UTC" });
const hour = new Intl.DateTimeFormat("en-IE", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone });
const stamp = new Intl.DateTimeFormat("en-IE", { dateStyle: "medium", timeStyle: "short", timeZone: zone });
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const filterClass = "min-h-10 rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50";
const readStateKey = "career-ops-events-read-v1";
type ReadState = { known: string[]; unread: string[] };

function storedReadState(): ReadState | null {
  try {
    const value = JSON.parse(localStorage.getItem(readStateKey) ?? "null");
    if (Array.isArray(value?.known) && Array.isArray(value?.unread)
      && value.known.every((id: unknown) => typeof id === "string")
      && value.unread.every((id: unknown) => typeof id === "string")) return value;
  } catch { /* Browser storage may be disabled. */ }
  return null;
}

function saveReadState(value: ReadState) {
  try { localStorage.setItem(readStateKey, JSON.stringify(value)); } catch { /* Keep this session usable. */ }
}

function monthDays(month: string) {
  const [year, number] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) =>
    new Date(Date.UTC(year, number - 1, index - offset + 1)).toISOString().slice(0, 10));
}

function moveMonth(month: string, step: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7);
}

function tags(event: Event) {
  const links = [event.sourceUrl, event.registrationUrl].filter(Boolean);
  const has = (domain: RegExp) => links.some(link => domain.test(new URL(link!).hostname));
  const sources = [];
  if (has(/(^|\.)gradireland\.com$/i)) sources.push("GradIreland");
  if (has(/(^|\.)eventbrite\.(com|ie|co\.uk)$/i)) sources.push("Eventbrite");
  return sources.length ? sources : ["Other organisers"];
}

function isArchived(event: Event, today: string) {
  const lastDay = event.end && event.end >= event.start
    ? dateOnly.test(event.end) ? event.end : new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date(event.end))
    : event.day;
  return lastDay < today || ["cancelled", "excluded", "postponed"].includes(event.status);
}

function eventStatus(event: Event, archived: boolean) {
  if (event.status === "cancelled") return "Cancelled";
  if (event.status === "postponed") return "Postponed";
  if (event.status === "excluded") return "Restricted attendance";
  if (event.registrationStatus === "sold_out") return "Sold out";
  if (event.registrationStatus === "closed") return "Registration closed";
  if (archived) return "Past event";
  if (event.registrationStatus === "waitlist") return "Waitlist";
  if (event.registrationStatus === "open") return "Registration open";
  return "Registration unconfirmed";
}

function HackathonLabel() {
  return <span className="inline-flex items-center gap-1 rounded-sm bg-brand-soft px-1.5 py-0.5 text-xs font-medium text-brand-text">
    <Code2 className="size-3.5 shrink-0" aria-hidden /> Hackathon
  </span>;
}

function times(event: Event) {
  if (dateOnly.test(event.start)) return "Time to be confirmed";
  return event.end && !dateOnly.test(event.end)
    ? `${hour.format(new Date(event.start))} to ${hour.format(new Date(event.end))}`
    : hour.format(new Date(event.start));
}

function CheckLine({ label, check }: { label: string; check?: Check }) {
  const status = check?.status === "ok" ? "Checked" : check ? "Check needs attention" : "No check recorded";
  return (
    <li>
      <span className="font-medium text-foreground">{label}</span>{" "}
      <span className="text-muted">{status}{check?.checkedAt ? ` · ${stamp.format(new Date(check.checkedAt))}` : ""}</span>
      {check?.note && <p className="mt-0.5 text-muted">{check.note}</p>}
    </li>
  );
}

export function EventsCalendar({ data, today, initialEvent }: { data: CalendarData; today: string; initialEvent?: string }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [view, setView] = useState<"month" | "list">(initialEvent ? "list" : "month");
  const [period, setPeriod] = useState(initialEvent && data.events.some(event => event.id === initialEvent && isArchived(event, today)) ? "history" : "upcoming");
  const [location, setLocation] = useState("all");
  const [source, setSource] = useState("all");
  const [kind, setKind] = useState("all");
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedId, setSelectedId] = useState(initialEvent ?? "");
  const [readState, setReadState] = useState<ReadState | null>(null);
  useEffect(() => {
    if (data.state !== "ready") return;
    const previous = storedReadState();
    const ids = data.events.map(event => event.id);
    const known = new Set(previous?.known ?? ids);
    const unread = new Set(previous?.unread ?? []);
    for (const event of data.events) {
      if (!known.has(event.id) && !isArchived(event, today)) unread.add(event.id);
      known.add(event.id);
    }
    if (initialEvent) unread.delete(initialEvent);
    const next = { known: [...known], unread: [...unread] };
    saveReadState(next);
    setReadState(next);
  }, [data.events, data.state, initialEvent, today]);

  const unreadIds = new Set(readState?.unread ?? []);
  const unreadCount = data.events.filter(event => unreadIds.has(event.id) && !isArchived(event, today)).length;

  function markRead(ids: string[]) {
    if (!readState) return;
    const read = new Set(ids);
    const next = { ...readState, unread: readState.unread.filter(id => !read.has(id)) };
    saveReadState(next);
    setReadState(next);
  }

  const filtered = data.events.filter(event => {
    const archived = isArchived(event, today);
    return (period === "all" || (period === "new" ? !archived && unreadIds.has(event.id) : (period === "history") === archived))
      && (location === "all" || (location === "galway") === event.isGalway)
      && (source === "all" || tags(event).includes(source))
      && (kind === "all" || event.isHackathon);
  });
  const byDay = new Map<string, Event[]>();
  for (const event of filtered) {
    const dayEvents = byDay.get(event.day) ?? [];
    dayEvents.push(event);
    byDay.set(event.day, dayEvents);
  }
  const days = monthDays(month);
  const inMonth = filtered.filter(event => event.day.startsWith(month));
  const list = view === "month" ? selectedDay ? byDay.get(selectedDay) ?? [] : inMonth : filtered;
  const entries = period === "history" && view === "list" ? [...list].reverse() : list;
  const selected = entries.find(event => event.id === selectedId) ?? entries[0];

  function resetSelection() {
    setSelectedDay("");
    setSelectedId("");
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-muted">
            <span id="event-period-label">Period</span>
            <select aria-labelledby="event-period-label" value={period} className={filterClass} onChange={event => { setPeriod(event.target.value); resetSelection(); }}>
              <option value="upcoming">Upcoming</option><option value="new">New ({unreadCount})</option><option value="history">History</option><option value="all">All events</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            <span id="event-location-label">Location</span>
            <select aria-labelledby="event-location-label" value={location} className={filterClass} onChange={event => { setLocation(event.target.value); resetSelection(); }}>
              <option value="all">All locations</option><option value="galway">Galway</option><option value="elsewhere">Elsewhere or online</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            <span id="event-source-label">Source</span>
            <select aria-labelledby="event-source-label" value={source} className={filterClass} onChange={event => { setSource(event.target.value); resetSelection(); }}>
              <option value="all">All sources</option><option>GradIreland</option><option>Eventbrite</option><option>Other organisers</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            <span id="event-kind-label">Type</span>
            <select aria-labelledby="event-kind-label" value={kind} className={filterClass} onChange={event => { setKind(event.target.value); resetSelection(); }}>
              <option value="all">All types</option><option value="hackathon">Hackathons</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-end">
          {unreadCount > 0 && <Button type="button" variant="ghost" onClick={() => markRead(readState?.unread ?? [])}>Mark all new as read</Button>}
          <Button type="button" variant="outline" disabled={refreshing} onClick={() => startRefresh(() => router.refresh())}>
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden /> {refreshing ? "Refreshing" : "Refresh"}
          </Button>
          {data.hasExport && <a className={buttonVariants({ variant: "outline" })} href="/api/hermes-events/calendar">
            <Download className="size-4" aria-hidden /> Download ICS
          </a>}
        </div>
      </div>

      {data.state !== "ready" && <p role="status" className="rounded-md border border-border bg-surface p-4 text-sm text-muted">
        {data.state === "missing" ? "No Hermes events have been saved yet. Refresh after the first events digest."
          : "Hermes event data could not be read. Check the last events run, then refresh."}
      </p>}
      {data.state === "ready" && <p role="status" className="text-sm text-muted">
        {unreadCount > 0 ? `${unreadCount} newly scraped ${unreadCount === 1 ? "event" : "events"} to review.` : "No unread new events."}
        {" Tracked in this browser."}
        {data.updatedAt && ` Last scan: ${stamp.format(new Date(data.updatedAt))}.`}
      </p>}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(276px,0.46fr)]">
        <section aria-label="Calendar and agenda" className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface/35">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 border-b border-border px-3 py-3 sm:px-4">
            <div className="flex items-center gap-1">
              {view === "month" && <Button type="button" variant="ghost" size="icon" aria-label="Previous month" onClick={() => { setMonth(moveMonth(month, -1)); resetSelection(); }}><ChevronLeft className="size-4" aria-hidden /></Button>}
              <h2 aria-live="polite" className="min-w-0 text-base font-semibold text-foreground">
                {view === "month" ? monthLabel.format(new Date(`${month}-01`)) : "Agenda"}
              </h2>
              {view === "month" && <>
                <Button type="button" variant="ghost" size="icon" aria-label="Next month" onClick={() => { setMonth(moveMonth(month, 1)); resetSelection(); }}><ChevronRight className="size-4" aria-hidden /></Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setMonth(today.slice(0, 7)); resetSelection(); }}>Today</Button>
              </>}
            </div>
            <div role="group" aria-label="Calendar view" className="flex gap-0.5 rounded-md border border-border p-0.5">
              <Button type="button" variant="ghost" size="sm" aria-pressed={view === "month"} className={cn(view === "month" && "bg-surface-hover text-foreground")} onClick={() => { setView("month"); resetSelection(); }}><CalendarDays className="size-3.5" aria-hidden /> Month</Button>
              <Button type="button" variant="ghost" size="sm" aria-pressed={view === "list"} className={cn(view === "list" && "bg-surface-hover text-foreground")} onClick={() => { setView("list"); resetSelection(); }}><List className="size-3.5" aria-hidden /> List</Button>
            </div>
          </div>
          {view === "month" ? <>
            <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted">
              {weekdays.map(day => <abbr key={day} title={day} className="px-0.5 py-2 no-underline">{day.slice(0, 3)}</abbr>)}
            </div>
            <div className="grid grid-cols-7" aria-label="Days of the month">
              {days.map((day, index) => {
                const options = byDay.get(day) ?? [];
                const newOnDay = options.filter(event => unreadIds.has(event.id)).length;
                const first = options.find(event => event.isHackathon) ?? options[0];
                const hasHackathon = Boolean(first?.isHackathon);
                const inCurrentMonth = day.startsWith(month);
                const currentDay = day === today;
                return (
                  <button type="button" key={day} aria-pressed={day === selectedDay} aria-current={currentDay ? "date" : undefined}
                    aria-label={`${longDay.format(new Date(day))}, ${options.length} ${options.length === 1 ? "event" : "events"}${newOnDay ? `, ${newOnDay} new` : ""}${hasHackathon ? ", includes a hackathon" : ""}`}
                    className={cn("flex min-h-12 min-w-0 flex-col items-start gap-1 overflow-hidden border-b border-r border-border p-1.5 text-left tabular-nums hover:bg-surface-hover focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60 sm:min-h-20 sm:p-2",
                      index % 7 === 6 && "border-r-0", index % 7 >= 5 && "bg-surface/50",
                      day === selectedDay && "bg-brand-soft", !inCurrentMonth && "text-muted")}
                    onClick={() => {
                      setSelectedDay(day === selectedDay ? "" : day);
                      setSelectedId(day === selectedDay ? "" : first?.id ?? "");
                      if (day !== selectedDay && first) markRead([first.id]);
                    }}>
                    <span className={cn("grid size-6 place-items-center rounded-md text-xs", currentDay && "bg-brand-soft font-semibold text-brand-text")}>{Number(day.slice(-2))}</span>
                    {options.length > 0 && <>
                      <span className="ml-1.5 inline-flex items-center gap-1 text-xs text-brand-text max-sm:flex sm:hidden" aria-hidden>
                        {hasHackathon ? <Code2 className="size-3.5" /> : <span className="size-1.5 rounded-full bg-brand" />}
                        {options.length > 1 ? options.length : ""}
                      </span>
                      {newOnDay > 0 && <span className="rounded-sm bg-brand-soft px-1 text-[10px] font-semibold text-brand-text">{newOnDay} new</span>}
                      <span className="hidden w-full min-w-0 items-center gap-1 rounded-sm bg-brand-soft px-1 py-0.5 text-[11px] leading-tight text-brand-text sm:flex" title={first.title}>
                        {hasHackathon && <Code2 className="size-3 shrink-0" aria-hidden />}
                        <span className="truncate">{first.title}</span>
                      </span>
                      {options.length > 1 && <span className="hidden pl-1 text-[11px] text-muted sm:block">+{options.length - 1} more</span>}
                    </>}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs text-muted sm:px-4">
              <span>{inMonth.length} {inMonth.length === 1 ? "event" : "events"} this month</span>
              {selectedDay && <button type="button" className="text-brand-text underline-offset-2 hover:underline focus-visible:outline-brand" onClick={resetSelection}>Show whole month</button>}
            </div>
          </> : (
            entries.length ? <ul className="divide-y divide-border">
              {entries.map(event => (
                <li key={event.id}>
                  <button type="button" aria-pressed={event.id === selected?.id} className={cn("flex w-full items-start gap-4 px-4 py-3 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50", event.id === selected?.id && "bg-brand-soft")}
                    onClick={() => { setSelectedId(event.id); markRead([event.id]); }}>
                    <span className="w-14 shrink-0 text-sm tabular-nums text-muted">{shortDay.format(new Date(event.day))}</span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                        <span className="break-words">{event.title}</span>
                        {unreadIds.has(event.id) && <span className="rounded-sm bg-brand-soft px-1.5 py-0.5 text-xs font-semibold text-brand-text">New</span>}
                        {event.isHackathon && <HackathonLabel />}
                      </span>
                      <span className="text-xs text-muted">{[event.city, times(event),
                        ["closed", "sold_out", "waitlist"].includes(event.registrationStatus ?? "") ? eventStatus(event, isArchived(event, today)) : null]
                        .filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul> : <p className="p-4 text-sm text-muted">No events match these filters.</p>
          )}
        </section>

        <section aria-label="Event details" className="min-w-0 self-start rounded-lg border border-border bg-surface/35">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-base font-semibold text-foreground">{selectedDay && view === "month" ? longDay.format(new Date(selectedDay)) : "Event details"}</h2>
          </div>
          {entries.length > 1 && view === "month" && <label className="grid gap-1 px-4 pt-4 text-xs text-muted">
            <span id="event-entry-label">Event</span>
            <select aria-labelledby="event-entry-label" value={selected?.id ?? ""} className={cn(filterClass, "w-full")} onChange={event => { setSelectedId(event.target.value); markRead([event.target.value]); }}>
              {entries.map(event => <option key={event.id} value={event.id}>{shortDay.format(new Date(event.day))} · {event.title}</option>)}
            </select>
          </label>}
          {selected ? <div className="space-y-4 p-4">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span>{longDay.format(new Date(selected.day))}</span>
                <span>{eventStatus(selected, isArchived(selected, today))}</span>
                {unreadIds.has(selected.id) && <span className="rounded-sm bg-brand-soft px-1.5 py-0.5 font-semibold text-brand-text">New</span>}
                {selected.isHackathon && <HackathonLabel />}
              </div>
              <h3 className="break-words text-xl font-semibold leading-tight">{selected.title}</h3>
              {selected.organiser && <p className="mt-1 break-words text-sm text-muted">{selected.organiser}</p>}
            </div>
            <dl className="grid gap-1.5 border-y border-border py-3 text-sm">
              {[
                ["Time", times(selected)],
                ["Location", [selected.venue, selected.city].filter((value, index, all) => value && all.indexOf(value) === index).join(", ") || null],
                ["Cost", selected.cost], ["Source", tags(selected).join(", ")],
                ["Registration deadline", selected.registrationDeadline ? dateOnly.test(selected.registrationDeadline) ? shortDay.format(new Date(selected.registrationDeadline)) : stamp.format(new Date(selected.registrationDeadline)) : null],
              ].map(([label, value]) => value && <div key={label} className="grid grid-cols-[minmax(4.75rem,1fr)_minmax(0,2fr)] gap-2"><dt className="text-muted">{label}</dt><dd className="break-words">{value}</dd></div>)}
            </dl>
            {selected.reason && <p className="break-words text-sm leading-relaxed text-muted">{selected.reason}</p>}
            {unreadIds.has(selected.id) && <Button type="button" variant="outline" onClick={() => markRead([selected.id])}>Mark as read</Button>}
            <div className="flex flex-wrap gap-2">
              {selected.registrationUrl && <a href={selected.registrationUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}>
                {isArchived(selected, today) || ["closed", "sold_out"].includes(selected.registrationStatus ?? "") ? "View listing" : "Registration details"} <ExternalLink className="size-3.5" aria-hidden />
              </a>}
              {selected.sourceUrl && selected.sourceUrl !== selected.registrationUrl && <a href={selected.sourceUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "ghost" })}>
                Source <ExternalLink className="size-3.5" aria-hidden />
              </a>}
            </div>
          </div> : <p className="p-4 text-sm text-muted">{selectedDay ? "No events on this date with the current filters." : "No events match this view."}</p>}
        </section>
      </div>

      <details className="rounded-md border border-border px-4 py-3 text-sm">
        <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-brand">
          Source coverage{data.updatedAt && <span className="ml-2 font-normal text-muted">Updated {stamp.format(new Date(data.updatedAt))}</span>}
        </summary>
        <ul className="mt-3 space-y-2.5 text-xs">
          <CheckLine label="GradIreland" check={data.coverage.gradireland} />
          <CheckLine label="Eventbrite emails" check={data.coverage.eventbrite_alerts} />
          <CheckLine label="Eventbrite discovery" check={data.coverage.eventbrite_public_discovery} />
          <CheckLine label="Galway" check={data.coverage.galway} />
          <CheckLine label="Hackathons" check={data.coverage.hackathons} />
        </ul>
      </details>
    </>
  );
}
