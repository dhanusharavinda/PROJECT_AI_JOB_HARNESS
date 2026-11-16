import { PROFILE_FIELDS, buildPlan, questionKey, matchingOption, resumeSuggestions } from './core.mjs';
import { getDocument, GlobalWorkerOptions } from '../vendor/pdf.mjs';
GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs');
const $ = selector => document.querySelector(selector);
const make = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; return element; };
const tabId = Number(new URL(location.href).searchParams.get('tab')) || null;
const saved = await chrome.storage.local.get('companion');
let state = { profile: {}, answers: [], context: '', resume: null, ...saved.companion };
let snapshot = null, plan = [], checked = new Set(), scanBusy = false, fillBusy = false, lastShape = '', activeSection = 'review';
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
  const suggestions = resumeSuggestions(state.resume?.text || '', state.resume?.headerLinks || []); $('#suggestion-list').replaceChildren();
  $('#suggestions').hidden = !Object.keys(suggestions).length;
  for (const [key, value] of Object.entries(suggestions)) {
    const row = make('div', undefined, 'field'); row.append(make('label', PROFILE_FIELDS[key]), make('p', value, 'value'));
    const use = make('button', 'Copy to profile'); use.addEventListener('click', () => { $(`#profile-${key}`).value = value; status('Copied. Review the profile, then save it.'); }); row.append(use); $('#suggestion-list').append(row);
  }
}
renderResume();
$('#profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const profile = {};
  for (const key of Object.keys(PROFILE_FIELDS)) profile[key] = $(`#profile-${key}`).value.trim();
  state = { ...state, profile, context: $('#context').value.trim() };
  try { await persist(); status('Reviewed profile saved on this device.'); if (snapshot) updatePlan(); } catch { status('Could not save. Browser storage may be full. Export a backup and remove an old resume.', true); }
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
    const resume = { name: file.name, type: /\.pdf$/i.test(file.name) ? 'application/pdf' : 'text/plain', size: file.size, base64: btoa(binary), text: text.slice(0, 150000), headerLinks };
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
  $('#fill').disabled = !checked.size || fillBusy;
}
function updatePlan(preserve = false) {
  const prior = new Map(plan.map(field => [field.id, field])); const priorChecked = checked;
  plan = buildPlan(snapshot, state); checked = new Set();
  for (const field of plan) {
    const old = preserve && prior.get(field.id);
    if (old && old.signature === field.signature && !field.filled) {
      if (old.status === 'proposed' && old.source?.startsWith('Your answer')) Object.assign(field, { status: old.status, source: old.source, value: old.value, optionValue: old.optionValue });
      if (priorChecked.has(field.id) && field.status === 'proposed') checked.add(field.id);
    } else if (field.status === 'proposed' && !field.sensitive && !field.reviewRequired) checked.add(field.id);
  }
  renderPlan();
}
function renderPlan() {
  $('#plan').replaceChildren(); $('#fill-bar').hidden = !plan.length;
  $('#target').textContent = `${new URL(snapshot.url).hostname} · ${snapshot.title || 'Application page'}`;
  const limitations = [];
  if (snapshot.frameCount) limitations.push(`${snapshot.frameCount} embedded frame(s) excluded. Open a trusted employer form in its own tab to review it.`);
  if (snapshot.shadowCount) limitations.push('Shadow DOM controls are excluded. Complete those directly on the page.');
  $('#coverage').textContent = limitations.join(' '); $('#coverage').hidden = !limitations.length;
  if (!plan.length) { $('#plan').append(make('p', 'No supported visible fields found. Open the application form or complete custom controls directly on the website.', 'empty')); return; }
  const groups = [['question', 'Your answer needed'], ['proposed', 'Ready to review'], ['manual', 'Complete on the website'], ['existing', 'Already filled']];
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
      if (field.sensitive || field.reviewRequired) row.append(make('p', field.file ? 'Choose this attachment explicitly.' : 'Requires your approval on this form.', 'tag'));
      if (group === 'proposed') {
        row.append(make('p', field.value, 'value'), make('p', field.source, 'hint'));
        if (!field.file) {
          const edit = make('button', 'Change answer', 'quiet'); edit.addEventListener('click', () => { field.status = 'question'; checked.delete(field.id); renderPlan(); }); row.append(edit);
        }
      } else if (group === 'question') {
        row.append(make('p', field.reason, 'hint'));
        let input;
        if (['select', 'radio'].includes(field.type)) {
          input = make('select'); const empty = make('option', 'Choose your answer'); empty.value = ''; input.append(empty);
          for (const option of field.options || []) { if (option.disabled || !option.value) continue; const item = make('option', option.label); item.value = option.label; input.append(item); }
        } else { input = make('textarea'); input.rows = 3; input.maxLength = 20000; input.value = field.value || ''; }
        const draftKey = `${snapshot.token}:${field.id}:${field.signature}`;
        const draft = drafts.get(draftKey); if (draft) input.value = draft.value;
        input.id = `answer-${field.id}`; label.htmlFor = input.id; row.append(input);
        const actions = make('div', undefined, 'row'); const scope = scopePicker(new URL(snapshot.url).origin, draft?.scope || 'once'); const use = make('button', 'Use answer');
        const rememberDraft = () => drafts.set(draftKey, { value: input.value, scope: scope.value });
        input.addEventListener('input', rememberDraft); scope.addEventListener('change', rememberDraft);
        use.addEventListener('click', async () => {
          const value = input.value.trim(); if (!value) { status('Enter your answer, or leave this field for manual completion.', true); input.focus(); return; }
          const matched = matchingOption(field, value); if (!matched) { status('Choose an exact available option.', true); return; }
          if (scope.value !== 'once') {
            const key = questionKey(field); state.answers = state.answers.filter(answer => !(answer.key === key && answer.scope === scope.value));
            state.answers.push({ id: crypto.randomUUID(), key, label: field.label, context: field.context, scope: scope.value, value: matched.value, updatedAt: new Date().toISOString() });
            try { await persist(); } catch { status('Could not remember this answer. Free browser storage and try again.', true); return; }
          }
          Object.assign(field, matched, { status: 'proposed', source: scope.value === 'once' ? 'Your answer, this review' : 'Your answer, remembered' }); drafts.delete(draftKey); checked.add(field.id); renderPlan(); status('Answer ready for review. Use Fill selected fields to apply it.');
        }); actions.append(scope, use); row.append(actions);
      } else row.append(make('p', field.reason, 'hint'));
      $('#plan').append(row);
    }
  }
  if (state.context) { const details = make('details'); details.append(make('summary', 'Your context notes'), make('p', state.context, 'value')); $('#plan').append(details); }
  selectCount();
}
async function scan(quiet = false) {
  if (scanBusy || fillBusy || !tabId) { if (!tabId && !quiet) status('Open the application tab and click the extension icon to grant access to that page.', true); return; }
  scanBusy = true; $('#scan').disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ action: 'scan', tabId });
    if (result?.error) throw new Error(result.error);
    const shape = JSON.stringify([result.documentId, result.url, result.fields]);
    if (shape !== lastShape || !quiet) { const samePage = snapshot?.token === result.token && snapshot?.url === result.url; snapshot = result; lastShape = shape; updatePlan(samePage); const unknown = plan.filter(field => field.status === 'question').length; status(unknown ? `${unknown} question${unknown === 1 ? ' needs' : 's need'} your answer. No guessing was used.` : 'Page scanned. Review the proposed values before filling.'); }
  } catch (error) {
    snapshot = null; plan = []; checked.clear(); lastShape = ''; $('#plan').replaceChildren(); $('#fill-bar').hidden = true; $('#watch').checked = false;
    status(`${error.message} Click the extension icon again after opening a supported page.`, true);
  } finally { scanBusy = false; $('#scan').disabled = false; }
}
$('#scan').addEventListener('click', () => scan());
$('#watch').addEventListener('change', () => { if ($('#watch').checked) scan(); });
setInterval(() => { if ($('#watch').checked && activeSection === 'review' && !document.hidden) scan(true); }, 1800);
$('#fill').addEventListener('click', async () => {
  if (!snapshot || fillBusy || !checked.size) return;
  fillBusy = true; selectCount();
  const selected = plan.filter(field => checked.has(field.id) && field.status === 'proposed');
  try {
    const actions = selected.map(field => ({ id: field.id, signature: field.signature, value: field.value, optionValue: field.optionValue,
      ...(field.file ? { file: { name: state.resume.name, type: state.resume.type, base64: state.resume.base64 } } : {}) }));
    const result = await chrome.runtime.sendMessage({ action: 'fill', tabId, documentId: snapshot.documentId, request: { url: snapshot.url, token: snapshot.token, actions } });
    if (result?.error) throw new Error(result.error);
    const successes = result.results.filter(item => item.ok).length; const failures = result.results.filter(item => !item.ok);
    fillBusy = false; await scan(true);
    status(`${successes} field${successes === 1 ? '' : 's'} filled. ${failures.length ? failures.map(item => `${selected.find(field => field.id === item.id)?.label || 'Field'}: ${item.reason}`).join(' ') : 'Review the page. You control Next and Submit.'}`, failures.length > 0);
  } catch (error) { status(`${error.message} Scan again before filling.`, true); checked.clear(); }
  finally { fillBusy = false; selectCount(); }
});
function renderMemory() {
  $('#answers').replaceChildren();
  if (!state.answers.length) { $('#answers').append(make('p', 'When a question needs your answer, choose a remember option before using it. You can edit or delete every saved answer here.', 'empty')); return; }
  for (const answer of [...state.answers].reverse()) {
    const row = make('div', undefined, 'answer'); row.append(make('h3', answer.label), make('p', `${answer.scope === '*' ? 'All sites' : answer.scope}${answer.context && answer.context !== answer.label ? ` · ${answer.context}` : ''}`, 'hint'));
    const input = make('textarea'); input.value = answer.value; input.rows = 3; input.maxLength = 20000; input.setAttribute('aria-label', `Edit answer: ${answer.label}`); row.append(input);
    const actions = make('div', undefined, 'row'); const save = make('button', 'Save change'); const remove = make('button', 'Delete', 'quiet danger');
    save.addEventListener('click', async () => { if (!input.value.trim()) { status('Use Delete to remove an answer.', true); return; } answer.value = input.value.trim(); answer.updatedAt = new Date().toISOString(); await persist(); if (snapshot) updatePlan(); status('Remembered answer updated.'); });
    remove.addEventListener('click', async () => { state.answers = state.answers.filter(item => item.id !== answer.id); await persist(); renderMemory(); if (snapshot) updatePlan(); status('Remembered answer deleted.'); }); actions.append(save, remove); row.append(actions); $('#answers').append(row);
  }
}
$('#export').addEventListener('click', () => {
  const backup = { format: 'apply-companion-backup', version: 1, exportedAt: new Date().toISOString(), profile: state.profile, context: state.context, answers: state.answers };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = make('a'); link.href = url; link.download = `apply-companion-backup-${new Date().toISOString().slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  status('Backup downloaded. It contains personal information; keep it private.');
});
$('#import').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 3 * 1024 * 1024) throw new Error('Backup is too large.');
    const data = JSON.parse(await file.text());
    if (data.format !== 'apply-companion-backup' || data.version !== 1 || !Array.isArray(data.answers) || data.answers.length > 1000) throw new Error('Choose an Apply Companion version 1 backup.');
    const profile = { ...state.profile };
    for (const key of Object.keys(PROFILE_FIELDS)) if (typeof data.profile?.[key] === 'string' && data.profile[key].length <= 2000) profile[key] = data.profile[key];
    const answers = [...state.answers];
    for (const answer of data.answers) {
      if (!['key', 'label', 'scope', 'value'].every(key => typeof answer[key] === 'string') || answer.value.length > 20000 || answer.key.length > 30000 || answer.label.length > 1200) throw new Error('Backup contains an invalid answer.');
      if (answer.scope !== '*' && !/^https?:\/\/[^/]+$/.test(answer.scope)) throw new Error('Backup contains an invalid website scope.');
      const prior = answers.findIndex(item => item.key === answer.key && item.scope === answer.scope);
      const next = { id: crypto.randomUUID(), key: answer.key, label: answer.label, context: String(answer.context || '').slice(0, 1200), scope: answer.scope, value: answer.value, updatedAt: new Date().toISOString() };
      if (prior >= 0) answers[prior] = next; else answers.push(next);
    }
    state = { ...state, profile, answers, context: typeof data.context === 'string' ? data.context.slice(0, 30000) : state.context }; await persist();
    for (const key of Object.keys(PROFILE_FIELDS)) $(`#profile-${key}`).value = profile[key] || ''; $('#context').value = state.context;
    renderMemory(); if (snapshot) updatePlan(); status('Backup imported. Matching saved answers were replaced. Review profile and answers before filling.');
  } catch (error) { status(`Import failed: ${error.message}`, true); }
  event.target.value = '';
});
if (tabId) { $('#target').textContent = 'Click Scan page to inspect this application.'; } else showTab('profile');
