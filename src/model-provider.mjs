const defaults = {
  ollamaModel: 'qwen3.5:9b',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  deepseekModel: 'deepseek-flash',
  timeoutMs: 240_000
};
const responseLimit = 2 * 1024 * 1024;
const ollamaId = /^[a-z0-9][a-z0-9._:-]*(?:\/[a-z0-9][a-z0-9._:-]*)*$/i;
const deepseekId = /^[a-z0-9][a-z0-9._-]*$/i;
const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);
const providerNames = new Set(['codex', 'ollama', 'deepseek']);
const deepseekUrl = 'https://api.deepseek.com/chat/completions';

function modelName(value, fallback) {
  return (typeof value === 'string' ? value.trim() : '') || fallback;
}

function models(config, env) {
  return {
    ollama: modelName(config.ollamaModel ?? config.modelProviders?.ollama?.model ?? env.OLLAMA_MODEL, defaults.ollamaModel),
    deepseek: modelName(config.deepseekModel ?? config.modelProviders?.deepseek?.model ?? env.DEEPSEEK_MODEL, defaults.deepseekModel)
  };
}

function apiKey(config, env) {
  for (const value of [config.deepseekApiKey, config.modelProviders?.deepseek?.apiKey, env.DEEPSEEK_API_KEY]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function usableKey(key) {
  return /^[\x21-\x7e]{1,512}$/.test(key);
}

function usableModel(provider, model) {
  return model.length <= 160 && (provider === 'ollama' ? ollamaId : deepseekId).test(model)
    && !(provider === 'ollama' && /(?:-|:)cloud$/i.test(model));
}

export function providerSettings(config = {}, env = process.env) {
  const provider = config.modelProvider ?? 'codex';
  const { ollama, deepseek } = models(config, env);
  return {
    provider: providerNames.has(provider) ? provider : 'codex',
    ollamaModel: usableModel('ollama', ollama) ? ollama : '',
    deepseekModel: usableModel('deepseek', deepseek) ? deepseek : '',
    deepseekConfigured: usableKey(apiKey(config, env))
  };
}

function ollamaOrigin(config, env) {
  let url;
  try {
    url = new URL(config.ollamaBaseUrl ?? config.modelProviders?.ollama?.baseUrl ?? env.OLLAMA_BASE_URL ?? defaults.ollamaBaseUrl);
  } catch {
    throw new Error('Set the Ollama base URL to an HTTP loopback address such as http://127.0.0.1:11434.');
  }
  if (url.protocol !== 'http:' || !loopback.has(url.hostname) || !['/', '/v1', '/v1/'].includes(url.pathname)
    || url.username || url.password || url.search || url.hash) {
    throw new Error('Set the Ollama base URL to an HTTP loopback address such as http://127.0.0.1:11434.');
  }
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  return url.origin;
}

function responseError(provider, status, listing) {
  if (provider === 'ollama' && status === 404) return listing
    ? 'Ollama did not provide the local model list. Confirm the address points to your Ollama server.'
    : 'Ollama could not load the configured model. Check your local model name.';
  if (provider === 'deepseek') {
    if (status === 401 || status === 403) return 'DeepSeek rejected the API key. Check your private provider configuration.';
    if (status === 402) return 'The DeepSeek account has insufficient balance.';
    if (status === 400 || status === 404 || status === 422) return 'DeepSeek rejected the request. Check the configured model name and input size.';
  }
  const label = provider === 'deepseek' ? 'DeepSeek' : 'Ollama';
  if (status === 429) return `${label} rate limit reached. Retry later.`;
  if (status >= 500) return `${label} returned a server error (HTTP ${status}). Retry later.`;
  return `${label} returned HTTP ${status}.`;
}

async function parseJson(response) {
  if (!response.body) throw new Error('missing body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > responseLimit) throw new Error('oversized body');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function runModelProvider({ provider, prompt, config = {}, signal, fetchImpl = globalThis.fetch, env = process.env }) {
  if (provider !== 'ollama' && provider !== 'deepseek') throw new Error('Select Ollama or DeepSeek for this model request.');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('The model prompt is empty.');
  const model = models(config, env)[provider];
  const label = provider === 'deepseek' ? 'DeepSeek' : 'Ollama';
  if (!usableModel(provider, model)) throw new Error(`Choose a valid ${label} model${provider === 'ollama' ? ' installed on this PC' : ''}.`);
  const headers = { 'Content-Type': 'application/json' };
  if (provider === 'deepseek') {
    const key = apiKey(config, env);
    if (!usableKey(key)) throw new Error('Set a valid DeepSeek API key in private configuration or DEEPSEEK_API_KEY.');
    headers.Authorization = `Bearer ${key}`;
  }

  const timeoutMs = config.modelTimeoutMs ?? defaults.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 900_000) {
    throw new Error('Set the model timeout to a number from 1 to 900000 milliseconds.');
  }
  const deadline = AbortSignal.timeout(timeoutMs);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  function checkAbort() {
    if (signal?.aborted) throw new Error(`${label} request cancelled.`);
    if (deadline.aborted) throw new Error(`${label} request timed out. Retry or increase the model timeout.`);
  }

  async function call(url, options, listing = false) {
    checkAbort();
    let response;
    try {
      response = await fetchImpl(url, { ...options, redirect: 'error', signal: active });
    } catch {
      checkAbort();
      throw new Error(provider === 'ollama'
        ? 'Could not reach your local Ollama server. Open Ollama and check its loopback port.'
        : 'Could not reach the DeepSeek API. Check the connection and retry.');
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error(responseError(provider, response.status, listing));
    }
    try {
      const output = await parseJson(response);
      checkAbort();
      return output;
    } catch {
      checkAbort();
      throw new Error(`${label} returned an unreadable or oversized response.`);
    }
  }

  let url = deepseekUrl;
  if (provider === 'ollama') {
    const origin = ollamaOrigin(config, env);
    const inventory = await call(`${origin}/api/tags`, { method: 'GET' }, true);
    // A loopback daemon can still forward Ollama cloud models. Require the
    // exact installed local artifact before supplying a CV or job description.
    const installed = Array.isArray(inventory?.models) && inventory.models.find(entry =>
      entry?.name === model || entry?.model === model
      || (!model.split('/').at(-1).includes(':') && (entry?.name === `${model}:latest` || entry?.model === `${model}:latest`))
    );
    if (!installed || installed.remote_host || installed.remote_model) {
      throw new Error('The configured Ollama model is not installed locally or forwards to a cloud model.');
    }
    url = `${origin}/v1/chat/completions`;
  }

  const output = await call(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      stream: false
    })
  });
  const choice = output?.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error(`${label} stopped before finishing the response.`);
  if ((choice?.finish_reason && choice.finish_reason !== 'stop')
    || typeof choice?.message?.content !== 'string' || !choice.message.content.trim()) {
    throw new Error(`${label} did not return a completed response.`);
  }
  return choice.message.content;
}
