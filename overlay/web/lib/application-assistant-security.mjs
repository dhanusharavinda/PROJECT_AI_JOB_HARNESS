import { timingSafeEqual } from 'node:crypto';

export const extensionOriginPattern = /^chrome-extension:\/\/[a-p]{32}$/;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function applicationRequestOrigin(request) {
  let url; let browser;
  const host = request.headers.get('host');
  if (!host || /[\s,/@\\]/.test(host)) return null;
  try { url = new URL(request.url); browser = new URL(`http://${host}`); } catch { return null; }
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto');
  // Next can rewrite request.url to localhost while preserving the browser's
  // 127.0.0.1 Host. Both must independently be loopback on the same port.
  const valid = url.protocol === 'http:' && loopbackHosts.has(url.hostname) && !url.username && !url.password
    && loopbackHosts.has(browser.hostname) && browser.host === host && browser.port === url.port
    && (!forwardedHost || forwardedHost === host) && (!forwardedProto || forwardedProto === 'http');
  return valid ? browser.origin : null;
}

export function localApplicationRequest(request) {
  return applicationRequestOrigin(request) !== null;
}

export function sameOriginApplicationRequest(request) {
  if (!localApplicationRequest(request)) return false;
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  // A same-origin browser GET normally has no Origin header. Fetch metadata
  // cannot be supplied by an arbitrary website. JSON writes need it as well.
  return site === 'same-origin' && (!origin || origin === applicationRequestOrigin(request));
}

export function extensionApplicationRequest(request, pairing) {
  if (!localApplicationRequest(request) || !pairing || !extensionOriginPattern.test(pairing.extensionOrigin || '')) return false;
  const origin = request.headers.get('origin');
  const declared = request.headers.get('x-apply-companion-origin');
  // Chromium host-permission fetches may omit Origin. The custom header is
  // not authentication: the random bearer token is always required too.
  if ((origin && origin !== pairing.extensionOrigin) || (declared && declared !== pairing.extensionOrigin) || (!origin && !declared)) return false;
  const value = request.headers.get('authorization') || '';
  const expected = `Bearer ${pairing.token}`;
  if (!/^[a-f0-9]{64}$/.test(pairing.token || '') || !/^Bearer [a-f0-9]{64}$/.test(value) || value.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

/** @returns {Record<string, string>} */
export function applicationCorsHeaders(request, pairing) {
  const origin = request.headers.get('origin');
  if (!localApplicationRequest(request) || !pairing || origin !== pairing.extensionOrigin || !extensionOriginPattern.test(origin || '')) return {};
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Apply-Companion-Origin', 'Access-Control-Max-Age': '300' };
}

export async function readApplicationJson(request, limit = 384 * 1024) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) throw new Error('Send JSON application context.');
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new Error('Application context exceeds the size limit.');
  if (!request.body) throw new Error('Application context is missing.');
  const reader = request.body.getReader();
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('Application context exceeds the size limit.');
      chunks.push(value);
    }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Send a JSON object.');
    return body;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}
