import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { makeGmail } from '../src/gmail.mjs';

const from = 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>';
const ids = ['18b00000abc01234', '18b00000abc01235'];
const date = Date.parse('2026-11-13T12:00:00Z');

async function fixture(t) {
  const dataRoot = await mkdtemp(join(tmpdir(), 'career-ops-gmail-test-'));
  t.after(() => rm(dataRoot, { recursive: true, force: true }));
  const directory = join(dataRoot, 'data', 'linkedin-alerts');
  // Stand-in for the pinned Career Ops fixture. Its public helper contract determines the drop shape.
  const careerOps = join(dataRoot, 'career-ops');
  await mkdir(join(careerOps, 'lib'), { recursive: true });
  await writeFile(join(careerOps, 'lib', 'linkedin-import.mjs'), `
    export const linkedInJobsFromText = text => [...text.matchAll(/linkedin\\.com\\/jobs\\/view\\/(\\d+)/g)].map(([_, id]) => ({ url: 'https://www.linkedin.com/jobs/view/' + id }));
    export const linkedInOffers = jobs => jobs.map(job => ({ ...job, title: 'AI Engineer\\r\\nhttps://evil.example', company: 'Example | Co', location: 'Dublin, IE' }));
  `);
  return { directory, config: { dataRoot, careerOps, gmail: { enabled: true } } };
}

function simulate({ search, batch }) {
  const calls = [];
  let closed = false;
  return {
    calls,
    get closed() { return closed; },
    connect: () => ({
      initialized() {},
      close() { closed = true; },
      async request(method, params) {
        calls.push({ method, params });
        switch (method) {
          case 'initialize': return {};
          case 'thread/start': return { thread: { id: 'fixture-thread' } };
          case 'mcpServer/tool/call': return params.tool === 'gmail.search_email_ids' ? search(params) : batch(params);
          default: throw new Error('Unexpected RPC method');
        }
      }
    })
  };
}

test('Gmail bridge stays idle when the optional integration is disabled', async () => {
  const gmail = makeGmail({}, () => assert.fail('Started Codex for a disabled integration'));
  assert.deepEqual(await gmail.collectAlerts(), { count: 0, problems: [] });
});

test('Gmail bridge searches one sender and hands only sanitized matching jobs to Career Ops', async (t) => {
  const { config, directory } = await fixture(t);
  const stub = simulate({
    search: () => ({ structuredContent: { message_ids: [...ids, 'external injection', ids[0]] } }),
    batch: () => ({ structuredContent: { responses: [
      { message: { id: ids[0], payload: {
        headers: [{ name: 'From', value: from }],
        mimeType: 'text/plain',
        body: { data: Buffer.from('private label and unrelated https://example.org\nhttps://www.linkedin.com/jobs/view/1234567890').toString('base64url') }
      } } },
      { message: { id: ids[1], from: 'Display jobalerts-noreply@linkedin.com <outside@example.org>', body: 'https://www.linkedin.com/jobs/view/7777777' } },
      { id: '18a9999abc01234', from, body: 'https://www.linkedin.com/jobs/view/9999999' }
    ] } })
  });
  const gmail = makeGmail(config, stub.connect, () => date);
  assert.deepEqual(await gmail.collectAlerts(), { count: 1, problems: [] });
  assert.equal(stub.closed, true);
  assert.deepEqual(stub.calls.map(call => call.method), ['initialize', 'thread/start', 'mcpServer/tool/call', 'mcpServer/tool/call']);
  assert.equal(stub.calls[1].params.ephemeral, true);
  assert.notEqual(stub.calls[1].params.cwd, config.dataRoot);
  assert.equal(stub.calls[2].params.tool, 'gmail.search_email_ids');
  assert.deepEqual(stub.calls[2].params.arguments, {
    query: `from:jobalerts-noreply@linkedin.com after:${date / 1000 - 172800} -in:spam -in:trash`,
    max_results: 20
  });
  assert.deepEqual(stub.calls[3].params.arguments, { message_ids: ids });
  const [filename] = await readdir(directory);
  assert.match(filename, /^gmail-linkedin-[a-f0-9]+\.txt$/);
  assert.equal(await readFile(join(directory, filename), 'utf8'),
    'AI Engineer\nExample Co\nDublin, IE\nhttps://www.linkedin.com/jobs/view/1234567890\n');
  await mkdir(join(directory, 'imported'));
  await rename(join(directory, filename), join(directory, 'imported', filename));
  assert.deepEqual(await gmail.collectAlerts(), { count: 0, problems: [] });
  assert.deepEqual(await readdir(directory), ['imported']);
});

