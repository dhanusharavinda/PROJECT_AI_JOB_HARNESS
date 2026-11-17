import { isAllowedUrl } from './core.mjs';
import { nextStepTask } from './next-step.mjs';
import { navigationGuard } from './navigation-guard.mjs';

const minimumRuleId = 2000000;
const resourceTypes = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'];
const recordKey = tabId => `navigationProtection:${tabId}`;
const count = guard => Object.values(guard?.blockedCounts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
const locked = new Set();

export function createNavigationController(api) {
  const read = async tabId => (await api.storage.session.get(recordKey(tabId)))[recordKey(tabId)];
  const write = async (tabId, record) => api.storage.session.set({ [recordKey(tabId)]: record });
  const rules = async tabId => (await api.declarativeNetRequest.getSessionRules()).filter(rule => rule.id >= minimumRuleId && rule.id < minimumRuleId + 10000 && rule.condition.tabIds?.includes(tabId));
  const run = async (tabId, documentId, func, request, world = 'ISOLATED') => {
    const [result] = await api.scripting.executeScript({ target: { tabId, documentIds: [documentId] }, world, func, args: [request] });
    if (result?.frameId !== 0 || !result.result) throw new Error('The application document changed. Rescan before continuing.');
    return result.result;
  };
  async function status(tabId) {
    const record = await read(tabId); const currentRules = await rules(tabId);
    return { ok: true, guardActive: Boolean(record || currentRules.length), blocked: Boolean(record?.blocked),
      reason: record || currentRules.length ? 'Automatic Next protection is active. Outgoing page requests are paused.' : 'The website is under your manual control.' };
  }
  async function cleanup(tabId) {
    const current = await rules(tabId);
    if (current.length) await api.declarativeNetRequest.updateSessionRules({ removeRuleIds: current.map(rule => rule.id) });
    await api.storage.session.remove(recordKey(tabId));
  }
  async function next(tabId, documentId, snapshot) {
    if (locked.has(tabId)) return { ok: false, reason: 'A Next step is already running.' };
    locked.add(tabId);
    try {
      const tab = await api.tabs.get(tabId);
      if (!isAllowedUrl(tab.url) || tab.url !== snapshot.url || tab.pendingUrl && tab.pendingUrl !== tab.url) throw new Error('The application changed or is excluded. Rescan it.');
      const prior = await read(tabId);
      if (prior?.blocked) return { ok: false, guardActive: true, needsReload: true, reason: 'A submission or network request was blocked. Continue with a fresh page under manual control.' };
      const inspection = await run(tabId, documentId, nextStepTask, { action: 'inspect-next', url: snapshot.url });
      if (!inspection.ok || !inspection.candidate) return { ...inspection, guardActive: (await status(tabId)).guardActive };
      let record = prior;
      if (!record) {
        const existingRules = await api.declarativeNetRequest.getSessionRules();
        let ruleId = minimumRuleId; while (existingRules.some(rule => rule.id === ruleId)) ruleId++;
        if (ruleId >= minimumRuleId + 10000) throw new Error('Too many protected tabs are open. Close an unused application tab.');
        record = { ruleId, documentId, url: snapshot.url, startedAt: Date.now(), token: '', blocked: false };
        await write(tabId, record);
        // No URL or resource-type exceptions: a misleading Next handler cannot
        // send an application through a cached fetch reference or form navigation.
        await api.declarativeNetRequest.updateSessionRules({ addRules: [{ id: ruleId, priority: 100000, action: { type: 'block' }, condition: { tabIds: [tabId], resourceTypes } }], removeRuleIds: [] });
      }
      if (record.documentId !== documentId) throw new Error('A protected document changed. Return to manual control before continuing.');
      const before = await run(tabId, documentId, navigationGuard, { action: 'install', url: snapshot.url, ...(record.token ? { token: record.token } : {}) }, 'MAIN');
      if (!before.installed || before.error || before.tampered?.length) throw new Error(before.error || 'Navigation protection could not be verified.');
      if (count(before) > 0) throw new Error('The page attempted a submission or network request between steps. Continue manually on a fresh page.');
      record.token = before.token; await write(tabId, record);
      const advanced = await run(tabId, documentId, nextStepTask, { action: 'next', url: snapshot.url, token: inspection.token, candidate: inspection.candidate });
      const after = await run(tabId, documentId, navigationGuard, { action: 'status', url: snapshot.url, token: record.token }, 'MAIN');
      if (!after.installed || after.error || after.tampered?.length || count(after) > count(before)) {
        record.blocked = true; await write(tabId, record);
        return { ok: false, advanced: false, guardActive: true, needsReload: true,
          reason: 'The page attempted a submission or network request during Next. It was blocked. Review and continue manually on a fresh page.' };
      }
      return { ...advanced, guardActive: true, reason: advanced.advanced ? 'Moved to the next step. Review the newly scanned questions. Submission protection remains active.' : advanced.reason };
    } catch (error) {
      const record = await read(tabId);
      if (record) { record.blocked = true; await write(tabId, record); }
      return { ok: false, advanced: false, guardActive: Boolean(record), needsReload: Boolean(record), reason: error.message };
    } finally { locked.delete(tabId); }
  }
  async function resume(tabId, reload = false) {
    if (locked.has(tabId)) return { ok: false, reason: 'Wait until the current Next step finishes.' };
    locked.add(tabId);
    try {
      const record = await read(tabId);
      const currentRules = await rules(tabId);
      if (!record && !currentRules.length) return { ok: true, guardActive: false };
      const tab = await api.tabs.get(tabId);
      const originalUrl = record?.url || tab.url;
      if (!isAllowedUrl(originalUrl)) throw new Error('The application address is excluded. Close the protected tab instead.');
      if (!reload) {
        return { ok: false, guardActive: true, needsReload: true,
          reason: 'Copy any unsaved answers, then reload for manual control. A fresh page prevents delayed Next actions from submitting later.' };
      }
      // Every guarded document is closed before unblocking so deferred callbacks
      // cannot resume. Open a fresh copy only after the old tab is gone.
      await api.tabs.remove(tabId);
      await cleanup(tabId);
      const reopened = await api.tabs.create({ url: originalUrl, active: true, windowId: tab.windowId, index: tab.index });
      return { ok: true, guardActive: false, reloaded: true, newTabId: reopened.id,
        reason: 'Opened a fresh application tab for manual control. Reopen Apply Companion there to use your saved answers.' };
    } catch (error) { return { ok: false, guardActive: true, needsReload: true, reason: error.message }; }
    finally { locked.delete(tabId); }
  }
  return { next, resume, status, cleanup };
}
