import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const connector = 'apps.connector_2128aebfecb84f64a069897515042a44';
const sender = 'jobalerts-noreply@linkedin.com';
const eventSenders = ['noreply@campaign.eventbrite.com', 'noreply@event.eventbrite.com'];
const tools = { search: 'search_email_ids', read: 'batch_read_email' };
const maxResults = 20;
const maxLineChars = 8 * 1024 * 1024;
const maxMailChars = 500_000;
const maxPages = 4;
const maxBatchSize = 5;
const eventInbox = fileURLToPath(new URL('../private/events/inbox/', import.meta.url));
const eventSubject = /\b(events?|new from|just announced|invited|recommend\w*|upcoming|workshop|meetup|conference|tickets now)\b/i;
const transactionalSubject = /\b(password|activat\w*|sign[- ]?in|login|log in|access code|verification|one[- ]time|refund|reminder|your tickets|attendee|receipt|confirmation|order details)\b/i;
const eventLink = /https:\/\/(?:www\.)?eventbrite\.(?:com|ie|co\.uk)\/e\/[a-z0-9-]+-tickets-\d{5,18}(?=[/?#"'<>\s)]|$)/gi;
const eventPlace = /\b(?:Galway|Dublin|Cork|Limerick|Waterford|Kilkenny|Sligo|Donegal|Athlone|Letterkenny|Maynooth|Ireland|Online)\b/i;
const month = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const calendarDate = `(?:\\d{4}-\\d{2}-\\d{2}|(?:\\d{1,2}\\s+${month}|${month}\\s+\\d{1,2})(?:[, ]+20\\d{2})?)`;
const dateContext = new RegExp(`\\b${calendarDate}\\b(?:[\\s,]+(?:at\\s+)?\\d{1,2}:\\d{2}(?:\\s*[ap]m)?\\b)?`, 'i');

function startConnector(executable) {
  const cwd = tmpdir();
  const args = ['-c', 'apps._default.enabled=false', '-c', `${connector}.enabled=true`,
    '-c', `${connector}.default_tools_enabled=false`, '-c', `${connector}.destructive_enabled=false`,
    ...Object.values(tools).flatMap(tool => ['-c', `${connector}.tools.${tool}.enabled=true`]),
    '--disable', 'hooks', '--disable', 'browser_use', '--disable', 'shell_tool',
    'app-server', '--stdio'];
  const child = spawn(executable, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = new Map();
  let id = 0;
  let buffer = '';
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    for (const entry of waiting.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Codex Gmail connection interrupted.'));
    }
    waiting.clear();
    child.stdin.destroy();
    child.kill();
  }

  child.on('error', close);
  child.on('exit', close);
  child.stdin.on('error', close);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    if (buffer.length > maxLineChars) { close(); return; }
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      if (event.method && event.id != null) {
        // This client never approves app actions or requests for more input.
        child.stdin.write(JSON.stringify({ id: event.id, error: { code: -32000, message: 'Approval unavailable' } }) + '\n');
        continue;
      }
      const entry = waiting.get(event.id);
      if (!entry) continue;
      waiting.delete(event.id);
      clearTimeout(entry.timer);
      if (event.error) entry.reject(new Error('Codex rejected the Gmail connector request.'));
      else entry.resolve(event.result);
    }
  });

  function request(method, params) {
    return new Promise((resolve, reject) => {
      if (closed) { reject(new Error('Codex Gmail connection unavailable.')); return; }
      const requestId = ++id;
      const timer = setTimeout(close, 25_000);
      waiting.set(requestId, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id: requestId, method, params }) + '\n');
    });
  }

  return { request, close, initialized: () => child.stdin.write('{"method":"initialized"}\n') };
}

async function gmailTool(client, threadId, action, args) {
  const response = await client.request('mcpServer/tool/call', {
    threadId, server: 'codex_apps', tool: `gmail.${tools[action]}`, arguments: args
  });
  if (!response || response.isError || !response.structuredContent) {
    throw new Error(`Gmail connector could not ${action === 'search' ? 'search for LinkedIn alerts' : 'read matched LinkedIn alerts'}.`);
  }
  return response.structuredContent;
}

