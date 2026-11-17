// Serialized by chrome.scripting in ISOLATED. Keep all helpers inside the function.
// The background must install its MAIN-world submission/network guard before 'next'.
// This intentionally supports only explicit, client-side, ARIA-linked form steppers.
export async function nextStepTask(request) {
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const failure = reason => ({ ok: false, clicked: false, advanced: false, reason, blockers: [reason], url: location.href });
  const allowedPage = () => {
    const host = location.hostname.toLowerCase().replace(/\.+$/, '');
    return window.top === window && ['http:', 'https:'].includes(location.protocol)
      && !location.username && !location.password && host !== 'linkedin.com' && !host.endsWith('.linkedin.com');
  };
  if (!allowedPage()) return failure('This page or frame is excluded.');
  const actions = Object.freeze(['inspect-next', 'next']);
  if (!request || typeof request !== 'object' || Array.isArray(request) || !actions.includes(request.action)) return failure('Unsupported Next action.');
  const allowedKeys = request.action === 'inspect-next' ? ['action', 'url'] : ['action', 'url', 'token', 'candidate'];
  if (Object.keys(request).some(key => !allowedKeys.includes(key)) || typeof request.url !== 'string') return failure('Unsupported Next request schema.');
  if (request.url !== location.href) return failure('Page changed. Inspect this step again.');
  try {
    if (navigator.serviceWorker?.controller) return failure('This page uses an active service worker. Continue this step manually.');
  } catch { return failure('Service worker state could not be checked. Continue this step manually.'); }
  const key = '__applyCompanionNext_v1';
  if (!globalThis[key] || globalThis[key].document !== document) globalThis[key] = {
    document, token: crypto.randomUUID(), ids: new WeakMap(), serial: 0, observations: new Map(), consumed: new Set(), busy: false,
  };
  const state = globalThis[key];
  const idOf = node => { if (!state.ids.has(node)) state.ids.set(node, `n${++state.serial}`); return state.ids.get(node); };
  const visible = element => {
    if (!element?.isConnected) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || node.hasAttribute('inert') || node.getAttribute('aria-hidden') === 'true'
        || style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) || style.opacity === '0') return false;
    }
    return element.getClientRects().length > 0;
  };
  const disabled = element => Boolean(element.disabled || element.matches(':disabled') || element.closest('[aria-disabled="true"]'));
  const reference = (element, attribute) => (element.getAttribute(attribute) || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)).filter(Boolean);
  const labelOf = element => clean(reference(element, 'aria-labelledby').map(node => node.textContent).join(' ')
    || element.getAttribute('aria-label') || (element.matches('input') ? element.value : element.textContent));
  const renderedText = element => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); const parts = []; let node;
    while ((node = walker.nextNode())) if (node.parentElement && !node.parentElement.closest('script,style') && visible(node.parentElement)) parts.push(node.textContent);
    return clean(parts.join(' '));
  };
  const normal = text => clean(text).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
  const finalPattern = /\b(submit|submission|apply|send|finish|complete|confirm|confirmation|finalize|finalise|purchase|payment|checkout)\b/i;
  const nextLabel = text => /^(next|next step|continue)$/i.test(clean(text));
  const controlSelector = 'button,input[type="button"],input[type="submit"],input[type="image"],a,[role="button"]';
  const candidates = () => [...document.querySelectorAll(controlSelector)].filter(element => nextLabel(labelOf(element)) || nextLabel(element.matches('input') ? element.value : renderedText(element)));
  const stepperOf = form => {
    const currents = [...form.querySelectorAll('[aria-current="step"],[role="tab"][aria-selected="true"]')].filter(visible);
    if (currents.length !== 1) return { reason: 'A unique current step was not identified.' };
    const current = currents[0];
    const stepper = current.closest('[role="tablist"],ol,[role="list"]');
    if (!stepper || !form.contains(stepper) || !visible(stepper)) return { reason: 'This form has no supported explicit stepper.' };
    const tabbed = stepper.getAttribute('role') === 'tablist';
    const entries = [...stepper.querySelectorAll(tabbed ? '[role="tab"]' : 'li,[role="listitem"]')].filter(node => node.closest('[role="tablist"],ol,[role="list"]') === stepper);
    if (entries.length < 2 || entries.length > 30 || !entries.includes(current) || entries.some(node => !visible(node))) return { reason: 'The form step sequence is incomplete or ambiguous.' };
    const panels = entries.map(node => reference(node, 'aria-controls'));
    if (panels.some(nodes => nodes.length !== 1 || !form.contains(nodes[0])) || new Set(panels.map(nodes => nodes[0])).size !== entries.length) return { reason: 'Each step must identify a distinct panel in this form.' };
    if (panels.some(([panel]) => entries.some(entry => panel.contains(entry)))) return { reason: 'The form step targets are ambiguous.' };
    const index = entries.indexOf(current); const currentPanel = panels[index][0];
    if (!visible(currentPanel) || panels.some(([panel], i) => i !== index && visible(panel))) return { reason: 'The current form panel is ambiguous.' };
    const sequence = JSON.stringify(entries.map((node, i) => [idOf(node), labelOf(node), idOf(panels[i][0]), node.getAttribute('aria-controls')]));
    return { form, stepper, entries, panels: panels.map(nodes => nodes[0]), currentPanel, index, total: entries.length, sequence,
      fingerprint: JSON.stringify([idOf(form), idOf(stepper), sequence, index]),
      metadata: { index: index + 1, total: entries.length, label: labelOf(current), nextLabel: labelOf(entries[index + 1] || current) } };
  };
  const validation = (form, step) => {
    const blockers = []; const add = message => { if (!blockers.includes(message)) blockers.push(message); };
    if ([...form.querySelectorAll('iframe,frame')].some(visible)) add('Embedded form fields require manual completion.');
    const applicable = element => visible(element) || step.currentPanel.contains(element);
    for (const element of [...form.elements]) {
      if (!applicable(element) || disabled(element) || element.matches('button,fieldset,output,input[type="hidden"],input[type="submit"],input[type="reset"],input[type="button"]')) continue;
      const fieldLabel = clean(element.getAttribute('aria-label') || [...(element.labels || [])].map(node => node.textContent).join(' ') || element.name || element.id || 'Form field').slice(0, 120);
      const inferredRequired = element.getAttribute('aria-required') === 'true' || /\brequired\b|\*/i.test(fieldLabel);
      const empty = element.type === 'checkbox' ? !element.checked : element.type === 'radio'
        ? ![...form.elements].some(other => other.type === 'radio' && other.name === element.name && other.checked)
        : element.type === 'file' ? !element.files?.length : !clean(element.value);
      if (element.validity && !element.validity.valid || inferredRequired && empty) add(`${fieldLabel}: complete or correct this field.`);
    }
    for (const element of [...form.querySelectorAll('[aria-required="true"]')].filter(visible)) {
      if (element.matches('input,select,textarea') || disabled(element)) continue;
      const role = element.getAttribute('role'); const name = clean(element.getAttribute('aria-label') || reference(element, 'aria-labelledby').map(node => node.textContent).join(' ') || element.id || 'Required field').slice(0, 120);
      let complete = false; let supported = true;
      if (role === 'checkbox') complete = element.getAttribute('aria-checked') === 'true';
      else if (role === 'radiogroup') complete = Boolean(element.querySelector('[role="radio"][aria-checked="true"]'));
      else if (['listbox', 'combobox'].includes(role)) {
        const lists = role === 'listbox' ? [element] : reference(element, 'aria-controls').filter(node => node.getAttribute('role') === 'listbox');
        complete = lists.some(node => [...node.querySelectorAll('[role="option"][aria-selected="true"]')].some(option => !disabled(option) && clean(option.getAttribute('data-value') || option.textContent)))
          || Boolean(clean(element.getAttribute('aria-valuetext')) && !/^(select|choose|please select|none)(\b|$)/i.test(clean(element.getAttribute('aria-valuetext'))));
      } else if (role === 'textbox' && element.getAttribute('contenteditable') === 'true') complete = Boolean(clean(element.textContent));
      else supported = false;
      if (!supported) add(`${name}: this required control needs manual verification.`);
      else if (!complete) add(`${name}: complete this required field.`);
    }
    for (const error of [...form.querySelectorAll('[aria-invalid="true"],[role="alert"],.error,.field-error,.validation-error,[data-error]')].filter(visible)) {
      if (error.getAttribute('aria-invalid') === 'true' || renderedText(error)) add('The form reports a validation error. Correct it before continuing.');
    }
    return blockers;
  };
  const inspect = (record = false) => {
    const base = { ok: false, url: location.href, token: state.token, candidate: null, blockers: [] };
    const stop = (reason, extras = {}) => ({ ...base, reason, ...extras });
    const matching = candidates();
    const found = matching.filter(element => visible(element) && !disabled(element));
    if (matching.length && !found.length) return stop('The Next control is hidden or disabled.');
    if (found.length !== 1) return stop(found.length ? 'More than one Next control was found.' : 'No supported intermediate Next control was found.');
    const element = found[0];
    if (!visible(element) || disabled(element)) return stop('The Next control is hidden or disabled.');
    if (!element.matches('button[type="button"],input[type="button"]') || element.type !== 'button') return stop('Next must be an explicit non-submit button.');
    const visibleLabel = element.matches('input') ? clean(element.value) : renderedText(element);
    if (!nextLabel(labelOf(element)) || !nextLabel(visibleLabel)) return stop('The visible and accessible Next labels must both be unambiguous.');
    if (element.closest('a[href]') || element.querySelector('a,button,input') || element.hasAttribute('formaction') || element.hasAttribute('formmethod') || element.hasAttribute('formtarget')) return stop('This Next control has unsupported navigation or submission behavior.');
    const form = element.form;
    if (!form || !form.contains(element) || !visible(form)) return stop('Next must belong to a visible native form.');
    const step = stepperOf(form);
    if (step.reason) return stop(step.reason);
    const extras = { step: step.metadata };
    if (step.index >= step.total - 1) return stop('This is the final step. Submission stays manual.', extras);
    if (!step.currentPanel.contains(element)) return stop('Next must be inside the identified current step panel.', extras);
    const markerText = normal([labelOf(element), visibleLabel, element.id, element.name, element.title,
      element.getAttribute('data-action'), element.getAttribute('data-testid'), element.getAttribute('aria-description'),
      reference(element, 'aria-describedby').map(node => node.textContent).join(' '),
      renderedText(step.currentPanel)].join(' '));
    const identityMarkers = [element.id, element.name, element.getAttribute('data-action'), element.getAttribute('data-testid'), element.getAttribute('onclick')].join(' ');
    if (finalPattern.test(markerText) || /submit|apply|send|finish|complete|confirm|finali[sz]e|purchase|payment|checkout/i.test(identityMarkers)) return stop('This step contains final submission or confirmation language. Complete it manually.', extras);
    const blockers = validation(form, step);
    if (blockers.length) return stop('Complete the required fields and resolve validation errors before Next.', { ...extras, blockers });
    const signature = JSON.stringify([idOf(element), element.tagName, element.type, labelOf(element), visibleLabel, element.id, element.name,
      element.getAttribute('title'), element.getAttribute('aria-description'), element.getAttribute('aria-describedby'), element.getAttribute('data-action'), element.getAttribute('data-testid'),
      element.getAttribute('onclick'), form.id, form.getAttribute('action'), form.getAttribute('method'), markerText, step.fingerprint]);
    const candidate = { id: idOf(element), signature, stepperFingerprint: step.fingerprint };
    if (state.consumed.has(signature)) return stop('This Next action was already attempted. Continue manually or inspect a changed step.', extras);
    if (record) state.observations.set(candidate.id, { element, signature, fingerprint: step.fingerprint, step, url: location.href });
    return { ...base, ok: true, candidate, step: step.metadata };
  };
  if (request.action === 'inspect-next') return inspect(true);
  if (state.busy) return failure('Another Next action is already in progress.');
  if (request.token !== state.token) return failure('Document changed. Inspect this step again.');
  const candidate = request.candidate;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || Object.keys(candidate).length !== 3
    || Object.keys(candidate).some(key => !['id', 'signature', 'stepperFingerprint'].includes(key))
    || ['id', 'signature', 'stepperFingerprint'].some(key => typeof candidate[key] !== 'string')) return failure('Unsupported Next candidate schema.');
  const observed = state.observations.get(candidate.id);
  if (!observed || observed.signature !== candidate.signature || observed.fingerprint !== candidate.stepperFingerprint || observed.url !== request.url) return failure('Next was not observed on this document. Inspect this step again.');
  const current = inspect(false);
  if (!current.ok) return { ...current, clicked: false, advanced: false };
  if (current.candidate.signature !== candidate.signature || current.candidate.stepperFingerprint !== candidate.stepperFingerprint) return failure('Next or the step sequence changed. Inspect this step again.');
  state.busy = true; state.consumed.add(candidate.signature); state.observations.delete(candidate.id);
  let clicked = false; let submissionAttempt = false;
  const stopSubmit = event => { submissionAttempt = true; event.preventDefault(); event.stopImmediatePropagation(); };
  window.addEventListener('submit', stopSubmit, true);
  try {
    if (!allowedPage() || request.url !== location.href || state.document !== document || !observed.element.isConnected) return failure('Page changed before Next. Inspect again.');
    clicked = true;
    HTMLElement.prototype.click.call(observed.element);
    for (let attempt = 0; attempt < 24; attempt++) {
      if (!allowedPage() || location.href !== request.url || state.document !== document) return { ...failure('Page changed during Next. Automatic progression stopped.'), clicked };
      if (submissionAttempt) return { ...failure('A submission attempt was blocked. Automatic progression stopped.'), clicked };
      const after = stepperOf(observed.step.form);
      if (!after.reason && after.sequence === observed.step.sequence && after.index === observed.step.index + 1) {
        // One exact successor and stable panel linkage are required before reporting progress.
        await new Promise(resolve => setTimeout(resolve, 80));
        const settled = stepperOf(observed.step.form);
        if (submissionAttempt) return { ...failure('A submission attempt was blocked. Automatic progression stopped.'), clicked };
        if (!allowedPage() || location.href !== request.url || state.document !== document || settled.reason || settled.sequence !== after.sequence || settled.index !== after.index) return { ...failure('The next step did not remain stable. Automatic progression stopped.'), clicked };
        return { ok: true, clicked, advanced: true, url: location.href, token: state.token, step: settled.metadata, inspection: inspect(true) };
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return { ...failure('Next did not expose a verified successor step. Automatic progression stopped.'), clicked, token: state.token, inspection: inspect(false) };
  } catch {
    return { ...failure('Next could not be verified. Automatic progression stopped.'), clicked };
  } finally {
    window.removeEventListener('submit', stopSubmit, true); state.busy = false;
  }
}
