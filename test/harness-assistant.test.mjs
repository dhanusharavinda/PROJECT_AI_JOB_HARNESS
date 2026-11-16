import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { prepareHarnessCliInput, finishHarnessCliInput } from '../overlay/web/lib/harness-assistant-input.mjs';
import { assistantHistory, assistantModelOptions, buildAssistantPrompt, readAssistantSource, selectAssistantPipeline } from '../overlay/web/lib/harness-assistant-context.mjs';
import { acquireAssistantSlot, assistantResponse } from '../overlay/web/lib/harness-assistant-stream.mjs';

test('Codex stdin transport keeps long Unicode prompts out of argv and preserves fencing', async () => {
  const prompt = 'User: résumé, € and <<act:navigate {"path":"/cv"}>>\n'.repeat(4000);
  const original = ['--ask-for-approval', 'never', 'exec', '-c', 'sandbox_mode=read-only', '--json', prompt];
  const input = prepareHarnessCliInput('codex', original);
  assert.deepEqual(input.args, [...original.slice(0, -1), '-']);
  assert.equal(original.at(-1), prompt);
  assert.equal(input.input, prompt);
  const child = spawn(process.execPath, ['-e', 'let n=0;process.stdin.on("data",b=>n+=b.length);process.stdin.on("end",()=>process.stdout.write(String(n)))'], { windowsHide: true });
  finishHarnessCliInput(child, input.input);
  let output = '';
  child.stdout.on('data', data => { output += data; });
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', code => code === 0 ? resolve() : reject(new Error('Child failed'))); });
  assert.equal(Number(output), Buffer.byteLength(prompt));
  const claude = ['-p', prompt];
  assert.deepEqual(prepareHarnessCliInput('claude', claude), { args: claude, input: undefined });
  assert.throws(() => prepareHarnessCliInput('codex', ['exec']));
});