function header(message, name) {
  if (!message) return undefined;
  const headers = message.payload?.headers ?? message.headers;
  if (Array.isArray(headers)) return headers.find(item => item.name?.toLowerCase() === name)?.value;
  return headers?.[name] ?? message[name];
}

function emailFromHeader(from) {
  const email = typeof from === 'string' ? (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from).trim() : '';
  return email.toLowerCase();
}

function bodyText(part, depth = 0) {
  if (!part || depth > 6) return '';
  if (typeof part === 'string') return part.slice(0, maxMailChars);
  if (part.filename || part.body?.attachmentId) return '';
  if (Array.isArray(part.parts)) {
    let output = '';
    for (const child of part.parts.slice(0, 25)) {
      if (output.length >= maxMailChars) break;
      output += '\n' + bodyText(child, depth + 1).slice(0, maxMailChars - output.length);
    }
    return output;
  }
  const content = part.body?.data ?? part.data;
  return typeof content === 'string' && /^text\/(?:plain|html)(?:;|$)/i.test(part.mimeType ?? part.mime_type ?? '')
    ? Buffer.from(content.slice(0, maxMailChars * 2), 'base64url').toString('utf8').slice(0, maxMailChars)
    : '';
}

function safeField(input, fallback = '') {
  const value = typeof input === 'string' ? input : '';
  return value.replace(/[\p{Cc}\p{Cf}|<>]/gu, ' ').replace(/[\u2013\u2014]/g, ',')
    .replace(/\S*(?:https?:|linkedin\.com\/|@)\S*/gi, '').replace(/\s+/g, ' ').trim().slice(0, 110) || fallback;
}

function matchedMessages(records, ids) {
  if (!Array.isArray(records)) throw new Error('Gmail connector returned an invalid batch response.');
  const expected = new Set(ids);
  const messages = [];
  for (const record of records) {
    const message = record?.response?.message ?? record?.response ?? record?.message ?? record;
    const id = message?.id ?? message?.message_id ?? record?.message_id;
    if (message && expected.delete(id)) messages.push(message);
  }
  if (expected.size) throw new Error('Gmail connector returned an incomplete alert batch.');
  return messages;
}

function mailBody(message) {
  return bodyText(message.payload ?? message.body ?? message.body_html ?? message.body_text ?? message.text ?? message.html);
}

function alertBlocks(messages, upstream) {
  const jobs = new Map();
  for (const message of messages) {
    if (emailFromHeader(header(message, 'from')) !== sender) continue;
    const body = mailBody(message);
    const titleSource = body.replace(/<(?:p|br|tr|div|td)\b[^>]*>|<\/(?:p|tr|div|td)>/gi, '\n');
    for (const job of upstream.linkedInOffers(upstream.linkedInJobsFromText(body), titleSource)) {
      if (jobs.has(job.url) || !/^https:\/\/www\.linkedin\.com\/jobs\/view\/\d{5,18}$/.test(job.url)) continue;
      const title = safeField(job.title, 'LinkedIn job alert');
      const company = safeField(job.company, 'LinkedIn');
      const place = safeField(job.location);
      // Upstream recognizes remote/hybrid/on-site or City, CC as locations. Keep the original place visible
      // only when the native parser can associate it with the right job.
      const location = /^(remote|hybrid|on-?site)\b/i.test(place) || /,\s*[A-Z]{2}\b/.test(place) ? place : '';
      jobs.set(job.url, [title, company, location, job.url].filter(Boolean).join('\n'));
    }
  }
  return jobs;
}

