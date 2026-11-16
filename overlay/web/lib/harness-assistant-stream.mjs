const maxOutput = 1024 * 1024;
const activeRoots = new Set();

/** One invocation per data root in this server process. Release is idempotent
 * so late callbacks from an old request cannot unlock a newer request. */
export function acquireAssistantSlot(root) {
  if (activeRoots.has(root)) return null;
  activeRoots.add(root);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeRoots.delete(root);
  };
}

const errors = Object.freeze({
  auth: 'Codex is not authenticated. Sign in to Codex on this PC, then try again.',
  quota: 'Codex has reached a usage or rate limit. Check your Codex account and try again later.',
  timeout: 'The assistant took too long to answer. Please try again.',
  launch: 'The assistant could not start Codex. Check the selected CLI in Config and try again.',
  failed: 'Codex could not complete this answer. Please try again.',
  empty: 'Codex finished without an answer. Please try again.',
  oversized: 'The assistant response exceeded the supported size. Try a more focused question.',
});

export function assistantFailure(diagnostic, fallback = 'failed') {
  if (/unauthorized|forbidden|not authenticated|authentication failed|please (?:log|sign) in|sign[ -]?in required|\b401\b|invalid.*(?:token|key)|credential.*missing/i.test(diagnostic)) return errors.auth;
  if (/quota|rate.?limit|usage limit|\b429\b/i.test(diagnostic)) return errors.quota;
  return errors[fallback] || errors.failed;
}

/** Structured messages are buffered until a successful completed turn. Failed
 * runs must not leave executable action cards in the frontend. Stderr and tool
 * output are never sent to the client, even if they contain envelope examples.
 * @param {import('node:child_process').ChildProcessWithoutNullStreams} child
 * @param {{signal?: AbortSignal, parseEvent: (line: string) => {text?: string, error?: string} | null, onRelease?: () => void, timeoutMs?: number, notice?: string}} options
 */
export function assistantResponse(child, { signal, parseEvent, onRelease = () => {}, timeoutMs = 90000, notice = '' }) {
  let closed = false;
  let stopped = false;
  let released = false;
  let timer;
  let forceTimer;
  let controller;
  let failure = '';
  let diagnostic = '';
  let buffer = '';
  let answer = '';
  let bytes = 0;
  let completed = false;
  const encoder = new TextEncoder();
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(timer);
    clearTimeout(forceTimer);
    signal?.removeEventListener('abort', abort);
    onRelease();
  };
  const finish = text => {
    if (closed) return;
    closed = true;
    try {
      if (text) controller.enqueue(encoder.encode(text.replaceAll('\u2014', ',')));
      controller.close();
    } catch { /* Client disconnected. */ }
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try { child.kill('SIGTERM'); } catch { /* Process already exited. */ }
    forceTimer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* Process already exited. */ }
      release();
    }, 3000);
    forceTimer.unref?.();
  };
  const abort = () => { finish(''); stop(); };
  const line = value => {
    if (!value.trim()) return;
    let event;
    try { event = JSON.parse(value); } catch { return; }
    if (event?.type === 'turn.completed') completed = true;
    const parsed = parseEvent(value);
    if (parsed?.error) {
      diagnostic = (diagnostic + '\n' + parsed.error).slice(-16000);
      failure = 'failed';
    }
    if (typeof parsed?.text === 'string') answer += parsed.text;
  };
  const stream = new ReadableStream({
    start(value) {
      controller = value;
      timer = setTimeout(() => { failure = 'timeout'; finish(errors.timeout); stop(); }, timeoutMs);
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        if (closed || stopped) return;
        bytes += Buffer.byteLength(chunk);
        if (bytes > maxOutput) { failure = 'oversized'; finish(errors.oversized); stop(); return; }
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) !== -1) {
          line(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
        }
      });
      child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-16000); });
      child.once('error', () => { failure = 'launch'; finish(errors.launch); stop(); });
      child.once('close', code => {
        if (!closed && !signal?.aborted) {
          if (buffer) line(buffer);
          if (failure || code !== 0 || !completed) finish(assistantFailure(diagnostic, failure || 'failed'));
          else if (!answer.trim()) finish(assistantFailure(diagnostic, 'empty'));
          else finish((notice ? `${notice}\n\n` : '') + answer.trim());
        }
        release();
      });
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    },
    cancel() { closed = true; stop(); },
  });
  return new Response(stream, { headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no',
  } });
}
