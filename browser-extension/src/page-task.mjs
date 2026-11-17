// Serialized by chrome.scripting. Keep every helper inside this function.
// Only identified ARIA choice controls may be clicked. No keyboard or navigation action exists.
export function pageTask(request) {
  const allowed = () => {
    const host = location.hostname.toLowerCase().replace(/\.+$/, '');
    return window.top === window && ['http:', 'https:'].includes(location.protocol)
      && !location.username && !location.password && host !== 'linkedin.com' && !host.endsWith('.linkedin.com');
  };
  if (!allowed()) return { error: 'This page or frame is excluded.' };
  const tokenKey = '__applyCompanionDocument_v2';
  if (!globalThis[tokenKey]) globalThis[tokenKey] = { token: crypto.randomUUID(), elements: new Map(), ids: new WeakMap(), nextId: 0, observed: new WeakMap() };
  const state = globalThis[tokenKey];
  const clean = (value, limit = 1200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
  const roots = () => {
    const found = [document];
    for (let i = 0; i < found.length && found.length < 100; i++) {
      for (const node of [...found[i].querySelectorAll('*')].slice(0, 10000)) if (node.shadowRoot) found.push(node.shadowRoot);
    }
    return found;
  };
  const all = selector => roots().flatMap(root => [...root.querySelectorAll(selector)]);
  const parentOf = element => element.parentElement || element.getRootNode()?.host || null;
  const closest = (element, selector) => {
    for (let current = element; current; current = parentOf(current)) if (current.matches(selector)) return current;
    return null;
  };
  const ref = (element, id) => element.getRootNode().getElementById?.(id) || document.getElementById(id);
  const refs = (element, attribute) => (element.getAttribute(attribute) || '').split(/\s+/).filter(Boolean).map(id => ref(element, id)).filter(Boolean);
  const visible = element => {
    if (!element?.isConnected) return false;
    for (let current = element; current; current = parentOf(current)) {
      const style = getComputedStyle(current);
      if (current.hidden || current.hasAttribute('inert') || current.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return element.getClientRects().length > 0;
  };
  const disabled = element => Boolean(element.disabled || element.matches(':disabled') || closest(element, '[aria-disabled="true"]'));
  const plainText = element => {
    if (!element) return '';
    const copy = element.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,button,[role="combobox"],[role="listbox"],[role="option"],script,style').forEach(child => child.remove());
    return clean(copy.textContent);
  };
  const accessibleLabel = element => clean(refs(element, 'aria-labelledby').map(node => node.textContent).join(' ')
    || element.getAttribute('aria-label') || [...(element.labels || [])].map(plainText).join(' ')
    || (element.matches('[role="option"],[role="checkbox"],[role="radio"]') ? element.textContent : '')
    || element.getAttribute('placeholder') || element.getAttribute('title'));
  const groupOf = element => closest(element, 'fieldset,[role="group"],[role="radiogroup"]');
  const groupLabel = element => {
    const group = groupOf(element);
    return clean(group?.querySelector('legend')?.textContent || (group ? accessibleLabel(group) : ''));
  };
  const helpOf = element => clean([...refs(element, 'aria-describedby'), ...refs(element, 'aria-errormessage')].map(node => node.textContent).join(' '));
  const sectionOf = element => {
    const section = closest(element, 'section,article,[role="region"]');
    return clean(section ? accessibleLabel(section) || section.querySelector('h1,h2,h3,h4,[role="heading"]')?.textContent : '', 400);
  };
  const nearbyOf = element => {
    const owner = closest(element, 'label,fieldset,[role="group"],.field,.form-field,[data-field]') || parentOf(element);
    return owner && !owner.matches('form,body,html') ? plainText(owner) : '';
  };
  const consentPattern = /\b(consent|agree|agreement|certify|certification of accuracy|terms|privacy|marketing|subscribe|newsletter|attest|acknowledge|declaration|electronic signature|signature|opt in|opt out|contact you|contact me|receive updates|receive communications|receive emails|personal data|data processing|data retention|permission to)\b/i;
  const isConsent = field => consentPattern.test([field.label, field.context, field.help, ...(field.options || []).map(option => option.label)].join(' '));
  const captcha = element => /captcha|recaptcha|hcaptcha|turnstile/i.test([element.id, element.name, accessibleLabel(element), helpOf(element), closest(element, '[data-sitekey]')?.getAttribute('data-sitekey') ? 'captcha' : ''].join(' '));
  const idOf = element => {
    if (!state.ids.has(element)) state.ids.set(element, `f${++state.nextId}`);
    const id = state.ids.get(element); state.elements.set(id, element); return id;
  };
  const nativeGroup = (element, type) => [...element.getRootNode().querySelectorAll(`input[type="${type}"]`)].filter(other => {
    if (!visible(other) || other.form !== element.form) return false;
    return type === 'radio' ? Boolean(element.name) && other.name === element.name
      : Boolean(groupOf(element)) && groupOf(other) === groupOf(element);
  });
  const listboxes = element => {
    if (element.getAttribute('role') === 'listbox') return [element];
    return [...new Set([...refs(element, 'aria-controls'), ...refs(element, 'aria-owns')])].filter(node => node.getAttribute('role') === 'listbox');
  };
  const choiceNodes = element => listboxes(element).filter(visible).flatMap(list => [...list.querySelectorAll('[role="option"]')].filter(option => closest(option, '[role="listbox"]') === list && visible(option)));
  const optionFacts = option => ({ label: clean(option.getAttribute('aria-label') || option.textContent), value: (option.getAttribute('data-value') ?? option.id) || clean(option.getAttribute('aria-label') || option.textContent), disabled: disabled(option), selected: option.getAttribute('aria-selected') === 'true' || option.getAttribute('aria-checked') === 'true' });
  const clickSafe = element => {
    if (!visible(element) || disabled(element) || closest(element, 'a[href]') || element.matches('input,textarea,select') && element.type !== 'text' && element.getAttribute('role') !== 'combobox') return false;
    if (element.matches('button') && (element.type !== 'button' || /^(submit|next|continue|apply|finish|send|save and)\b/i.test(accessibleLabel(element) || element.textContent.trim()))) return false;
    if (element.matches('input[type="submit"],input[type="image"],input[type="button"],input[type="reset"]')) return false;
    return !element.querySelector('a[href],button:not([type="button"]),input[type="submit"],input[type="image"]');
  };
  const facts = element => {
    const tag = element.tagName.toLowerCase(); const role = element.getAttribute('role') || '';
    let type = tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : tag === 'input' ? element.type : 'custom';
    if (['combobox', 'listbox'].includes(role) && tag !== 'select') type = role;
    let label = accessibleLabel(element); const help = helpOf(element); const section = sectionOf(element);
    const context = clean([groupLabel(element), help, section].filter(Boolean).join(' '));
    let options; let multiple = Boolean(element.multiple); let optionsObserved = false;
    let members = [];
    if (type === 'radio' || type === 'checkbox') {
      members = nativeGroup(element, type);
      if (type === 'radio' && !element.name) type = 'custom';
      else if (type === 'radio' || members.length >= 2) {
        type = type === 'checkbox' ? 'checkbox-group' : 'radio'; multiple = type === 'checkbox-group';
        options = members.map(option => ({ label: accessibleLabel(option), value: option.value, disabled: disabled(option), selected: option.checked }));
        label = groupLabel(element) || element.getAttribute('aria-label') || ''; optionsObserved = true;
      }
    }
    if (type === 'select') {
      options = [...element.options].map(option => ({ label: clean(option.textContent), value: option.value, disabled: option.disabled || Boolean(option.closest('optgroup[disabled]')), selected: option.selected })); optionsObserved = true;
    }
    if (type === 'combobox' || type === 'listbox') {
      multiple = role === 'listbox' ? element.getAttribute('aria-multiselectable') === 'true'
        : element.getAttribute('aria-multiselectable') === 'true' || listboxes(element).some(list => list.getAttribute('aria-multiselectable') === 'true');
      const live = choiceNodes(element);
      if (live.length) {
        options = live.slice(0, 300).map(optionFacts); optionsObserved = true;
        state.observed.set(element, { options, multiple });
      } else {
        const observed = state.observed.get(element); options = observed?.options; optionsObserved = Boolean(observed); multiple ||= Boolean(observed?.multiple);
      }
    }
    const canInspect = type === 'combobox' && clickSafe(element) && !element.readOnly && (element.getAttribute('aria-haspopup') === 'listbox' || Boolean(element.getAttribute('aria-controls') || element.getAttribute('aria-owns')));
    const isDisabled = members.length && ['radio', 'checkbox-group'].includes(type) ? members.every(disabled) : disabled(element);
    let manualReason = '';
    if (captcha(element)) manualReason = 'Verification control. Complete this yourself on the page.';
    else if (isDisabled || element.readOnly || element.getAttribute('aria-readonly') === 'true') manualReason = 'This control is disabled or read-only.';
    else if (type === 'custom' || type === 'checkbox' || !['text', 'email', 'tel', 'url', 'search', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox-group', 'combobox', 'listbox', 'file'].includes(type)) manualReason = 'This control has no supported fill method. Copy the answer and complete it on the page.';
    else if (['combobox', 'listbox'].includes(type) && (!optionsObserved || !options?.length)) manualReason = canInspect ? 'Inspect this dropdown to read its actual choices before preparing an answer.' : 'No associated choice list was observed. Copy the answer and complete it on the page.';
    else if (['combobox', 'listbox'].includes(type) && (type === 'combobox' && !canInspect || choiceNodes(element).some(option => !disabled(option) && !clickSafe(option)))) manualReason = 'This choice control cannot be operated safely. Copy the answer and choose it on the page.';
    const filled = ['radio', 'checkbox-group'].includes(type) ? members.some(option => option.checked)
      : type === 'checkbox' ? element.checked : type === 'file' ? Boolean(element.files?.length)
      : type === 'select' && multiple ? [...element.selectedOptions].some(option => option.value !== '')
      : ['combobox', 'listbox'].includes(type) ? Boolean(options?.some(option => option.selected) || element.value?.trim() || element.getAttribute('aria-valuetext'))
      : Boolean(element.value?.trim() || element.isContentEditable && element.textContent.trim());
    const field = { id: idOf(element), label, context, help, section, nearbyText: nearbyOf(element), type, role, multiple,
      name: element.name || element.getAttribute('name') || '', placeholder: element.getAttribute('placeholder') || '',
      required: Boolean(element.required || element.getAttribute('aria-required') === 'true' || members.some(option => option.required)),
      options, optionsObserved, filled, unsupported: Boolean(manualReason), manualReason, canInspect: canInspect && !manualReason.startsWith('Verification'),
      disabled: Boolean(isDisabled), readOnly: Boolean(element.readOnly || element.getAttribute('aria-readonly') === 'true'),
      autocomplete: element.autocomplete || '', accept: element.accept || '', maxLength: element.maxLength > -1 ? element.maxLength : null,
      min: element.getAttribute('min') || '', max: element.getAttribute('max') || '', pattern: element.getAttribute('pattern') || '',
      shadow: element.getRootNode() !== document };
    if (isConsent(field)) { field.unsupported = true; field.canInspect = false; field.manualReason = 'Read and choose consent or declarations directly on the page.'; }
    field.signature = JSON.stringify([label, context, help, section, field.nearbyText, type, role, multiple, field.required,
      options?.map(({ label: optionLabel, value, disabled: optionDisabled }) => ({ label: optionLabel, value, disabled: optionDisabled })),
      field.autocomplete, field.unsupported, field.manualReason, field.accept, field.name, field.placeholder, field.maxLength, field.min, field.max, field.pattern]);
    return field;
  };
  const scan = () => {
    const fields = []; const grouped = new Set();
    for (const element of all('input,textarea,select,[role="combobox"],[role="listbox"],[role="textbox"],[role="checkbox"],[role="radio"],[role="spinbutton"],[role="slider"],[contenteditable="true"]')) {
      if (!visible(element) || element.matches('input[type="hidden"],input[type="password"],input[type="submit"],input[type="reset"],input[type="button"],input[type="image"]') || grouped.has(element)) continue;
      if (element.getAttribute('role') === 'listbox' && all('[role="combobox"]').some(combo => listboxes(combo).includes(element))) continue;
      if (element.type === 'radio' && element.name || element.type === 'checkbox' && nativeGroup(element, 'checkbox').length >= 2) nativeGroup(element, element.type).forEach(item => grouped.add(item));
      fields.push(facts(element)); if (fields.length >= 200) break;
    }
    return { url: location.href, title: document.title.slice(0, 200), token: state.token, fields,
      frameCount: all('iframe,frame').length, shadowCount: roots().length - 1,
      manualHints: ['Embedded frames and closed shadow roots are not inspected.', 'Complete CAPTCHA, consent, navigation and submission directly on the page.'] };
  };
  if (request.action === 'scan') return scan();
  if (!['fill', 'inspect'].includes(request.action)) return { error: 'Unsupported action.' };
  if (request.token !== state.token || request.url !== location.href) return { error: 'Page changed. Scan and review it again.' };
  const guard = () => { if (!allowed() || request.token !== state.token || location.href !== request.url) throw new Error('Page changed. Scan and review it again.'); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 50));
  const openChoices = async element => {
    guard();
    if (!choiceNodes(element).length && element.getAttribute('role') === 'combobox') {
      if (!clickSafe(element)) throw new Error('This dropdown cannot be opened safely. Choose the answer manually.');
      element.click();
    }
    for (let i = 0; i < 8; i++) { guard(); if (choiceNodes(element).length) return; await pause(); }
    guard(); throw new Error('No accessible options appeared. Open the dropdown yourself, scan again, or copy the answer.');
  };
  const emitChange = element => {
    guard(); element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    guard(); element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  };
  const matchChoices = (field, action) => {
    const labels = field.multiple ? action.value : [action.value];
    const values = field.multiple ? action.optionValues : [action.optionValue];
    if (!Array.isArray(labels) || !Array.isArray(values) || !labels.length || labels.length !== values.length || new Set(labels).size !== labels.length || labels.some(label => typeof label !== 'string')) throw new Error('Choose one or more exact observed option labels.');
    return labels.map((label, index) => {
      const matches = (field.options || []).filter(option => !option.disabled && option.label === label && option.value === values[index]);
      if (matches.length !== 1 || (field.options || []).filter(option => !option.disabled && option.label === label).length !== 1 || (field.options || []).filter(option => option.value === values[index]).length !== 1) throw new Error('Option no longer matches exactly.');
      return matches[0];
    });
  };
  return (async () => {
    const results = [];
    // Suppress HTML submit events while a site's control handlers run. Sites may still autosave.
    const blockSubmit = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    document.addEventListener('submit', blockSubmit, true);
    try {
      for (const action of (Array.isArray(request.actions) ? request.actions : []).slice(0, request.action === 'inspect' ? 12 : 200)) {
        try {
          guard(); const element = state.elements.get(action.id);
          if (!element || !visible(element)) throw new Error('Control changed or disappeared.');
          let field = facts(element);
          if (field.signature !== action.signature || field.filled || isConsent(field) || captcha(element)) throw new Error('Control changed, already contains an answer, or requires manual action.');
          if (request.action === 'inspect') {
            if (!field.canInspect || field.disabled || field.readOnly) throw new Error(field.manualReason || 'This field has no safely inspectable dropdown.');
            await openChoices(element); guard(); field = facts(element);
            results.push({ id: action.id, ok: field.optionsObserved, reason: field.optionsObserved ? 'Read the available choices. Review the refreshed answers.' : field.manualReason });
            continue;
          }
          if (field.unsupported) throw new Error(field.manualReason || 'Unsupported control. Copy the answer and complete it manually.');
          let changed = element; let chosen;
          if (['select', 'radio', 'checkbox-group', 'combobox', 'listbox'].includes(field.type)) {
            chosen = matchChoices(field, action);
            if (['combobox', 'listbox'].includes(field.type)) {
              await openChoices(element); guard(); const fresh = facts(element);
              if (fresh.signature !== action.signature || fresh.filled) throw new Error('Choices changed. Scan and review this dropdown again.');
              chosen = matchChoices(fresh, action);
              for (const option of chosen) {
                await openChoices(element); guard();
                const node = choiceNodes(element).find(candidate => optionFacts(candidate).value === option.value && optionFacts(candidate).label === option.label);
                if (!node || !clickSafe(node) || disabled(node)) throw new Error('The selected option changed or cannot be clicked safely.');
                node.click(); await pause(); guard();
              }
            } else if (field.type === 'select' && field.multiple) {
              const selected = new Set(chosen.map(option => option.value));
              for (const option of element.options) Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'selected').set.call(option, selected.has(option.value));
              emitChange(element);
            } else if (field.type === 'select') {
              Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(element, chosen[0].value); emitChange(element);
            } else {
              const group = nativeGroup(element, field.type === 'radio' ? 'radio' : 'checkbox');
              for (const option of chosen) {
                changed = group.find(candidate => candidate.value === option.value && accessibleLabel(candidate) === option.label);
                if (!changed || !visible(changed) || disabled(changed)) throw new Error('Option changed or is disabled.');
                guard(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set.call(changed, true); emitChange(changed);
              }
            }
          } else if (field.type === 'file') {
            const fileLabel = field.label.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();
            if (!action.file || !/^(upload |attach |your )?(resume|cv|curriculum vitae|resume cv|cv resume)( file| upload| attachment)?$/i.test(fileLabel)) throw new Error('This is not an identified resume control.');
            const accepted = field.accept.toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
            const extension = '.' + action.file.name.split('.').at(-1).toLowerCase();
            if (accepted.length && !accepted.some(value => value === extension || value === action.file.type || value === '*/*' || value === action.file.type.split('/')[0] + '/*')) throw new Error('The selected resume format is not accepted by this control. Upload the required format manually.');
            const bytes = Uint8Array.from(atob(action.file.base64), char => char.charCodeAt(0));
            if (bytes.length > 3 * 1024 * 1024) throw new Error('Resume exceeds 3 MB.');
            const transfer = new DataTransfer(); transfer.items.add(new File([bytes], action.file.name, { type: action.file.type }));
            element.files = transfer.files; emitChange(element);
          } else {
            if (typeof action.value !== 'string' || action.value.length > 20000) throw new Error('Enter a text answer within the supported length.');
            if (element.maxLength > -1 && action.value.length > element.maxLength) throw new Error('Answer exceeds the field length limit.');
            const prototype = field.type === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, action.value);
            if (element.value !== action.value) throw new Error('Browser rejected the value format.');
            emitChange(element);
          }
          // Let controlled widgets reconcile before reporting success.
          await pause(); guard();
          let retained = Boolean(element.isConnected);
          if (field.type === 'file') retained &&= element.files?.[0]?.name === action.file.name;
          else if (field.type === 'select') retained &&= JSON.stringify([...element.selectedOptions].map(option => option.value).sort()) === JSON.stringify(chosen.map(option => option.value).sort());
          else if (['radio', 'checkbox-group'].includes(field.type)) retained &&= JSON.stringify(nativeGroup(element, field.type === 'radio' ? 'radio' : 'checkbox').filter(option => option.checked).map(option => option.value).sort()) === JSON.stringify(chosen.map(option => option.value).sort());
          else if (['combobox', 'listbox'].includes(field.type)) {
            const listOptions = listboxes(element).flatMap(list => [...list.querySelectorAll('[role="option"]')]);
            const selected = listOptions.filter(option => option.getAttribute('aria-selected') === 'true' || option.getAttribute('aria-checked') === 'true').map(option => clean(option.getAttribute('aria-label') || option.textContent));
            const declaredValue = clean(element.value || element.getAttribute('aria-valuetext'));
            retained &&= JSON.stringify(selected.sort()) === JSON.stringify(chosen.map(option => option.label).sort()) || !field.multiple && chosen.length === 1 && declaredValue === chosen[0].label;
            if (retained) state.observed.set(element, { multiple: field.multiple, options: field.options.map(option => ({ ...option, selected: chosen.some(choice => choice.value === option.value) })) });
          } else retained &&= element.value === action.value;
          results.push({ id: action.id, ok: retained, reason: retained ? 'Filled. Review on the page.' : 'The site did not retain a verifiable answer. Copy the answer and complete it manually.' });
        } catch (error) {
          results.push({ id: action.id, ok: false, reason: error.message });
          if (!allowed() || location.href !== request.url) break;
        }
      }
    } finally { document.removeEventListener('submit', blockSubmit, true); }
    if (request.action === 'inspect') return allowed() && location.href === request.url ? { results, snapshot: scan() } : { results, error: 'Page changed. Scan and review it again.' };
    return { results };
  })();
}