function eventBlocks(messages) {
  const events = new Map();
  for (const message of messages) {
    const subject = header(message, 'subject');
    if (!eventSenders.includes(emailFromHeader(header(message, 'from'))) || typeof subject !== 'string'
      || !eventSubject.test(subject) || transactionalSubject.test(subject)) continue;
    const mail = mailBody(message);
    const links = new Map();
    for (const [link] of mail.matchAll(eventLink)) {
      const key = link.match(/-tickets-(\d+)$/i)[1];
      if (!links.has(key)) links.set(key, link);
    }
    for (const [key, link] of links) {
      if (events.has(key)) continue;
      const url = new URL(link);
      url.hostname = `www.${url.hostname.replace(/^www\./i, '')}`;
      const words = url.pathname.slice(3).replace(/-tickets-\d+$/i, '').replaceAll('-', ' ');
      const title = safeField(words, 'Eventbrite event').replace(/\b[a-z]/gi, letter => letter.toUpperCase())
        .replace(/\b(?:Ai|Ml|Llm|Llmops|Mlops)\b/g, word => word.toUpperCase());
      // A newsletter can describe multiple events. Trust date and city from the body only for
      // one unique public event, and clip matches to constrained values rather than saving prose.
      const locality = words.match(eventPlace)?.[0] ?? (links.size === 1 ? mail.match(eventPlace)?.[0] : null);
      const context = links.size === 1 ? mail.match(dateContext)?.[0]?.trim() : null;
      events.set(key, [title, locality && `Location hint: ${locality}`, context && `Date hint: ${context}`, url.href]
        .filter(Boolean).join('\n'));
    }
  }
  return events;
}

