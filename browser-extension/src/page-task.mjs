// Serialized by chrome.scripting. Keep every helper inside this function.
// No click, keyboard, navigation, submit or requestSubmit action exists.
export function pageTask(request) {
  const allowed = () => {
    const host = location.hostname.toLowerCase().replace(/\.+$/, '');
    return window.top === window && ['http:', 'https:'].includes(location.protocol)
      && host !== 'linkedin.com' && !host.endsWith('.linkedin.com');
  };
  if (!allowed()) return { error: 'This page or frame is excluded.' };
  const tokenKey = '__applyCompanionDocument_v1';
  if (!globalThis[tokenKey]) globalThis[tokenKey] = { token: crypto.randomUUID(), elements: new Map(), ids: new WeakMap(), nextId: 0 };
  const state = globalThis[tokenKey];
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  const visible = element => {
    const style = getComputedStyle(element);
    return element.isConnected && !element.disabled && !element.readOnly && !element.closest('[inert]')
      && style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
  };
  const accessibleLabel = element => {
    const ids = (element.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const referenced = ids.map(id => document.getElementById(id)?.textContent || '').join(' ');
    const labels = [...(element.labels || [])].map(label => {
      const copy = label.cloneNode(true);
      copy.querySelectorAll('input,textarea,select,button,[role="combobox"]').forEach(child => child.remove());
      return copy.textContent;
    }).join(' ');
    return clean(referenced || element.getAttribute('aria-label') || labels || element.getAttribute('placeholder') || '');
  };
  const contextOf = element => clean([
    element.closest('fieldset')?.querySelector('legend')?.textContent || element.closest('[role="group"]')?.getAttribute('aria-label') || '',
    ...(element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '')
  ].filter(Boolean).join(' '));
  const idOf = element => {
    if (!state.ids.has(element)) state.ids.set(element, `f${++state.nextId}`);
    const id = state.ids.get(element); state.elements.set(id, element); return id;
  };
  const radioGroup = element => [...document.querySelectorAll('input[type="radio"]')].filter(other => other.name === element.name && other.form === element.form && other.getRootNode() === element.getRootNode() && visible(other));
  const facts = element => {
    const tag = element.tagName.toLowerCase();
    let type = tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : element.type || 'custom';
    let label = accessibleLabel(element);
    const context = contextOf(element);
    let options;
    if (type === 'radio') {
      if (!element.name) type = 'custom';
      else {
        options = radioGroup(element).map(option => ({ label: accessibleLabel(option), value: option.value, disabled: option.disabled }));
        label = context || element.getAttribute('aria-label') || '';
      }
    }
    if (type === 'select') options = [...element.options].map(option => ({ label: clean(option.textContent), value: option.value, disabled: option.disabled }));
    const unsupported = type === 'custom' || element.matches('[role="combobox"]') || (type === 'select' && element.multiple);
    const filled = type === 'radio' ? radioGroup(element).some(option => option.checked)
      : type === 'checkbox' ? element.checked : type === 'file' ? element.files.length > 0 : Boolean(element.value?.trim());
    const field = { id: idOf(element), label, context, type, required: Boolean(element.required || element.getAttribute('aria-required') === 'true'),
      options, filled, unsupported, autocomplete: element.autocomplete || '', accept: element.accept || '' };
    field.signature = JSON.stringify([label, context, type, field.required, options, field.autocomplete, unsupported, field.accept]);
    return field;
  };
  const scan = () => {
    const fields = []; const radios = new Set();
    for (const element of document.querySelectorAll('input,textarea,select,[role="combobox"]')) {
      if (!visible(element) || element.matches('input[type="hidden"],input[type="password"],input[type="submit"],input[type="reset"],input[type="button"],input[type="image"]')) continue;
      if (element.type === 'radio' && element.name) {
        const group = radioGroup(element); if (group.some(item => radios.has(item))) continue;
        group.forEach(item => radios.add(item));
      }
      fields.push(facts(element));
      if (fields.length >= 200) break;
    }
    return { url: location.href, title: document.title.slice(0, 200), token: state.token, fields,
      frameCount: document.querySelectorAll('iframe,frame').length,
      shadowCount: [...document.querySelectorAll('*')].filter(element => element.shadowRoot).length };
  };
  if (request.action === 'scan') return scan();
  if (request.action !== 'fill') return { error: 'Unsupported action.' };
  if (request.token !== state.token || request.url !== location.href) return { error: 'Page changed. Scan and review it again.' };
  const results = [];
  // Suppress synchronous HTML form submission caused by a site's input handler.
  // Host JavaScript can still autosave or make arbitrary network requests.
  const blockSubmit = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  document.addEventListener('submit', blockSubmit, true);
  try {
    for (const action of (request.actions || []).slice(0, 200)) {
      if (!allowed() || location.href !== request.url) { results.push({ id: action.id, ok: false, reason: 'Page changed.' }); break; }
      const element = state.elements.get(action.id);
      if (!element || !visible(element)) { results.push({ id: action.id, ok: false, reason: 'Control changed or disappeared.' }); continue; }
      const field = facts(element);
      const consent = /\b(consent|agree|agreement|certify|certification of accuracy|terms|privacy|marketing|subscribe|newsletter|attest|acknowledge|declaration|electronic signature|signature|opt in|opt out|contact you|contact me|receive updates|receive communications|receive emails|personal data|data processing|data retention|permission to)\b/i.test(`${field.label} ${field.context}`);
      if (field.signature !== action.signature || field.filled || field.unsupported || consent || field.type === 'checkbox') {
        results.push({ id: action.id, ok: false, reason: 'Control changed, already contains an answer, or requires manual action.' }); continue;
      }
      if (!['text', 'email', 'tel', 'url', 'search', 'number', 'date', 'textarea', 'select', 'radio', 'file'].includes(field.type)) {
        results.push({ id: action.id, ok: false, reason: 'Unsupported control type.' }); continue;
      }
      try {
        let changed = element;
        if (field.type === 'file') {
          const fileLabel = field.label.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();
          if (!action.file || !/^(upload |attach |your )?(resume|cv|curriculum vitae|resume cv|cv resume)( file| upload| attachment)?$/i.test(fileLabel)) throw new Error('This is not an identified resume control.');
          const accepted = field.accept.toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
          const extension = '.' + action.file.name.split('.').at(-1).toLowerCase();
          if (accepted.length && !accepted.some(value => value === extension || value === action.file.type || value === '*/*' || value === action.file.type.split('/')[0] + '/*')) throw new Error('The selected resume format is not accepted by this control. Upload the required format manually.');
          const bytes = Uint8Array.from(atob(action.file.base64), char => char.charCodeAt(0));
          if (bytes.length > 3 * 1024 * 1024) throw new Error('Resume exceeds 3 MB.');
          const transfer = new DataTransfer(); transfer.items.add(new File([bytes], action.file.name, { type: action.file.type }));
          element.files = transfer.files;
        } else if (field.type === 'select' || field.type === 'radio') {
          const matches = (field.options || []).filter(option => !option.disabled && option.value === action.optionValue && option.label === action.value);
          if (matches.length !== 1) throw new Error('Option no longer matches exactly.');
          if (field.type === 'select') Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(element, matches[0].value);
          else {
            changed = radioGroup(element).find(option => option.value === matches[0].value && accessibleLabel(option) === matches[0].label);
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set.call(changed, true);
          }
        } else {
          const value = String(action.value ?? '');
          if (element.maxLength > -1 && value.length > element.maxLength) throw new Error('Answer exceeds the field length limit.');
          const prototype = field.type === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
          if (element.value !== value) throw new Error('Browser rejected the value format.');
        }
        changed.dispatchEvent(new Event('input', { bubbles: true }));
        changed.dispatchEvent(new Event('change', { bubbles: true }));
        const retained = field.type === 'file' ? element.files?.[0]?.name === action.file.name
          : field.type === 'radio' ? Boolean(changed?.isConnected && changed.checked) : element.value === String(action.optionValue ?? action.value);
        results.push({ id: action.id, ok: retained, reason: retained ? 'Filled. Review on the page.' : 'The site did not retain this answer. Complete it manually.' });
      } catch (error) { results.push({ id: action.id, ok: false, reason: error.message }); }
    }
  } finally { document.removeEventListener('submit', blockSubmit, true); }
  return { results };
}