test('Gmail bridge handles empty results without opening any message or directory', async (t) => {
  const { config, directory } = await fixture(t);
  const stub = simulate({
    search: () => ({ structuredContent: { message_ids: [], next_page_token: null } }),
    batch: () => assert.fail('Opened an unmatched message')
  });
  assert.deepEqual(await makeGmail(config, stub.connect).collectAlerts(), { count: 0, problems: [] });
  assert.equal(stub.calls.length, 3);
  await assert.rejects(readdir(directory), { code: 'ENOENT' });
});

test('Gmail bridge discards incomplete or failed connector receipts and hides sensitive details', async (t) => {
  const { config, directory } = await fixture(t);
  for (const batch of [() => ({ isError: true, content: [from] }), () => ({ structuredContent: { responses: [] } })]) {
    const stub = simulate({ search: () => ({ structuredContent: { message_ids: ids } }), batch });
    const result = await makeGmail(config, stub.connect).collectAlerts();
    assert.equal(result.count, 0);
    assert.equal(result.problems.length, 1);
    assert.doesNotMatch(JSON.stringify(result), /linkedin\.com|18b00000/);
    assert.equal(stub.closed, true);
    await assert.rejects(readdir(directory), { code: 'ENOENT' });
  }
});

test('Eventbrite intake keeps only public discovery data and records the source check', async (t) => {
  const { config } = await fixture(t);
  const eventDirectory = join(config.dataRoot, 'events');
  config.eventsInbox = join(eventDirectory, 'inbox');
  config.gmail = { enabled: false, eventbriteEnabled: true };
  const stub = simulate({
    search: () => ({ structuredContent: { message_ids: ids } }),
    batch: () => ({ structuredContent: { responses: [
      { id: ids[0], headers: { from: 'Eventbrite <noreply@campaign.eventbrite.com>', subject: 'Upcoming AI workshop near you' },
        body: 'Private contact someone@example.org. 22 November 2026 at 18:00 in Galway. https://eventbrite.ie/e/galway-ai-dev-workshop-tickets-1234567890123?internal_user=934543#pay https://eventbrite.ie/orders/60012000' },
      { id: ids[1], from: 'noreply@event.eventbrite.com', subject: 'Activate your Eventbrite account for an event',
        body: 'https://www.eventbrite.com/e/irrelevant-event-tickets-43210000882' }
    ] } })
  });
  const gmail = makeGmail(config, stub.connect, () => date);
  assert.deepEqual(await gmail.collectEventbrite(), { count: 1, problems: [] });
  const query = stub.calls[2].params.arguments.query;
  assert.match(query, /^\{from:noreply@campaign\.eventbrite\.com from:noreply@event\.eventbrite\.com\}/);
  assert.match(query, /-subject:order/);
  assert.doesNotMatch(query, /from:noreply@order/);
  const [filename] = await readdir(config.eventsInbox);
  assert.match(filename, /^gmail-eventbrite-[a-f0-9]+\.txt$/);
  const body = await readFile(join(config.eventsInbox, filename), 'utf8');
  assert.equal(body, 'Galway AI Dev Workshop\nLocation hint: galway\nDate hint: 22 November 2026 at 18:00\nhttps://www.eventbrite.ie/e/galway-ai-dev-workshop-tickets-1234567890123\n');
  assert.doesNotMatch(body, /someone|internal_user|43210000882|60012000/);
  const receipt = JSON.parse(await readFile(join(eventDirectory, 'eventbrite-intake.json'), 'utf8'));
  assert.deepEqual(receipt, { checked_at: new Date(date).toISOString(), status: 'ok', messages_written: 1 });
});

test('Eventbrite records an empty check and a failed check, while remaining separately opt-in', async (t) => {
  const { config } = await fixture(t);
  const eventDirectory = join(config.dataRoot, 'events');
  config.eventsInbox = join(eventDirectory, 'inbox');
  assert.deepEqual(await makeGmail(config, () => assert.fail('Started disabled Eventbrite integration')).collectEventbrite(), { count: 0, problems: [] });
  config.gmail.eventbriteEnabled = true;
  const receiptPath = join(eventDirectory, 'eventbrite-intake.json');
  let connect = simulate({ search: () => ({ structuredContent: { message_ids: [] } }) }).connect;
  assert.deepEqual(await makeGmail(config, connect, () => date).collectEventbrite(), { count: 0, problems: [] });
  assert.deepEqual(JSON.parse(await readFile(receiptPath, 'utf8')), { checked_at: new Date(date).toISOString(), status: 'ok', messages_written: 0 });
  connect = simulate({ search: () => ({ isError: true, content: ['private mailbox error'] }) }).connect;
  assert.equal((await makeGmail(config, connect, () => date).collectEventbrite()).problems.length, 1);
  assert.deepEqual(JSON.parse(await readFile(receiptPath, 'utf8')), { checked_at: new Date(date).toISOString(), status: 'error', messages_written: 0 });
});
