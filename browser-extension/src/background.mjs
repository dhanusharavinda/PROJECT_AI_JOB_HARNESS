import { isAllowedUrl } from './core.mjs';
import { pageTask } from './page-task.mjs';
import { createNavigationController } from './navigation-controller.mjs';

const endpoint = 'http://127.0.0.1:3011/api/application-assistant';
const navigation = createNavigationController(chrome);
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
chrome.tabs.onRemoved?.addListener(tabId => { void navigation.cleanup(tabId).catch(() => {}); });
chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  await chrome.sidePanel.setOptions({ tabId: tab.id, path: `panel.html?tab=${tab.id}`, enabled: true });
  await chrome.sidePanel.open({ tabId: tab.id });
});
function trustedPanel(sender) {
  if (sender.id !== chrome.runtime.id) return false;
  try {
    const url = new URL(sender.url);
    const panel = new URL(chrome.runtime.getURL('panel.html'));
    return url.protocol === panel.protocol && url.host === panel.host && url.pathname === panel.pathname;
  } catch { return false; }
}

async function connectionStatus() {
  const stored = await chrome.storage.local.get('applicationAssistantConnection');
  const token = stored.applicationAssistantConnection?.token;
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{32,256}$/.test(token)) throw new Error('Pair this extension in Career Ops Config, then save the pairing token here.');
  let response;
  try {
    response = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}`, 'X-Apply-Companion-Origin': chrome.runtime.getURL('').replace(/\/$/, '') },
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  } catch { throw new Error('Career Ops is not reachable. Start the preview on this PC, then test the connection again.'); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Pairing was rejected. Pair this extension again in Config.');
  return data;
}

function fieldShape(snapshot) {
  return JSON.stringify((snapshot.fields || []).map(field => [field.id, field.signature, field.filled,
    (field.options || []).map(option => [option.label, option.value, option.disabled, option.selected])]));
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!trustedPanel(sender)) return false;
  if (!['scan', 'fill', 'inspect', 'validate-context', 'connection-status', 'next-step', 'navigation-status', 'resume-manual'].includes(message.action)) return false;
  (async () => {
    if (message.action === 'connection-status') return connectionStatus();
    if (!Number.isInteger(message.tabId)) throw new Error('Open the extension from the application tab first.');
    if (message.action === 'navigation-status') return navigation.status(message.tabId);
    if (message.action === 'resume-manual') return navigation.resume(message.tabId, message.request?.reload === true);
    const tab = await chrome.tabs.get(message.tabId);
    if (!isAllowedUrl(tab.url)) throw new Error('This page is excluded. LinkedIn and all its subdomains are always blocked.');
    if (tab.pendingUrl && tab.pendingUrl !== tab.url) throw new Error('Navigation is in progress. Wait for the page, then scan it again.');
    const expected = ['validate-context', 'next-step'].includes(message.action) ? message.request?.snapshot : message.request;
    const guarded = message.action !== 'scan';
    if (guarded && (!message.documentId || expected?.url !== tab.url)) throw new Error('Page changed. Scan and review it again.');
    const target = guarded ? { tabId: tab.id, documentIds: [message.documentId] } : { tabId: tab.id, frameIds: [0] };
    const request = ['scan', 'validate-context', 'next-step'].includes(message.action) ? { action: 'scan' } : { ...message.request, action: message.action };
    const [result] = await chrome.scripting.executeScript({ target, world: 'ISOLATED', func: pageTask,
      args: [request] });
    if (result?.frameId !== 0) throw new Error('Embedded frames need manual entry. Copy the suggested answer from the panel.');
    if (result.result?.error) return result.result;
    if (['validate-context', 'next-step'].includes(message.action)) {
      if (expected.token !== result.result.token || expected.url !== result.result.url || fieldShape(expected) !== fieldShape(result.result)) {
        throw new Error('The form changed during review. Scan and understand it again before filling.');
      }
      if (message.action === 'next-step') return navigation.next(tab.id, result.documentId, result.result);
      return { ok: true };
    }
    if (message.action === 'inspect') return { ...result.result, snapshot: { ...result.result.snapshot, documentId: result.documentId }, documentId: result.documentId };
    return { ...result.result, documentId: result.documentId };
  })().then(respond, error => respond({ error: error.message || 'Cannot access this tab. Click the extension icon on the application page again.' }));
  return true;
});
