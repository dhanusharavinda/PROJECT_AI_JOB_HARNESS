// Synthetic UI preview only. Never included in the distributable package.
const field = (id, label, type = 'text', extras = {}) => ({ id, label, type, context: '', signature: id, filled: false, options: undefined, ...extras });
const snapshot = { url: 'https://careers.example.com/application/123', title: 'Platform Engineer | Example Company', token: 'preview-only', documentId: 'preview-only', frameCount: 0, shadowCount: 0,
  fields: [field('f1', 'First name'), field('f2', 'Last name'), field('f3', 'Email address', 'email'), field('f4', 'Country', 'select', { options: [{ label: 'Choose', value: '' }, { label: 'Ireland', value: 'IE' }] }),
    field('f5', 'Expected annual salary (EUR)', 'text', { required: true }), field('f6', 'Why does this role interest you?', 'textarea'), field('f7', 'I agree to the privacy policy', 'checkbox', { required: true })] };
let companion = { profile: { firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', country: 'Ireland' }, answers: [], resume: null, context: '' };
globalThis.chrome = { runtime: { getURL: path => '/' + path, async sendMessage(message) { if (message.action === 'scan') return structuredClone(snapshot); return { error: 'Preview only. Install the extension to fill the local fixture.' }; } },
  storage: { local: { async get() { return { companion }; }, async set(value) { companion = structuredClone(value.companion); } } } };
await import('/src/panel.mjs');
document.querySelector('#scan').click();
