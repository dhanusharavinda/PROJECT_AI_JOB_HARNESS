// This only dispatches the one bridge route to its own token/origin guard.
// It never grants access to any other dashboard endpoint.
export function isApplicationAssistantBridgeRequest({ pathname, host, origin, claimedOrigin, authorization, method }) {
  if (pathname !== '/api/application-assistant' || host !== '127.0.0.1:3011') return false;
  if (!['GET', 'POST', 'OPTIONS'].includes(method)) return false;
  const extension = origin || claimedOrigin;
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(extension || '')) return false;
  if (origin && claimedOrigin && origin !== claimedOrigin) return false;
  return method === 'OPTIONS' || /^Bearer [a-zA-Z0-9_-]{32,256}$/.test(authorization || '');
}
