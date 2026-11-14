import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';

const limit = 2 * 1024 * 1024;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timedPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
const dublinDate = new Intl.DateTimeFormat('en-IE', {
  timeZone: 'Europe/Dublin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const coverageKeys = ['gradireland', 'eventbrite_alerts', 'eventbrite_public_discovery', 'galway'];
const eventStatuses = new Set(['listed', 'cancelled', 'postponed', 'excluded']);
const bookingStatuses = new Set(['open', 'waitlist', 'closed', 'sold_out', 'unknown']);
const galwayLocations = /\b(galway|gaillimh|tuam|oranmore|athenry|ballinasloe|clifden|loughrea|gort|oughterard|spiddal|salthill|moycullen|connemara|headford|mountbellew|portumna|kinvara|carraroe|roundstone|letterfrack|inishmore|inis m[oó]r|aran islands)\b/i;
const hackathonTerms = /\bhack(?:[ -]?a[ -]?thons?|ethons?|[ -]+(?:days?|nights?|weekends?))\b/i;

function plainText(value, max = 240) {
  if (typeof value !== 'string') return null;
  return value.replace(/\s*\u2014\s*/g, ', ').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || null;
}

function publicLink(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f\u2014]/.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        !host.includes('.') || isIP(host) || /\.(localhost|local|internal|test|invalid|example)$/i.test(host)) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

// Keep calendar-day values distinct from timed events, which are assigned to
// their Dublin day even if the saved UTC offset looks different.
function dateValue(value) {
  if (typeof value !== 'string' || !(datePattern.test(value) || timedPattern.test(value))) return null;
  const writtenDay = value.slice(0, 10);
  const probe = new Date(`${writtenDay}T00:00:00Z`);
  if (!Number.isFinite(probe.getTime()) || probe.toISOString().slice(0, 10) !== writtenDay) return null;
  if (value === writtenDay) return { value, day: writtenDay };
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime()) || value.slice(11, 13) > '23') return null;
  const parts = Object.fromEntries(dublinDate.formatToParts(instant).map(({ type, value }) => [type, value]));
  return { value: instant.toISOString(), day: `${parts.year}-${parts.month}-${parts.day}` };
}

function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const title = plainText(raw.title);
  const start = dateValue(raw.start);
  if (!title || !start) return null;
  const end = dateValue(raw.end);
  const sourceUrl = publicLink(raw.source_url);
  const registrationUrl = publicLink(raw.registration_url);
  const city = plainText(raw.city);
  const venue = plainText(raw.venue ?? raw.location);
  const availability = plainText(raw.registration_status, 32)?.toLowerCase().replace(/[ -]+/g, '_');
  const id = plainText(raw.key) || createHash('sha256')
    .update(JSON.stringify([title, start.value, sourceUrl, registrationUrl])).digest('hex').slice(0, 24);
  return {
    id,
    title,
    organiser: plainText(raw.organiser),
    start: start.value,
    end: end?.value ?? null,
    day: start.day,
    city,
    venue,
    isGalway: galwayLocations.test([city, venue, plainText(raw.county)].filter(Boolean).join(' ')),
    isHackathon: [raw.kind, raw.category, title].some(value => typeof value === 'string' && hackathonTerms.test(value)),
    sourceUrl,
    registrationUrl,
    registrationDeadline: dateValue(raw.registration_deadline)?.value ?? null,
    registrationStatus: bookingStatuses.has(availability) ? availability : 'unknown',
    status: eventStatuses.has(raw.status) ? raw.status : 'listed',
    cost: plainText(raw.cost),
    reason: plainText(raw.reason, 800),
    lastChecked: dateValue(raw.last_checked)?.value ?? null
  };
}

function normalizeCoverage(raw) {
  return Object.fromEntries(coverageKeys.flatMap(key => {
    const item = raw?.[key];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    return [[key, {
      status: plainText(item.status, 40),
      checkedAt: dateValue(item.checked_at)?.value ?? null,
      note: plainText(item.note, 400)
    }]];
  }));
}

async function readSnapshot(path) {
  // Hermes replaces files atomically. Read from one open handle so a refresh
  // cannot mix metadata from one revision with text from another.
  if (!(await lstat(path)).isFile()) throw new Error('Expected a regular event file');
  const file = await open(path, 'r');
  try {
    const snapshot = await file.stat();
    if (!snapshot.isFile() || snapshot.size > limit) throw new Error('Invalid event file');
    const bytes = Buffer.alloc(snapshot.size + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const part = await file.read(bytes, bytesRead, bytes.length - bytesRead, bytesRead);
      if (part.bytesRead === 0) break;
      bytesRead += part.bytesRead;
    }
    if (bytesRead !== snapshot.size) throw new Error('Event file changed during read');
    return {
      body: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead)),
      updatedAt: snapshot.mtime.toISOString()
    };
  } finally {
    await file.close();
  }
}

export async function readCalendar(eventsDir) {
  try {
    const snapshot = await readSnapshot(join(eventsDir, 'events.json'));
    const data = JSON.parse(snapshot.body);
    if (!Array.isArray(data?.events)) throw new Error('Invalid event history');
    const events = new Map();
    for (const raw of data.events) {
      const event = normalizeEvent(raw);
      if (event) events.set(event.id, event);
    }
    return {
      state: 'ready',
      events: [...events.values()].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title)),
      coverage: normalizeCoverage(data.coverage),
      updatedAt: dateValue(data.coverage?.run_at)?.value ?? snapshot.updatedAt
    };
  } catch (error) {
    return { state: error.code === 'ENOENT' ? 'missing' : 'unavailable', events: [], coverage: {}, updatedAt: null };
  }
}