async function writeAtomic(destination, content) {
  const temporary = `${destination}.${randomUUID()}.part`;
  try {
    await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function saveAlerts(directory, jobs, prefix) {
  if (!jobs.size) return 0;
  const body = [...jobs.values()].sort().join('\n\n') + '\n';
  const fingerprint = createHash('sha256').update(body).digest('hex').slice(0, 24);
  const name = `${prefix}-${fingerprint}.txt`;
  for (const existing of [join(directory, name), join(directory, 'imported', name)]) {
    try { await access(existing); return 0; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeAtomic(join(directory, name), body);
  return jobs.size;
}

export function makeGmail(config, connect = startConnector, clock = Date.now) {
  async function collect(query, format, directory, prefix, publicSource) {
    let client;
    try {
      client = connect(config.codex || 'codex');
      await client.request('initialize', { clientInfo: {
        name: 'career_ops_gmail', title: 'Career Ops Gmail intake', version: '1.0.0'
      } });
      client.initialized();
      const { thread } = await client.request('thread/start', {
        cwd: tmpdir(), sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true
      });
      const jobs = new Map();
      const seenIds = new Set();
      let nextPage;
      for (let page = 0; page < maxPages; page++) {
        const search = await gmailTool(client, thread.id, 'search', {
          query, max_results: maxResults, ...(nextPage ? { next_page_token: nextPage } : {})
        });
        if (!Array.isArray(search.message_ids)) throw new Error('Gmail connector returned an invalid search response.');
        const ids = [...new Set(search.message_ids)].filter(id => typeof id === 'string'
          && /^[a-z0-9]{8,64}$/i.test(id) && !seenIds.has(id)).slice(0, maxResults);
        for (let offset = 0; offset < ids.length; offset += maxBatchSize) {
          const message_ids = ids.slice(offset, offset + maxBatchSize);
          const batch = await gmailTool(client, thread.id, 'read', { message_ids });
          for (const [url, block] of await format(matchedMessages(batch.responses, message_ids))) jobs.set(url, block);
        }
        for (const id of ids) seenIds.add(id);
        nextPage = typeof search.next_page_token === 'string' ? search.next_page_token : '';
        if (!nextPage) break;
      }
      const count = await saveAlerts(directory, jobs, prefix);
      return { count, problems: nextPage ? [`${publicSource} Gmail collection exceeded its per-run page limit.`] : [] };
    } catch {
      return { count: 0, problems: [`${publicSource} Gmail collection failed. Check the Gmail authorization for this worker.`] };
    } finally {
      client?.close();
    }
  }

  return {
    async collectAlerts() {
      if (!config.gmail?.enabled) return { count: 0, problems: [] };
      const after = Math.floor(clock() / 1000) - 2 * 24 * 3600;
      const query = `from:${sender} after:${after} -in:spam -in:trash`;
      return collect(query, async messages => {
        const upstream = await import(pathToFileURL(join(config.careerOps, 'lib', 'linkedin-import.mjs')).href);
        return alertBlocks(messages, upstream);
      }, join(config.dataRoot, 'data', 'linkedin-alerts'), 'gmail-linkedin', 'LinkedIn');
    },
    async collectEventbrite() {
      if (config.gmail?.eventbriteEnabled !== true) return { count: 0, problems: [] };
      const directory = config.eventsInbox || eventInbox;
      const after = Math.floor(clock() / 1000) - 14 * 24 * 3600;
      const query = `{${eventSenders.map(address => `from:${address}`).join(' ')}} `
        + '{subject:event subject:events subject:workshop subject:meetup subject:conference subject:invited subject:upcoming} '
        + `after:${after} -in:spam -in:trash -subject:password -subject:activate -subject:confirmation -subject:reminder -subject:order`;
      const result = await collect(query, eventBlocks, directory, 'gmail-eventbrite', 'Eventbrite');
      try {
        await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
        await writeAtomic(join(dirname(directory), 'eventbrite-intake.json'), JSON.stringify({
          checked_at: new Date(clock()).toISOString(), status: result.problems.length ? 'error' : 'ok', messages_written: result.count
        }) + '\n');
      } catch {
        result.problems.push('Could not write the private Eventbrite intake receipt.');
      }
      return result;
    }
  };
}

export function makeCloudGmail(config, env = process.env, fetchFn = fetch) {
  const clientId = env.CAREER_OPS_GMAIL_CLIENT_ID?.trim();
  const refresh = env.CAREER_OPS_GMAIL_REFRESH_TOKEN?.trim();
  const expected = env.CAREER_OPS_GMAIL_ADDRESS?.trim().toLowerCase();
  if (!clientId || !refresh || !expected) {
    throw new Error('Set the intended Gmail address, OAuth client ID and read-only refresh token on the cloud host.');
  }
  return makeGmail(config, () => {
    let token;
    async function json(url, options) {
      const response = await fetchFn(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error('Gmail authorization or request failed.');
      return response.json();
    }
    async function google(path) {
      return json('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
        headers: { Authorization: `Bearer ${token}` },
      });
    }
    return {
      initialized() {},
      close() {},
      async request(method, params) {
        if (method === 'initialize') {
          const body = new URLSearchParams({ client_id: clientId, refresh_token: refresh, grant_type: 'refresh_token' });
          if (env.CAREER_OPS_GMAIL_CLIENT_SECRET) body.set('client_secret', env.CAREER_OPS_GMAIL_CLIENT_SECRET);
          const access = await json('https://oauth2.googleapis.com/token', { method: 'POST', body });
          token = access.access_token;
          if (typeof token !== 'string' || !token || typeof access.scope === 'string'
            && !access.scope.split(/\s+/).includes('https://www.googleapis.com/auth/gmail.readonly')) {
            throw new Error('Gmail requires read-only authorization.');
          }
          const profile = await google('profile');
          if (profile.emailAddress?.toLowerCase() !== expected) throw new Error('Gmail mailbox does not match the configured account.');
        }
        if (method === 'thread/start') return { thread: { id: 'gmail-rest' } };
        if (params?.tool === 'gmail.search_email_ids') {
          const { query, max_results, next_page_token } = params.arguments;
          const search = new URLSearchParams({ q: query, maxResults: max_results });
          if (next_page_token) search.set('pageToken', next_page_token);
          const result = await google(`messages?${search}`);
          return { structuredContent: { message_ids: (result.messages ?? []).map(message => message.id), next_page_token: result.nextPageToken } };
        }
        if (params?.tool === 'gmail.batch_read_email') {
          const responses = await Promise.all(params.arguments.message_ids.map(id => google(`messages/${encodeURIComponent(id)}?format=full`)));
          return { structuredContent: { responses } };
        }
      },
    };
  });
}
