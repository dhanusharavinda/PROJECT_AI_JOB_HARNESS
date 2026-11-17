import { PROFILE_FIELDS, buildPlan, questionKey, matchingOption, resumeSuggestions } from './core.mjs';
import { answerText, hasAnswer, buildAssistantRequest, mergeAgentPlan, preserveReviewedPlan, requestAssistantPlan } from './agent-client.mjs';
import { getDocument, GlobalWorkerOptions } from '../vendor/pdf.mjs';
GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs');
const $ = selector => document.querySelector(selector);
const make = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; return element; };
const tabId = Number(new URL(location.href).searchParams.get('tab')) || null;
const saved = await chrome.storage.local.get('companion');
let state = { profile: {}, answers: [], context: '', resume: null, ...saved.companion };
let snapshot = null, plan = [], checked = new Set(), scanBusy = false, fillBusy = false, agentBusy = false, lastShape = '', activeSection = 'review';
let connection = (await chrome.storage.local.get('applicationAssistantConnection')).applicationAssistantConnection || {};
const drafts = new Map();
const persist = () => chrome.storage.local.set({ companion: state });
const status = (text, error = false) => { $('#status').textContent = text; $('#status').className = error ? 'error' : ''; };
function showTab(name) {
  activeSection = name;
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== name;
  for (const button of document.querySelectorAll('nav button')) { if (button.dataset.tab === name) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); }
  if (name === 'memory') renderMemory();
}
for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => showTab(button.dataset.tab));
$('#setup').addEventListener('click', () => showTab('profile'));
for (const [key, label] of Object.entries(PROFILE_FIELDS)) {
  const wrap = make('div'); const name = make('label', label); name.htmlFor = `profile-${key}`;
  const input = make('input'); input.id = `profile-${key}`; input.name = key; input.maxLength = 2000;
  input.type = key === 'email' ? 'email' : ['website', 'github', 'linkedin'].includes(key) ? 'url' : 'text';
  input.value = state.profile[key] || ''; wrap.append(name, input); $('#profile-fields').append(wrap);
}
$('#context').value = state.context;
function renderResume() {
  $('#resume-name').textContent = state.resume ? `${state.resume.name} (${Math.ceil(state.resume.size / 1024)} KB)` : 'No resume saved.';
  $('#remove-resume').hidden = !state.resume; $('#resume-text').value = state.resume?.text || '';
  $('#resume-reviewed').checked = Boolean(state.resume?.reviewed); $('#resume-reviewed').disabled = !state.resume?.text?.trim();
  const suggestions = resumeSuggestions(state.resume?.text || '', state.resume?.headerLinks || []); $('#suggestion-list').replaceChildren();
  $('#suggestions').hidden = !Object.keys(suggestions).length;
  for (const [key, value] of Object.entries(suggestions)) {
    const row = make('div', undefined, 'field'); row.append(make('label', PROFILE_FIELDS[key]), make('p', value, 'value'));
    const use = make('button', 'Copy to profile'); use.addEventListener('click', () => { $(`#profile-${key}`).value = value; status('Copied. Review the profile, then save it.'); }); row.append(use); $('#suggestion-list').append(row);
  }
}
renderResume();
$('#resume-reviewed').addEventListener('change', async event => {
  if (!state.resume) return;
  state.resume.reviewed = event.target.checked;
  try { await persist(); invalidateAgentPlan(); status(state.resume.reviewed ? 'Reviewed resume text is available for AI drafts.' : 'Resume text excluded from AI drafts.'); }
  catch { state.resume.reviewed = !event.target.checked; renderResume(); status('Could not save resume review. Try again.', true); }
});
$('#profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const profile = {};
  for (const key of Object.keys(PROFILE_FIELDS)) profile[key] = $(`#profile-${key}`).value.trim();
  state = { ...state, profile, context: $('#context').value.trim(), profileNeedsReview: false };
  try { await persist(); status('Reviewed profile saved on this device.'); invalidateAgentPlan(); } catch { status('Could not save. Browser storage may be full. Export a backup and remove an old resume.', true); }
});
$('#resume-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  const input = event.target; input.disabled = true;
  try {
    if (file.size > 3 * 1024 * 1024) throw new Error('Choose a file smaller than 3 MB, or upload it directly on the website.');
    if (!/\.(pdf|txt)$/i.test(file.name)) throw new Error('Choose a PDF or plain text resume.');
    status('Reading your resume locally...');
    const bytes = new Uint8Array(await file.arrayBuffer()); let text = ''; const headerLinks = [];
    if (/\.pdf$/i.test(file.name)) {
      const task = getDocument({ data: bytes.slice(), isEvalSupported: false, useWorkerFetch: false, disableFontFace: true });
      try {
        const pdf = await task.promise;
        if (pdf.numPages > 40) throw new Error('This PDF has more than 40 pages. Choose your resume document.');
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          const page = await pdf.getPage(pageNumber); const content = await page.getTextContent();
          text += content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
          if (pageNumber === 1) {
            const height = page.view[3] - page.view[1];
            for (const annotation of await page.getAnnotations()) {
              if (annotation.url && annotation.rect?.[1] >= page.view[1] + height * .65) headerLinks.push(annotation.url);
            }
          }
        }
      } finally { await task.destroy(); }
    } else text = new TextDecoder().decode(bytes);
    let binary = ''; for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    const resume = { name: file.name, type: /\.pdf$/i.test(file.name) ? 'application/pdf' : 'text/plain', size: file.size, base64: btoa(binary), text: text.slice(0, 150000), headerLinks, reviewed: false };
    const previous = state; state = { ...state, resume };
    try { await persist(); } catch (error) { state = previous; throw new Error('Browser storage is full. Remove the previous resume and try again.'); }
    renderResume(); if (snapshot) updatePlan(); status(text.trim() ? 'Resume saved. Review extracted suggestions and save your profile.' : 'Resume saved, but no text was found. Enter your profile manually; the original file can still be attached.');
  } catch (error) { status(`Resume was not saved: ${error.message}`, true); }
  finally { input.disabled = false; input.value = ''; }
});
$('#remove-resume').addEventListener('click', async () => { state = { ...state, resume: null }; await persist(); renderResume(); if (snapshot) updatePlan(); status('Resume removed. Reviewed profile facts are still editable below.'); });
const scopePicker = (origin, selected = 'once') => {
  const select = make('select'); select.setAttribute('aria-label', 'Remember this answer');
  for (const [value, label] of [['once', 'Use once'], [origin, 'Remember on this site'], ['*', 'Remember on all sites']]) {
    const option = make('option', label); option.value = value; select.append(option);
  }
  select.value = selected; return select;
};
function selectCount() {
  $('#selection-count').textContent = `${checked.size} field${checked.size === 1 ? '' : 's'} selected. Review the website before submitting.`;
  $('#fill').disabled = !checked.size || fillBusy || agentBusy;
  $('#understand').disabled = scanBusy || fillBusy || agentBusy;
  $('#scan').disabled = scanBusy || fillBusy || agentBusy;
  $('#quick-fill').disabled = scanBusy || fillBusy || agentBusy;
  for (const control of $('#plan').querySelectorAll('input, select, textarea, button')) control.disabled = agentBusy || fillBusy;
}
function invalidateAgentPlan() {
  if (snapshot) updatePlan();
  $('#agent-summary').textContent = 'Reviewed facts changed. Understand this form again to refresh AI drafts.';
}
function updatePlan(preserve = false) {
  const local = buildPlan(snapshot, state);
  if (preserve) {
    const next = preserveReviewedPlan(local, plan, checked); plan = next.fields; checked = next.checked;
  } else { plan = local; checked = new Set(); }
  renderPlan();
}
async function copyAnswer(value, label = 'Answer') {
  try { await navigator.clipboard.writeText(answerText(value)); status(`${label} copied. Paste it into the matching field and review the website.`); }
  catch { status('Clipboard access was blocked. Select the answer text and copy it manually.', true); }
}
function addCopyButton(row, field) {
  if (!hasAnswer(field.value) || field.file) return;
  const copy = make('button', 'Copy answer', 'quiet'); copy.addEventListener('click', () => copyAnswer(field.value)); row.append(copy);
}
function renderEvidence(row, field) {
  if (!field.agentDraft) { if (field.source) row.append(make('p', field.source, 'hint')); return; }
  row.append(make('p', `AI draft · Confidence: ${field.confidence || 'unknown'}. Review before use.`, 'draft-label'));
  if (field.reason) row.append(make('p', field.reason, 'hint'));
  if (!field.sources?.length) return;
  const details = make('details', undefined, 'evidence'); details.append(make('summary', `Evidence (${field.sources.length})`));
  for (const source of field.sources) { const item = make('div', undefined, 'source'); item.append(make('strong', source.label || source.kind), make('blockquote', source.quote)); details.append(item); }
  row.append(details);
}
function answerEditor(field, row, label) {
  const draftKey = `${snapshot.token}:${field.id}:${field.signature}`;
  const draft = drafts.get(draftKey); const value = draft?.value ?? field.value ?? '';
  const usableOptions = (field.options || []).filter(option => !option.disabled && String(option.value ?? '') !== '');
  let input, readValue;
  if (field.multiple || field.type === 'checkbox-group') {
    input = make('fieldset', undefined, 'choice-editor'); input.append(make('legend', 'Choose all that apply'));
    const selected = new Set(Array.isArray(value) ? value : value ? [value] : []);
    if (usableOptions.length) {
      for (const [index, option] of usableOptions.entries()) {
        const item = make('label', undefined, 'check-line'); const control = make('input'); control.type = 'checkbox'; control.value = option.label; control.checked = selected.has(option.label); control.id = `answer-${field.id}-${index}`; item.htmlFor = control.id; item.append(control, document.createTextNode(option.label)); input.append(item);
      }
      readValue = () => [...input.querySelectorAll('input:checked')].map(control => control.value);
    } else {
      input = make('textarea'); input.rows = 3; input.value = answerText(value); input.placeholder = 'One answer per line';
      readValue = () => input.value.split('\n').map(item => item.trim()).filter(Boolean);
    }
  } else if (usableOptions.length && ['select', 'radio', 'combobox', 'listbox'].includes(field.type)) {
    input = make('select'); const empty = make('option', 'Choose your answer'); empty.value = ''; input.append(empty);
    for (const option of usableOptions) { const item = make('option', option.label); item.value = option.label; input.append(item); }
    input.value = answerText(value); readValue = () => input.value.trim();
  } else { input = make('textarea'); input.rows = 4; input.maxLength = 20000; input.value = answerText(value); readValue = () => input.value.trim(); }
  input.id = `answer-${field.id}`; if (input.tagName !== 'FIELDSET') label.htmlFor = input.id; row.append(input);
  const scope = scopePicker(new URL(snapshot.url).origin, draft?.scope || 'once');
  const actions = make('div', undefined, 'row'); const use = make('button', field.copyOnly || field.unsupported ? 'Approve for copying' : 'Use reviewed answer');
  const rememberDraft = () => drafts.set(draftKey, { value: readValue(), scope: scope.value });
  input.addEventListener('input', rememberDraft); input.addEventListener('change', rememberDraft); scope.addEventListener('change', rememberDraft);
  use.addEventListener('click', async () => {
    const nextValue = readValue(); if (!hasAnswer(nextValue)) { status('Enter your answer, or leave this field for manual completion.', true); input.focus(); return; }
    const matched = matchingOption(field, nextValue);
    if (!matched && !field.unsupported && !field.copyOnly) { status('Choose exact available options. If the website changed, rescan it.', true); return; }
    const approved = matched || { value: nextValue };
    if (scope.value !== 'once') {
      const key = questionKey(field); const previous = state.answers;
      state.answers = state.answers.filter(answer => !(answer.key === key && answer.scope === scope.value));
      state.answers.push({ id: crypto.randomUUID(), key, label: field.label, context: field.context, help: field.help || '', section: field.section || '', nearbyText: field.nearbyText || '', multiple: field.multiple === true, type: field.type, options: field.options || [], scope: scope.value, value: approved.value, reviewed: true, updatedAt: new Date().toISOString() });
      try { await persist(); } catch { state.answers = previous; status('Could not remember this answer. Free browser storage and try again.', true); return; }
    }
    const copyOnly = Boolean(field.copyOnly || field.unsupported || !matched);
    Object.assign(field, approved, { status: copyOnly ? 'copy' : 'proposed', source: scope.value === 'once' ? 'Your answer, this review' : 'Your answer, remembered', agentDraft: false, copyOnly, reason: copyOnly ? 'Approved answer. Copy it into this control on the website.' : '' });
    drafts.delete(draftKey); if (!copyOnly) checked.add(field.id); renderPlan();
    status(copyOnly ? 'Answer reviewed. Copy it into the matching field on the website.' : 'Answer reviewed and selected. Use Fill selected fields to apply it.');
  });
  actions.append(scope, use); row.append(actions);
  const copy = make('button', 'Copy current answer', 'quiet'); copy.addEventListener('click', () => { const current = readValue(); if (hasAnswer(current)) copyAnswer(current); else status('Enter an answer before copying.', true); }); row.append(copy);
}
function renderPlan() {
  $('#plan').replaceChildren(); $('#fill-bar').hidden = !plan.length;
  if (!snapshot) return;
  $('#target').textContent = `${new URL(snapshot.url).hostname} · ${snapshot.title || 'Application page'}`;
  const limitations = [];
  if (snapshot.frameCount) limitations.push(`${snapshot.frameCount} embedded frame(s) excluded. Open a trusted employer form in its own tab.`);
  if (snapshot.shadowCount) limitations.push('Open shadow-root controls are included where readable; closed components may need manual entry.');
  $('#coverage').textContent = limitations.join(' '); $('#coverage').hidden = !limitations.length;
  if (!plan.length) { $('#plan').append(make('p', 'No visible fields found. Open the application form, or open an embedded employer form in its own tab.', 'empty')); selectCount(); return; }
  const groups = [['question', 'Your answer needed'], ['copy', 'Review draft answers'], ['proposed', 'Ready to review'], ['manual', 'Complete on the website'], ['existing', 'Already filled']];
  for (const [group, title] of groups) {
    const fields = plan.filter(field => field.status === group); if (!fields.length) continue;
    $('#plan').append(make('h3', `${title} (${fields.length})`, 'group-title'));
    for (const field of fields) {
      const row = make('div', undefined, 'field'); const heading = make('div', undefined, 'field-title');
      const label = make('label', field.label || 'Unlabelled control');
      if (field.required) label.append(make('span', ' (required)'));
      if (group === 'proposed') {
        const checkbox = make('input'); checkbox.type = 'checkbox'; checkbox.id = `choose-${field.id}`; checkbox.checked = checked.has(field.id); label.htmlFor = checkbox.id;
        checkbox.addEventListener('change', () => { if (checkbox.checked) checked.add(field.id); else checked.delete(field.id); selectCount(); }); heading.append(checkbox);
      }
      heading.append(label); row.append(heading);
      if (field.context && field.context !== field.label) row.append(make('p', field.context, 'hint'));
      if (field.help && field.help !== field.context) row.append(make('p', field.help, 'hint'));
      if (field.sensitive) row.append(make('p', field.file ? 'Choose this attachment explicitly.' : 'Use your explicit answer. Sensitive facts are never inferred.', 'tag'));
      if (group === 'proposed') {
        row.append(make('p', answerText(field.value), 'value')); renderEvidence(row, field);
        const actions = make('div', undefined, 'row');
        if (!field.file) { const edit = make('button', 'Review / edit', 'quiet'); edit.addEventListener('click', () => { field.status = 'question'; checked.delete(field.id); renderPlan(); }); actions.append(edit); addCopyButton(actions, field); }
        row.append(actions);
      } else if (group === 'question' || group === 'copy') {
        renderEvidence(row, field);
        if (!field.agentDraft && field.reason) row.append(make('p', field.reason, 'hint'));
        if (field.copyOnly || field.unsupported) row.append(make('p', 'This control needs manual entry. Review the answer, then copy it.', 'tag'));
        answerEditor(field, row, label);
      } else { row.append(make('p', field.reason, 'hint')); if (field.copyOnly) answerEditor(field, row, label); else addCopyButton(row, field); }
      $('#plan').append(row);
    }
  }
  if (state.context) { const details = make('details'); details.append(make('summary', 'Your reviewed context'), make('p', state.context, 'value')); $('#plan').append(details); }
  selectCount();
}
function setProgress(step, text) {
  $('#agent-progress').hidden = false;
  let reached = false;
  for (const item of $('#agent-progress').children) { item.removeAttribute('aria-current'); item.className = reached ? '' : 'done'; if (item.dataset.step === step) { item.className = 'current'; item.setAttribute('aria-current', 'step'); reached = true; } }
  $('#agent-summary').textContent = text; status(text);
}
async function scan(quiet = false) {
  if (scanBusy || fillBusy || agentBusy || !tabId) { if (!tabId && !quiet) status('Open the application tab and click the extension icon to grant access to that page.', true); return false; }
  scanBusy = true; selectCount();
  try {
    const result = await chrome.runtime.sendMessage({ action: 'scan', tabId });
    if (result?.error) throw new Error(result.error);
    const shape = JSON.stringify([result.documentId, result.url, result.fields]);
    if (shape !== lastShape || !quiet) {
      const samePage = snapshot?.token === result.token && snapshot?.url === result.url;
      snapshot = result; lastShape = shape; updatePlan(samePage);
      if (!quiet) status('Form read. Understand this form for contextual drafts, or use local quick-fill for known fields.');
    }
    return true;
  } catch (error) {
    snapshot = null; plan = []; checked.clear(); lastShape = ''; $('#plan').replaceChildren(); $('#fill-bar').hidden = true; $('#watch').checked = false;
    status(`${error.message} Click the extension icon again after opening a supported page.`, true); return false;
  } finally { scanBusy = false; selectCount(); }
}
$('#scan').addEventListener('click', () => scan());
$('#quick-fill').addEventListener('click', async () => { if (await scan()) { updatePlan(); $('#agent-progress').hidden = true; $('#agent-summary').textContent = 'Local quick-fill uses exact reviewed facts only. Select the values you want to fill.'; status('Known fields prepared locally. Review and select each value. No AI was called.'); } });
$('#understand').addEventListener('click', async () => {
  if (agentBusy || fillBusy) return;
  if (!connection.token) { $('.review-options').open = true; status('Connect to CareerOps in Form options and connection, then understand this form.', true); $('#pairing-token').focus(); return; }
  setProgress('scan', 'Reading visible questions and page context...');
  if (!await scan(true)) return;
  agentBusy = true; checked.clear(); selectCount();
  try {
    if ($('#inspect-options').checked) {
      const actions = snapshot.fields.filter(field => field.canInspect && !field.optionsObserved).slice(0, 12).map(field => ({ id: field.id, signature: field.signature }));
      if (actions.length) {
        setProgress('inspect', `Reading choices from ${actions.length} dropdown${actions.length === 1 ? '' : 's'}...`);
        const inspected = await chrome.runtime.sendMessage({ action: 'inspect', tabId, documentId: snapshot.documentId, request: { token: snapshot.token, url: snapshot.url, actions } });
        if (inspected?.error) throw new Error(inspected.error);
        if (inspected.snapshot) { snapshot = inspected.snapshot; updatePlan(); }
      }
    }
    const request = buildAssistantRequest(snapshot, state); const factsAtStart = JSON.stringify({ ...request, snapshot: null });
    const validate = async () => {
      const result = await chrome.runtime.sendMessage({ action: 'validate-context', tabId, documentId: snapshot.documentId, request: { snapshot: request.snapshot } });
      if (result?.error || result?.ok === false) throw new Error(result.error || 'The application changed. Understand the form again.');
    };
    await validate();
    setProgress('interpret', 'Interpreting this form using your reviewed facts. This may take a minute...');
    const result = await requestAssistantPlan(request, { token: connection.token, extensionOrigin: chrome.runtime.getURL('').replace(/\/$/, '') });
    await validate();
    if (JSON.stringify({ ...buildAssistantRequest(snapshot, state), snapshot: null }) !== factsAtStart) throw new Error('Your reviewed facts changed during preparation. Understand the form again.');
    plan = mergeAgentPlan(buildPlan(snapshot, state), result.plan); checked.clear(); renderPlan();
    const questions = plan.filter(field => field.status === 'question').length;
    setProgress('review', `${result.plan.provider}${result.plan.model ? ` · ${result.plan.model}` : ''}${result.plan.cached ? ' · Saved result' : ''}. Review each draft${questions ? `; ${questions} question${questions === 1 ? ' needs' : 's need'} your answer` : ''}. Nothing has been filled.`);
  } catch (error) {
    $('#agent-summary').textContent = 'AI preparation did not finish. Your reviewed facts remain saved. Retry or use local quick-fill.';
    status(error.name === 'TimeoutError' ? 'The provider took too long. Check CareerOps Config, then retry or use local quick-fill.' : error.message, true);
  } finally { agentBusy = false; selectCount(); }
});
$('#watch').addEventListener('change', () => { if ($('#watch').checked) scan(); });
setInterval(() => { if ($('#watch').checked && activeSection === 'review' && !document.hidden && !agentBusy) scan(true); }, 1800);
$('#fill').addEventListener('click', async () => {
  if (!snapshot || fillBusy || agentBusy || !checked.size) return;
  fillBusy = true; selectCount();
  const selected = plan.filter(field => checked.has(field.id) && field.status === 'proposed');
  try {
    const actions = selected.map(field => ({ id: field.id, signature: field.signature, value: field.value, optionValue: field.optionValue, optionValues: field.optionValues,
      ...(field.file ? { file: { name: state.resume.name, type: state.resume.type, base64: state.resume.base64 } } : {}) }));
    const result = await chrome.runtime.sendMessage({ action: 'fill', tabId, documentId: snapshot.documentId, request: { url: snapshot.url, token: snapshot.token, actions } });
    if (result?.error) throw new Error(result.error);
    const successes = result.results.filter(item => item.ok).length; const failures = result.results.filter(item => !item.ok);
    fillBusy = false; const rescanned = await scan(true);
    for (const failed of failures) {
      const field = plan.find(item => item.id === failed.id); const old = selected.find(item => item.id === failed.id);
      if (field && old && !old.file && !field.filled) Object.assign(field, { ...old, status: 'copy', copyOnly: true, reason: `The website did not retain this answer: ${failed.reason}. Copy it manually.` });
      checked.delete(failed.id);
    }
    renderPlan();
    status(`${successes} field${successes === 1 ? '' : 's'} filled and checked. ${!rescanned ? 'The page changed before rescan. Open the application and rescan to continue.' : failures.length ? `${failures.length} could not be filled. Reviewed answers remain available to copy.` : 'Review the page. You control Next and Submit.'}`, failures.length > 0 || !rescanned);
  } catch (error) { status(`${error.message} Rescan before filling. Your answers remain available to copy.`, true); checked.clear(); }
  finally { fillBusy = false; selectCount(); }
});
async function checkConnection() {
  $('#connection-status').textContent = 'Checking local CareerOps...';
  try {
    const result = await chrome.runtime.sendMessage({ action: 'connection-status' });
    if (result?.error || !result?.ok) throw new Error(result?.error || 'CareerOps could not be reached. Start it, then check again.');
    $('#connection-status').textContent = `Connected · ${result.provider}${result.model ? ` · ${result.model}` : ''}`;
    $('#disconnect').hidden = false;
  } catch (error) { $('#connection-status').textContent = error.message; }
}
$('#extension-id').value = chrome.runtime.id || 'Available after installing the extension';
$('#copy-extension-id').addEventListener('click', () => copyAnswer($('#extension-id').value, 'Extension ID'));
$('#connect').addEventListener('click', async () => {
  const token = $('#pairing-token').value.trim(); if (token.length < 20 || token.length > 512) { status('Paste the pairing token copied from CareerOps Config.', true); return; }
  try { await chrome.storage.local.set({ applicationAssistantConnection: { token } }); connection = { token }; $('#pairing-token').value = ''; await checkConnection(); }
  catch { status('Could not save the connection. Try again.', true); }
});
$('#check-connection').addEventListener('click', checkConnection);
$('#disconnect').addEventListener('click', async () => { await chrome.storage.local.set({ applicationAssistantConnection: {} }); connection = {}; $('#disconnect').hidden = true; $('#connection-status').textContent = 'Disconnected. Reviewed profile and answers are still saved.'; });
$('#disconnect').hidden = !connection.token;
if (connection.token) checkConnection();
function renderMemory() {
  $('#answers').replaceChildren();
  if (!state.answers.length) { $('#answers').append(make('p', 'When a question needs your answer, choose a remember option before using it. You can edit or delete every saved answer here.', 'empty')); return; }
  for (const answer of [...state.answers].reverse()) {
    const row = make('div', undefined, 'answer'); row.append(make('h3', answer.label), make('p', `${answer.scope === '*' ? 'All sites' : answer.scope}${answer.context && answer.context !== answer.label ? ` · ${answer.context}` : ''}`, 'hint'));
    if (answer.reviewed === false) row.append(make('p', 'Imported answer. Review it and save before AI can use it.', 'tag'));
    if (Array.isArray(answer.value)) row.append(make('p', 'Multiple choices, one answer per line.', 'hint'));
    const input = make('textarea'); input.value = answerText(answer.value); input.rows = 3; input.maxLength = 20000; input.setAttribute('aria-label', `Edit answer: ${answer.label}`); row.append(input);
    const actions = make('div', undefined, 'row'); const save = make('button', 'Save change'); const remove = make('button', 'Delete', 'quiet danger');
    save.addEventListener('click', async () => { if (!input.value.trim()) { status('Use Delete to remove an answer.', true); return; } answer.value = Array.isArray(answer.value) ? input.value.split('\n').map(item => item.trim()).filter(Boolean) : input.value.trim(); answer.reviewed = true; answer.updatedAt = new Date().toISOString(); await persist(); renderMemory(); invalidateAgentPlan(); status('Reviewed answer saved.'); });
    remove.addEventListener('click', async () => { state.answers = state.answers.filter(item => item.id !== answer.id); await persist(); renderMemory(); if (snapshot) updatePlan(); status('Remembered answer deleted.'); }); actions.append(save, remove); row.append(actions); $('#answers').append(row);
  }
}
$('#export').addEventListener('click', () => {
  const backup = { format: 'apply-companion-backup', version: 2, exportedAt: new Date().toISOString(), profile: state.profile, context: state.context, answers: state.answers };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = make('a'); link.href = url; link.download = `apply-companion-backup-${new Date().toISOString().slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  status('Backup downloaded. It contains personal information; keep it private.');
});
$('#import').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 3 * 1024 * 1024) throw new Error('Backup is too large.');
    const data = JSON.parse(await file.text());
    if (data.format !== 'apply-companion-backup' || ![1, 2].includes(data.version) || !Array.isArray(data.answers) || data.answers.length > 1000) throw new Error('Choose an Apply Companion backup.');
    const profile = { ...state.profile };
    for (const key of Object.keys(PROFILE_FIELDS)) if (typeof data.profile?.[key] === 'string' && data.profile[key].length <= 2000) profile[key] = data.profile[key];
    const answers = [...state.answers];
    for (const answer of data.answers) {
      if (!['key', 'label', 'scope'].every(key => typeof answer[key] === 'string') || !hasAnswer(answer.value) || answerText(answer.value).length > 20000 || answer.key.length > 30000 || answer.label.length > 1200) throw new Error('Backup contains an invalid answer.');
      if (answer.scope !== '*' && !/^https?:\/\/[^/]+$/.test(answer.scope)) throw new Error('Backup contains an invalid website scope.');
      const prior = answers.findIndex(item => item.key === answer.key && item.scope === answer.scope);
      const next = { id: crypto.randomUUID(), key: answer.key, label: answer.label, context: String(answer.context || '').slice(0, 2400), help: String(answer.help || '').slice(0, 2400), section: String(answer.section || '').slice(0, 2400), nearbyText: String(answer.nearbyText || '').slice(0, 2400), multiple: answer.multiple === true, type: String(answer.type || '').slice(0, 50), options: Array.isArray(answer.options) ? answer.options.filter(option => typeof option.label === 'string' && typeof option.value === 'string').slice(0, 300) : [], scope: answer.scope, value: answer.value, reviewed: false, updatedAt: new Date().toISOString() };
      if (prior >= 0) answers[prior] = next; else answers.push(next);
    }
    state = { ...state, profile, profileNeedsReview: true, answers, context: typeof data.context === 'string' ? data.context.slice(0, 10000) : state.context }; await persist();
    for (const key of Object.keys(PROFILE_FIELDS)) $(`#profile-${key}`).value = profile[key] || ''; $('#context').value = state.context;
    renderMemory(); if (snapshot) updatePlan(); status('Backup imported. Matching saved answers were replaced. Review profile and answers before filling.');
  } catch (error) { status(`Import failed: ${error.message}`, true); }
  event.target.value = '';
});
if (tabId) { $('#target').textContent = 'Understand this form to prepare contextual draft answers.'; } else showTab('profile');
