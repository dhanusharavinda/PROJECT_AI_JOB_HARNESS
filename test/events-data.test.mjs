import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readCalendar, readCalendarExport, summarizeUpcoming } from '../overlay/events-data.mjs';

test('widget summary keeps closed upcoming events and excludes restricted or past ones on the Dublin date', () => {
  const calendar = { state: 'ready', updatedAt: null, events: [
    { id: 'old', status: 'listed', day: '2026-06-11' },
    { id: 'ongoing', status: 'listed', day: '2026-06-11', start: '2026-06-11T22:00:00Z', end: '2026-06-11T23:30:00Z' },
    { id: 'future', status: 'listed', day: '2026-06-12', isHackathon: true, registrationStatus: 'closed' },
    { id: 'restricted', status: 'excluded', day: '2026-06-12', isHackathon: true },
  ] };
  const result = summarizeUpcoming(calendar, new Date('2026-06-11T23:15:00Z'));
  assert.equal(result.count, 2);
  assert.equal(result.hackathons, 1);
  assert.deepEqual(result.next.map(event => event.id), ['ongoing', 'future']);
  assert.equal(result.next[1].registrationStatus, 'closed');
});

async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), 'career-events-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('loads Hermes history and uses the Europe/Dublin day for timed events', async t => {
  const path = await fixture(t);
  await writeFile(join(path, 'events.json'), JSON.stringify({
    events: [
      { key: 'historical', title: 'Previous event', start: '2025-12-31', status: 'cancelled' },
      {
        key: 'galway',
        title: 'Galway \u2014 Futures',
        organiser: 'Galway Group',
        start: '2026-06-10T23:30:00Z',
        end: '2026-06-11T02:00:00+01:00',
        city: 'Galway',
        venue: 'City centre',
        source_url: 'https://portershed.com/events/',
        registration_url: 'https://www.eventbrite.ie/e/event-tickets-12345',
        registration_deadline: '2026-06-09',
        registration_status: 'closed',
        cost: 'Free',
        reason: 'Hiring opportunities \u2014 and networking.',
        last_checked: '2026-06-03T08:00:00+01:00',
        internal_record: 'private'
      },
      { key: 'unknown-time', title: 'Date only', start: '2026-11-27', status: 'postponed', category: 'Hackathon' },
      { key: 'county-town', title: 'County event', city: 'Athenry', start: '2026-12-03', registration_status: 'sold-out' },
      { key: 'bad-date', title: 'Invalid calendar day', start: '2026-02-29' },
      { key: 'bad-time', title: 'Invalid time', start: '2026-11-27T24:00:00Z' },
      { title: 'Date without timezone', start: '2026-09-13T23:30:00' }
    ],
    coverage: {
      run_at: '2026-06-04T00:00:00+01:00',
      gradireland: { status: 'ok', checked_at: '2026-06-03T12:30:00+01:00', note: 'Checked \u2014 zero new listings.' },
      eventbrite_alerts: { status: 'partial', private_message_id: '000', note: 'Empty' },
      private_service: { status: 'ok' }
    }
  }));
  const result = await readCalendar(path);
  assert.equal(result.state, 'ready');
  assert.equal(result.updatedAt, '2026-06-03T23:00:00.000Z');
  assert.deepEqual(result.events.map(event => [event.id, event.day, event.status]), [
    ['historical', '2025-12-31', 'cancelled'],
    ['galway', '2026-06-11', 'listed'],
    ['unknown-time', '2026-11-27', 'postponed'],
    ['county-town', '2026-12-03', 'listed']
  ]);
  assert.equal(result.events[2].start, '2026-11-27');
  assert.equal(result.events[2].end, null);
  assert.equal(result.events[3].isGalway, true);
  assert.equal(result.events[0].isGalway, false);
  assert.equal(result.events[0].isHackathon, false);
  assert.equal(result.events[2].isHackathon, true);
  assert.equal(result.events[3].registrationStatus, 'sold_out');
  assert.equal(result.events[1].registrationStatus, 'closed');
  assert.equal(result.events[1].registrationDeadline, '2026-06-09');
  assert.equal(result.events[1].lastChecked, '2026-06-03T07:00:00.000Z');
  assert.equal(result.events[1].registrationUrl, 'https://www.eventbrite.ie/e/event-tickets-12345');
  assert.equal(result.events[1].title, 'Galway, Futures');
  assert.equal(result.coverage.gradireland.checkedAt, '2026-06-03T11:30:00.000Z');
  assert.doesNotMatch(JSON.stringify(result), /internal_record|private_service|private_message_id|\u2014/);
});