export function summarizeUpcoming(calendar, now = new Date()) {
  const today = dateValue(now.toISOString()).day;
  const upcoming = calendar.events.filter(event =>
    event.status === 'listed' && ((event.end && event.end >= event.start && dateValue(event.end)?.day) || event.day) >= today);
  const summary = ({ id, title, day, city, isGalway, isHackathon, registrationStatus }) => ({
    id, title, day, city, isGalway, isHackathon, registrationStatus,
  });
  const next = upcoming.slice(0, 4);
  const highlight = [upcoming.find(event => event.isHackathon), upcoming.find(event => event.isGalway)];
  return {
    state: calendar.state,
    updatedAt: calendar.updatedAt,
    count: upcoming.length,
    hackathons: upcoming.filter(event => event.isHackathon).length,
    next: next.map(summary),
    highlights: [...new Set(highlight.filter(event => event && !next.includes(event)))].map(summary),
  };
}

function foldCalendarLine(line) {
  let result = '';
  let width = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (width + bytes > 75) {
      result += '\r\n ';
      width = 1;
    }
    result += character;
    width += bytes;
  }
  return result;
}

const ticketLabels = {
  open: 'Registration open',
  waitlist: 'Waitlist',
  closed: 'Registration closed',
  sold_out: 'Sold out',
  unknown: 'Registration unconfirmed'
};

function calendarText(value) {
  return value.replaceAll('\\', '\\\\').replaceAll(',', '\\,').replaceAll(';', '\\;').replaceAll('\n', '\\n');
}

function calendarTime(value) {
  return new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function calendarEventLines(event, stamp) {
  const key = /^[a-z0-9][a-z0-9._-]{0,119}$/i.test(event.id)
    ? event.id
    : createHash('sha256').update(event.id).digest('hex').slice(0, 24);
  const tickets = ticketLabels[event.registrationStatus];
  const listing = event.registrationUrl || event.sourceUrl;
  const title = [
    event.isHackathon ? 'Hackathon: ' : '',
    event.title,
    ['sold_out', 'closed', 'waitlist'].includes(event.registrationStatus) ? ` (${tickets})` : ''
  ].join('');
  const description = [
    tickets,
    event.organiser && `Organiser: ${event.organiser}`,
    event.cost && `Cost: ${event.cost}`,
    event.reason,
    listing && `Listing: ${listing}`
  ].filter(Boolean).join('\n');
  const location = [...new Set([event.venue, event.city].filter(Boolean))].join(', ');
  return [
    'BEGIN:VEVENT',
    `UID:${key}@ai-job-harness.events`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${calendarTime(event.start)}`,
    `DTEND:${calendarTime(event.end)}`,
    `SUMMARY:${calendarText(title)}`,
    `DESCRIPTION:${calendarText(description)}`,
    ...(location ? [`LOCATION:${calendarText(location)}`] : []),
    ...(listing ? [`URL:${listing}`] : []),
    ...(event.isHackathon ? ['CATEGORIES:Hackathon'] : []),
    'END:VEVENT'
  ];
}

function calendarBody(lines) {
  return lines.map(foldCalendarLine).join('\r\n') + '\r\n';
}

async function readLegacyCalendar(eventsDir) {
  try {
    const snapshot = await readSnapshot(join(eventsDir, 'upcoming.ics'));
    const body = snapshot.body.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').replace(/[ \t]*\u2014[ \t]*/g, '\\, ').trim();
    if (!body.startsWith('BEGIN:VCALENDAR\n') || !body.endsWith('\nEND:VCALENDAR') ||
        !/^VERSION:2\.0$/m.test(body) || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(body)) return null;
    const lines = body.split('\n');
    if (lines.some(line => /^(ATTACH|IMAGE|X-ALT-DESC|STRUCTURED-DATA|METHOD|ATTENDEE|ORGANIZER)[;:]/i.test(line)
      || /^BEGIN:VALARM$/i.test(line)
      || (/^URL:/i.test(line) && !publicLink(line.slice(4))))) return null;
    return calendarBody(lines);
  } catch {
    return null;
  }
}

export async function readCalendarExport(eventsDir, { now = new Date() } = {}) {
  const calendar = await readCalendar(eventsDir);
  if (calendar.state === 'missing') return readLegacyCalendar(eventsDir);
  if (calendar.state !== 'ready') return null;
  const today = dateValue(now.toISOString()).day;
  const stamp = calendarTime(calendar.updatedAt || now);
  const events = calendar.events.filter(event =>
    event.status === 'listed'
    && timedPattern.test(event.start)
    && timedPattern.test(event.end)
    && event.end > event.start
    && dateValue(event.end).day >= today
  );
  if (!events.length) return null;
  return calendarBody([
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Career Ops//Hermes Events//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Career Ops events',
    ...events.flatMap(event => calendarEventLines(event, stamp)),
    'END:VCALENDAR'
  ]);
}
