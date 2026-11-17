// Serialized by chrome.scripting into MAIN. Keep every helper inside this function.
// Pair this with the extension's tab-scoped network rule. Cached native functions,
// other realms and pre-existing worker activity are not confined by page patches.
// No page event, message or timeout releases the guard. Runtime manual recovery
// discards the guarded document before removing its extension network rule.
// The explicit restore action exists for isolated testing, not runtime handover.
export function navigationGuard(request = {}) {
  const key = '__applyCompanionNavigationGuard_v1';
  const host = location.hostname.toLowerCase().replace(/\.+$/, '');
  const allowed = window.top === window && ['http:', 'https:'].includes(location.protocol)
    && !location.username && !location.password && host !== 'linkedin.com' && !host.endsWith('.linkedin.com');
  if (!allowed) return { installed: false, error: 'This page or frame is excluded.' };
  if (!['install', 'status', 'restore'].includes(request.action)) return { installed: false, error: 'Unknown navigation guard action.' };
  if (request.action !== 'restore' && request.url !== location.href) return { installed: false, error: 'The page changed before navigation protection could be verified.' };

  const ownDescriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  if (ownDescriptor) {
    if (typeof request.token !== 'string' || request.token.length < 16 || typeof ownDescriptor.value !== 'function'
      || ownDescriptor.configurable || ownDescriptor.writable) {
      return { installed: false, error: 'Navigation protection already exists or was changed. Resume manual control to reload the page.' };
    }
    return ownDescriptor.value(request);
  }
  if (request.action !== 'install') return { installed: false, error: 'Navigation protection is not installed in this document.' };
  try {
    if (navigator.serviceWorker?.controller) return { installed: false, error: 'This page uses an active service worker. Continue this step manually.' };
  } catch { return { installed: false, error: 'Service worker state could not be checked. Continue this step manually.' }; }

  const getDescriptor = Object.getOwnPropertyDescriptor;
  const getPrototype = Object.getPrototypeOf;
  const define = Object.defineProperty;
  const apply = Reflect.apply;
  const addEvent = EventTarget.prototype.addEventListener;
  const removeEvent = EventTarget.prototype.removeEventListener;
  const preventDefault = Event.prototype.preventDefault;
  const stopImmediatePropagation = Event.prototype.stopImmediatePropagation;
  const NativeDOMException = DOMException;
  const NativePromise = Promise;
  const token = crypto.randomUUID();
  const originalUrl = location.href;
  const counts = { submit: 0, requestSubmit: 0, submitEvent: 0, fetch: 0, xhr: 0, beacon: 0,
    webSocket: 0, webSocketSend: 0, eventSource: 0, worker: 0, workerMessage: 0,
    sharedWorker: 0, serviceWorkerMessage: 0, webTransport: 0, peerConnection: 0, dataChannelSend: 0 };
  const patches = [];
  const eventRoots = [];
  let active = false;
  let failed = '';
  const denied = name => {
    counts[name]++;
    return new NativeDOMException('Apply Companion blocked a request during automated Next. Resume manual control to continue manually.', 'SecurityError');
  };
  const block = name => function () { throw denied(name); };
  const ownerOf = (target, property) => {
    for (let current = target; current; current = getPrototype(current)) if (getDescriptor(current, property)) return current;
    return null;
  };
  const patch = (target, property, replacement, required = false) => {
    if (!target) {
      if (required) throw new Error(`Required protection is unavailable: ${property}.`);
      return;
    }
    const owner = ownerOf(target, property);
    if (!owner) {
      if (required) throw new Error(`Required protection is unavailable: ${property}.`);
      return;
    }
    if (patches.some(item => item.target === owner && item.property === property)) return;
    const original = getDescriptor(owner, property);
    if (!('value' in original) || typeof original.value !== 'function' || (!original.configurable && !original.writable)) {
      throw new Error(`Navigation protection cannot replace ${property}.`);
    }
    const guarded = { ...original, value: replacement(original.value) };
    define(owner, property, guarded);
    patches.push({ target: owner, property, original, guarded });
  };
  const submitListener = event => {
    if (!active) return;
    counts.submitEvent++;
    apply(preventDefault, event, []);
    apply(stopImmediatePropagation, event, []);
  };
  const captureRoot = root => {
    if (eventRoots.includes(root)) return;
    apply(addEvent, root, ['submit', submitListener, true]);
    eventRoots.push(root);
  };
  const tampered = () => patches.filter(item => {
    const current = getDescriptor(item.target, item.property);
    return !current || current.value !== item.guarded.value || current.get !== item.guarded.get
      || current.set !== item.guarded.set || current.writable !== item.guarded.writable
      || current.configurable !== item.guarded.configurable || current.enumerable !== item.guarded.enumerable;
  }).map(item => item.property);
  const snapshot = () => {
    const changed = active ? tampered() : [];
    return { installed: active, url: location.href, originalUrl, blockedCounts: { ...counts }, tampered: changed,
      ...(failed ? { error: failed } : changed.length ? { error: 'Page scripts changed navigation protection. Resume manual control to reload the page.' } : {}) };
  };
  const restore = () => {
    const errors = [];
    // Keep event suppression until every patched API has been restored.
    for (const item of [...patches].reverse()) {
      try { define(item.target, item.property, item.original); }
      catch { errors.push(item.property); }
    }
    if (errors.length) {
      failed = `Navigation protection could not be restored: ${errors.join(', ')}. Reload the page.`;
      return { ...snapshot(), restored: false };
    }
    for (const root of eventRoots) apply(removeEvent, root, ['submit', submitListener, true]);
    active = false;
    failed = '';
    return { ...snapshot(), restored: true };
  };
  const controller = command => {
    if (command?.token !== token) return { installed: active, error: 'Navigation protection token did not match.' };
    if (command.action === 'restore') return { ...restore(), token };
    if (!['install', 'status'].includes(command.action)) return { installed: active, error: 'Unknown navigation guard action.' };
    if (command.url !== location.href) return { ...snapshot(), error: 'The page changed. Resume manual control to reload the page.' };
    return { ...snapshot(), token };
  };

  try {
    active = true;
    captureRoot(window);
    captureRoot(document);
    const roots = [document];
    for (let i = 0; i < roots.length; i++) {
      if (roots.length > 100) throw new Error('This page has too many embedded components to protect. Continue manually.');
      for (const element of roots[i].querySelectorAll('*')) if (element.shadowRoot) {
        roots.push(element.shadowRoot);
        captureRoot(element.shadowRoot);
      }
    }
    patch(HTMLFormElement.prototype, 'submit', () => block('submit'), true);
    patch(HTMLFormElement.prototype, 'requestSubmit', () => block('requestSubmit'), true);
    patch(globalThis, 'fetch', () => function () { return NativePromise.reject(denied('fetch')); });
    patch(globalThis.XMLHttpRequest?.prototype, 'send', () => block('xhr'));
    patch(navigator, 'sendBeacon', () => function () { counts.beacon++; return false; });
    // Cover both a page's own override and the original prototype method.
    patch(globalThis.Navigator?.prototype, 'sendBeacon', () => function () { counts.beacon++; return false; });
    patch(globalThis.WebSocket?.prototype, 'send', () => block('webSocketSend'));
    patch(globalThis.Worker?.prototype, 'postMessage', () => block('workerMessage'));
    patch(globalThis.ServiceWorker?.prototype, 'postMessage', () => block('serviceWorkerMessage'));
    patch(globalThis.RTCDataChannel?.prototype, 'send', () => block('dataChannelSend'));
    for (const [property, counter] of [['WebSocket', 'webSocket'], ['EventSource', 'eventSource'], ['Worker', 'worker'],
      ['SharedWorker', 'sharedWorker'], ['WebTransport', 'webTransport'], ['RTCPeerConnection', 'peerConnection']]) {
      patch(globalThis, property, () => block(counter));
    }
    patch(Element.prototype, 'attachShadow', original => function (...args) {
      const root = apply(original, this, args);
      if (active) captureRoot(root);
      return root;
    });
    define(globalThis, key, { value: controller, writable: false, configurable: false, enumerable: false });
    return { ...snapshot(), token };
  } catch (error) {
    failed = error?.message || 'Navigation protection could not be installed. Continue manually.';
    const installationError = failed;
    const cleanup = restore();
    return { ...cleanup, installed: false, error: installationError };
  }
}