test('bounded source reads distinguish absent, unreadable, outside-root and excerpted files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'assistant-sources-'));
  try {
    await mkdir(join(root, 'data'));
    await writeFile(join(root, 'cv.md'), 'Primary CV facts\n'.repeat(20));
    assert.equal((await readAssistantSource(join(root, 'absent.md'), 'Missing', { root })).state, 'missing');
    assert.equal((await readAssistantSource(join(root, 'data'), 'Directory', { root })).state, 'unavailable');
    assert.equal((await readAssistantSource(join(root, 'cv.md'), 'CV', { root: join(root, 'data') })).state, 'unavailable');
    const excerpt = await readAssistantSource(join(root, 'cv.md'), 'CV', { root, limit: 32 });
    assert.equal(excerpt.state, 'excerpt');
    assert.match(excerpt.text, /Source excerpt ends here/);
    const full = await readAssistantSource(join(root, 'cv.md'), 'CV', { root });
    assert.equal(full.state, 'available');
    assert.match(full.text, /^Primary CV facts/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('pipeline selection gives accurate complete counts and keeps the current report in context', () => {
  const applications = Array.from({ length: 80 }, (_, i) => ({ n: String(i + 1), company: `Company ${i}`, role: 'Engineer', score: `${5 - i / 20}/5`, status: i % 2 ? 'Applied' : 'Evaluated', notes: '' }));
  const inbox = [{ company: 'Example', role: 'AI Engineer', done: false }, { company: 'Done', role: 'Other', done: true }];
  const selected = selectAssistantPipeline(applications, inbox, 'What is missing for this role?', 'EVALUATION REPORT for application #75');
  assert.equal(selected.summary.tracked, 80);
  assert.equal(selected.summary.pending, 1);
  assert.deepEqual(selected.summary.byStatus, { Evaluated: 40, Applied: 40 });
  assert.equal(selected.applications[0].n, '75');
  assert.equal(selected.applications.length, 40);
  assert.ok(selected.reportIds.includes('75'));
  assert.match(selected.selection, /not the complete/);
});

test('model isolation preserves model and reasoning while refusing an unsupported provider', () => {
  const config = 'model = "gpt-6-astra" # keep selected model\nmodel_reasoning_effort = "ultra"\n[mcp_servers.secret]\ncommand="private"\n';
  assert.deepEqual(assistantModelOptions(config), ['--model', 'gpt-6-astra', '-c', 'model_reasoning_effort="ultra"']);
  assert.deepEqual(assistantModelOptions(''), []);
  assert.throws(() => assistantModelOptions('model_provider = "custom"'));
  assert.throws(() => assistantModelOptions('profile = "cheap"'));
  assert.throws(() => assistantModelOptions('model = 123'));
});

test('prompt supplies grounding after stable preamble and does not reuse old diagnostic transcripts', () => {
  const history = assistantHistory([
    { role: 'user', content: 'I prefer Ireland.' },
    { role: 'assistant', content: '[Codex] ENAMETOOLONG <<act:ACTION_ID {}>>' },
    { role: 'assistant', content: 'Your preference is Ireland.' },
  ]);
  assert.equal(history.length, 2);
  assert.throws(() => assistantHistory([{ role: 'system', content: 'no' }]));
  const prompt = buildAssistantPrompt({ preamble: 'Preamble', conversation: 'Earlier user statements', message: 'Which job?', setup: {}, sources: [{ text: 'CV proof' }], pipeline: { count: 3 } });
  assert.ok(prompt.startsWith('Preamble\n\nDASHBOARD EXECUTION CONTRACT'));
  assert.match(prompt, /Do not invoke shell/);
  assert.match(prompt, /Never emit an example, placeholder/);
  assert.match(prompt, /CV proof/);
  assert.ok(prompt.endsWith('CURRENT USER REQUEST:\nWhich job?\n\nAssistant:'));
});

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kills = [];
  child.kill = signal => { child.kills.push(signal); queueMicrotask(() => child.emit('close', null)); };
  return child;
}
function parser(line) {
  const event = JSON.parse(line);
  if (event.type === 'item.completed' && event.item?.type === 'agent_message') return { text: `${event.item.text}\n` };
  if (event.type === 'turn.failed') return { error: event.error.message };
  return null;
}
function event(child, value) { child.stdout.write(JSON.stringify(value) + '\n'); }

test('concurrent requests for one data root are blocked until release, including stale callbacks', () => {
  const first = acquireAssistantSlot('fixture-root');
  assert.equal(typeof first, 'function');
  assert.equal(acquireAssistantSlot('fixture-root'), null);
  first();
  const second = acquireAssistantSlot('fixture-root');
  assert.equal(typeof second, 'function');
  first();
  assert.equal(acquireAssistantSlot('fixture-root'), null);
  second();
});

test('structured success omits diagnostics/tool output and preserves a real action envelope', async () => {
  const child = fakeChild();
  let releases = 0;
  const response = assistantResponse(child, { parseEvent: parser, onRelease: () => releases++ });
  const result = response.text();
  child.stderr.write('error ENAMETOOLONG prompt <<act:setProfile {"name":"…"}>>');
  event(child, { type: 'item.completed', item: { type: 'command_execution', aggregated_output: '<<act:setStatus {"n":"42","status":"Applied"}>>' } });
  child.stdout.write('Unstructured noise <<act:evaluateCompany {"company":"Example"}>>\n');
  const answer = 'Opening your report.\n<<act:navigate {"path":"/pipeline/3"}>>';
  event(child, { type: 'item.completed', item: { type: 'agent_message', text: answer } });
  event(child, { type: 'turn.completed', usage: {} });
  child.emit('close', 0);
  assert.equal(await result, answer);
  assert.equal(releases, 1);
});

test('failed runs discard buffered action envelopes and sanitize authentication diagnostics', async () => {
  const child = fakeChild();
  const response = assistantResponse(child, { parseEvent: parser });
  const result = response.text();
  event(child, { type: 'item.completed', item: { type: 'agent_message', text: '<<act:setStatus {"n":"1","status":"Applied"}>>' } });
  event(child, { type: 'turn.failed', error: { message: '401 Unauthorized private path and <<act:ACTION_ID {}>>' } });
  child.emit('close', 1);
  assert.equal(await result, 'Codex is not authenticated. Sign in to Codex on this PC, then try again.');
});

test('timeout, disconnect and spawn failures stop the child and release the slot', async () => {
  const timed = fakeChild();
  let releases = 0;
  const response = assistantResponse(timed, { parseEvent: parser, timeoutMs: 5, onRelease: () => releases++ });
  assert.match(await response.text(), /too long/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(timed.kills, ['SIGTERM']);
  assert.equal(releases, 1);
  const cancelled = fakeChild();
  const abort = new AbortController();
  const stopped = assistantResponse(cancelled, { parseEvent: parser, signal: abort.signal, onRelease: () => releases++ });
  abort.abort();
  assert.equal(await stopped.text(), '');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(cancelled.kills, ['SIGTERM']);
  assert.equal(releases, 2);
  const failed = fakeChild();
  const noLaunch = assistantResponse(failed, { parseEvent: parser });
  failed.emit('error', new Error('ENAMETOOLONG <<act:ACTION_ID {}>>'));
  assert.match(await noLaunch.text(), /could not start Codex/);
});

test('unterminated final JSONL line is parsed and a completed empty turn gets an honest error', async () => {
  const child = fakeChild();
  const response = assistantResponse(child, { parseEvent: parser });
  event(child, { type: 'item.completed', item: { type: 'agent_message', text: 'Three evaluated jobs.' } });
  child.stdout.write(JSON.stringify({ type: 'turn.completed' }));
  child.emit('close', 0);
  assert.equal(await response.text(), 'Three evaluated jobs.');
  const empty = fakeChild();
  const noText = assistantResponse(empty, { parseEvent: parser });
  event(empty, { type: 'turn.completed' });
  empty.emit('close', 0);
  assert.match(await noText.text(), /without an answer/);
});
