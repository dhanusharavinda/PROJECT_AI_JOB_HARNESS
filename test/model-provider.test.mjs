import assert from 'node:assert/strict';
import test from 'node:test';
import { providerSettings, runModelProvider } from '../src/model-provider.mjs';

const credential = 'private-key-fixture';
const prompt = 'Candidate context for one request';
const response = (content, finish_reason = 'stop') =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

test('provider settings expose names and key presence only', () => {
  const config = { modelProvider: 'deepseek', ollamaModel: 'local:latest', deepseekApiKey: credential };
  assert.deepEqual(providerSettings(config, {}), {
    provider: 'deepseek', ollamaModel: 'local:latest', deepseekModel: 'deepseek-flash', deepseekConfigured: true
  });
  assert.doesNotMatch(JSON.stringify(providerSettings(config, {})), /private-key-fixture/);
  assert.equal(providerSettings({ deepseekApiKey: 'bad\nheader' }, {}).deepseekConfigured, false);
  assert.equal(providerSettings({ ollamaModel: 'example:cloud' }, {}).ollamaModel, '');
});

test('DeepSeek sends one non-streaming chat to its fixed endpoint with private authentication', async () => {
  const requests = [];
  const text = await runModelProvider({
    provider: 'deepseek', prompt, config: { deepseekModel: 'deepseek-v4-pro', deepseekBaseUrl: 'https://somewhere.invalid' },
    env: { DEEPSEEK_API_KEY: credential },
    fetchImpl: async (url, options) => {
      requests.push({ url, ...options });
      return response('evaluation');
    }
  });
  assert.equal(text, 'evaluation');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(requests[0].headers.Authorization, `Bearer ${credential}`);
  assert.equal(requests[0].redirect, 'error');
  assert.deepEqual(JSON.parse(requests[0].body), {
    model: 'deepseek-v4-pro', messages: [{ role: 'user', content: prompt }], stream: false
  });
});

test('Ollama accepts a loopback base and checks an installed model before giving it the prompt', async () => {
  const requests = [];
  const text = await runModelProvider({
    provider: 'ollama', prompt, config: { ollamaModel: 'local', ollamaBaseUrl: 'http://localhost:12345/v1/' },
    env: { DEEPSEEK_API_KEY: credential },
    fetchImpl: async (url, options) => {
      requests.push({ url, ...options });
      return options.method === 'GET' ? Response.json({ models: [{ name: 'local:latest' }] }) : response('local output');
    }
  });
  assert.equal(text, 'local output');
  assert.deepEqual(requests.map(({ url }) => url), ['http://127.0.0.1:12345/api/tags', 'http://127.0.0.1:12345/v1/chat/completions']);
  assert.equal(requests[0].body, undefined);
  assert.equal(requests[1].headers.Authorization, undefined);
  assert.equal(JSON.parse(requests[1].body).stream, false);
});

test('Ollama refuses invalid base URLs, cloud names, or remote artifact metadata before posting', async () => {
  const rejectFetch = async () => assert.fail('Requests should not be issued for an invalid address or model name');
  for (const ollamaBaseUrl of ['https://127.0.0.1:11434', 'http://127.0.0.1.example.org', 'http://name@127.0.0.1', 'http://127.0.0.1/elsewhere']) {
    await assert.rejects(runModelProvider({ provider: 'ollama', prompt, config: { ollamaBaseUrl }, fetchImpl: rejectFetch }), /loopback/);
  }
  await assert.rejects(runModelProvider({ provider: 'ollama', prompt, config: { ollamaModel: 'example:cloud' }, fetchImpl: rejectFetch }), /valid Ollama model/);
  for (const models of [[], [{ name: 'local:latest', remote_model: 'cloud-model' }], [{ name: 'local:latest', remote_host: 'https://example.org' }]]) {
    await assert.rejects(runModelProvider({
      provider: 'ollama', prompt, config: { ollamaModel: 'local:latest' },
      fetchImpl: async (_, options) => {
        assert.equal(options.method, 'GET');
        assert.equal(options.body, undefined);
        return Response.json({ models });
      }
    }), /not installed locally or forwards/);
  }
});

test('provider failures do not reveal credentials, retry, or call another provider', async () => {
  const config = { deepseekApiKey: credential };
  for (const [status, expected] of [[401, /rejected the API key/], [402, /insufficient balance/], [429, /rate limit/]]) {
    let calls = 0;
    await assert.rejects(runModelProvider({
      provider: 'deepseek', prompt, config, fetchImpl: async () => {
        calls++;
        return new Response(`Raw error: ${credential}`, { status });
      }
    }), err => expected.test(err.message) && !err.message.includes(credential));
    assert.equal(calls, 1);
  }
  await assert.rejects(runModelProvider({
    provider: 'deepseek', prompt, config,
    fetchImpl: async () => response('partial response', 'length')
  }), /stopped before finishing/);
  await assert.rejects(runModelProvider({
    provider: 'deepseek', prompt, config, fetchImpl: async () => new Response('x'.repeat(2 * 1024 * 1024 + 1))
  }), /oversized/);
});

test('timeouts and caller cancellation produce distinct messages', async () => {
  const config = { deepseekApiKey: credential, modelTimeoutMs: 20 };
  const untilAbort = (_, { signal }) => new Promise((resolve, reject) => {
    const keepAlive = setTimeout(resolve, 500);
    signal.addEventListener('abort', () => {
      clearTimeout(keepAlive);
      reject(new Error(credential));
    }, { once: true });
  });
  await assert.rejects(runModelProvider({ provider: 'deepseek', prompt, config, fetchImpl: untilAbort }), /timed out/);
  const controller = new AbortController();
  controller.abort(credential);
  await assert.rejects(runModelProvider({
    provider: 'deepseek', prompt, config, signal: controller.signal,
    fetchImpl: async () => assert.fail('Aborted requests must not call the provider')
  }), /request cancelled/);
});
