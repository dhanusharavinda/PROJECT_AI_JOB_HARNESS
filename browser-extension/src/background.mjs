import { isAllowedUrl } from './core.mjs';
import { pageTask } from './page-task.mjs';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  await chrome.sidePanel.setOptions({ tabId: tab.id, path: `panel.html?tab=${tab.id}`, enabled: true });
  await chrome.sidePanel.open({ tabId: tab.id });
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.url?.startsWith(chrome.runtime.getURL('panel.html')) || sender.id !== chrome.runtime.id) return false;
  if (!['scan', 'fill'].includes(message.action)) return false;
  (async () => {
    if (!Number.isInteger(message.tabId)) throw new Error('Open the extension from the application tab first.');
    const tab = await chrome.tabs.get(message.tabId);
    if (!isAllowedUrl(tab.url)) throw new Error('This page is excluded. LinkedIn and all its subdomains are always blocked.');
    if (tab.pendingUrl && !isAllowedUrl(tab.pendingUrl)) throw new Error('Navigation to an excluded website is in progress.');
    if (message.action === 'fill' && (!message.documentId || message.request?.url !== tab.url)) throw new Error('Page changed. Scan and review it again.');
    const target = message.action === 'fill' ? { tabId: tab.id, documentIds: [message.documentId] } : { tabId: tab.id, frameIds: [0] };
    const [result] = await chrome.scripting.executeScript({ target, world: 'ISOLATED', func: pageTask,
      args: [message.action === 'scan' ? { action: 'scan' } : { ...message.request, action: 'fill' }] });
    if (result?.frameId !== 0) throw new Error('Embedded frames are not supported.');
    return { ...result.result, documentId: result.documentId };
  })().then(respond, error => respond({ error: error.message || 'Cannot access this tab. Click the extension icon on the application page again.' }));
  return true;
});