test('omits unsafe event links and distinguishes missing, malformed, and empty history', async t => {
  const path = await fixture(t);
  assert.equal((await readCalendar(path)).state, 'missing');
  await writeFile(join(path, 'events.json'), 'not json');
  assert.equal((await readCalendar(path)).state, 'unavailable');
  await writeFile(join(path, 'events.json'), 'null');
  assert.equal((await readCalendar(path)).state, 'unavailable');
  await writeFile(join(path, 'events.json'), '{"events":[]}');
  assert.deepEqual((await readCalendar(path)).events, []);
  assert.equal((await readCalendar(path)).state, 'ready');
  const links = [
    'javascript:alert(0)', 'data:text/html,x', 'http://127.0.0.1:1234/',
    'http://myapp.localhost/test', 'https://user:pass@portershed.com'
  ];
  await writeFile(join(path, 'events.json'), JSON.stringify({
    events: links.map((link, index) => ({
      key: String(index), title: 'Career event', start: '2026-11-23', source_url: link, registration_url: link
    }))
  }));
  assert.ok((await readCalendar(path)).events.every(event => !event.sourceUrl && !event.registrationUrl));
});

test('uses safe legacy ICS only when event history is missing', async t => {
  const path = await fixture(t);
  const file = join(path, 'upcoming.ics');
  assert.equal(await readCalendarExport(path), null);
  const body = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:example',
    'SUMMARY:Galway \u2014 Events', 'DESCRIPTION:' + 'é'.repeat(80),
    'LOCATION:Galway', 'END:VEVENT', 'END:VCALENDAR', ''
  ].join('\n');
  await writeFile(file, body);
  const output = await readCalendarExport(path);
  assert.doesNotMatch(output, /\u2014/);
  assert.match(output, /SUMMARY:Galway\\, Events/);
  assert.match(output, /LOCATION:Galway/);
  assert.match(output.replace(/\r\n /g, ''), new RegExp('é'.repeat(80)));
  assert.ok(output.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  assert.equal(await readFile(file, 'utf8'), body);
  await writeFile(file, body.replace('END:VEVENT', 'ATTACH:https://example.com/f\nEND:VEVENT'));
  assert.equal(await readCalendarExport(path), null);
  await writeFile(file, body.replace('END:VEVENT', 'BEGIN:VALARM\nACTION:EMAIL\nEND:VALARM\nEND:VEVENT'));
  assert.equal(await readCalendarExport(path), null);
  await writeFile(file, body);
  await writeFile(join(path, 'events.json'), JSON.stringify({ events: [] }));
  assert.equal(await readCalendarExport(path), null);
});

test('exports upcoming sold-out and closed events with stable IDs and Hackathon categories', async t => {
  const path = await fixture(t);
  const event = { start: '2026-07-05T10:00:00+01:00', end: '2026-07-05T12:00:00+01:00' };
  await writeFile(join(path, 'events.json'), JSON.stringify({
    events: [
      { ...event, key: 'galway-founders', title: 'Founders Conference', city: 'Galway', registration_status: 'closed', source_url: 'https://portershed.com/events/', reason: 'Meet founders; network.' },
      { ...event, key: 'galway-code', title: 'AI Hackethon', registration_status: 'sold_out', venue: 'PorterShed, Galway', registration_url: 'https://luma.com/galway', reason: 'é'.repeat(80) },
      { ...event, key: 'all-day', title: 'Date only Hack Day', start: '2026-07-05', end: null },
      { ...event, key: 'not-eligible', title: 'Youth Hackathon', status: 'excluded' },
      { ...event, key: 'cancelled', title: 'Cancelled Event', status: 'cancelled' },
      { ...event, key: 'past', title: 'Past Meetup', start: '2026-07-01T08:00:00Z', end: '2026-07-01T09:00:00Z' },
      { ...event, key: 'early-midnight', title: 'Midnight Crossover', start: '2026-07-03T22:00:00Z', end: '2026-07-03T23:30:00Z' }
    ],
    coverage: { run_at: '2026-07-04T08:00:00+01:00' }
  }));
  const now = new Date('2026-07-03T23:00:00Z');
  const exportFile = await readCalendarExport(path, { now });
  const body = exportFile.replace(/\r\n /g, '');
  assert.match(body, /SUMMARY:Hackathon: AI Hackethon \(Sold out\)/);
  assert.match(body, /SUMMARY:Founders Conference \(Registration closed\)/);
  assert.match(body, /SUMMARY:Midnight Crossover/);
  assert.match(body, /UID:galway-code@ai-job-harness.events/);
  assert.match(body, /CATEGORIES:Hackathon/);
  assert.match(body, /DTSTAMP:20260704T070000Z/);
  assert.match(body, /DTSTART:20260705T090000Z/);
  assert.match(body, /DESCRIPTION:Registration closed\\nMeet founders\\; network\./);
  assert.match(body, /LOCATION:PorterShed\\, Galway/);
  assert.doesNotMatch(body, /Date only Hack Day|Youth Hackathon|Cancelled Event|Past Meetup/);
  assert.ok(exportFile.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
});
