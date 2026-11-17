// Synthetic UI preview only. Never included in the distributable package.
const field = (id, label, type = 'text', extras = {}) => ({ id, label, type, context: '', signature: id, filled: false, options: undefined, ...extras });
const snapshot = { url: 'https://careers.example.com/application/123', title: 'Platform Engineer | Example Company', token: 'preview-only', documentId: 'preview-only', frameCount: 0, shadowCount: 0,
  fields: [field('f1', 'First name'), field('f2', 'Last name'), field('f3', 'Email address', 'email'), field('f4', 'Country', 'select', { options: [{ label: 'Choose', value: '' }, { label: 'Ireland', value: 'IE' }] }),
    field('f5', 'Expected annual salary (EUR)', 'text', { required: true }), field('f6', 'What would you bring to this platform team?', 'textarea', { help: 'Tell us about relevant delivery experience.' }),
    field('f7', 'I agree to the privacy policy', 'checkbox', { required: true }),
    field('f8', 'Which tools have you used in production?', 'select', { multiple: true, options: [{ label: 'Kubernetes', value: 'k8s' }, { label: 'Terraform', value: 'tf' }, { label: 'Ansible', value: 'ansible' }] }),
    field('f9', 'Describe a reliability improvement', 'custom', { unsupported: true, manualReason: 'This rich-text editor needs manual entry.' })] };
const store = {
  companion: { profile: { firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', country: 'Ireland' }, answers: [],
    resume: { name: 'Synthetic preview resume.txt', size: 170, type: 'text/plain', base64: '', reviewed: true, text: 'Alex Example\nPlatform engineer. Built Kubernetes delivery workflows with Terraform. Introduced service health checks and documented incident recovery.' },
    context: 'I enjoy making delivery workflows easier for product teams to use.' },
  applicationAssistantConnection: { token: 'synthetic-preview-token-not-a-credential' },
};
globalThis.chrome = { runtime: { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', getURL: path => '/' + path, async sendMessage(message) {
  if (message.action === 'scan') return structuredClone(snapshot);
  if (message.action === 'connection-status') return { ok: true, paired: true, provider: 'Synthetic AI', model: 'Preview only' };
  if (message.action === 'validate-context') return { ok: true };
  if (message.action === 'navigation-status') return { ok: true, guardActive: false };
  if (message.action === 'next-step') return { ok: false, advanced: false, guardActive: false, reason: 'Preview: the final submission remains manual.' };
  if (message.action === 'resume-manual') return { ok: true, guardActive: false };
  if (message.action === 'fill') {
    const results = message.request.actions.map(action => { const found = snapshot.fields.find(item => item.id === action.id); found.value = action.value; found.filled = true; return { id: action.id, ok: true }; });
    return { results };
  }
  return { error: 'This control is not included in the synthetic preview.' };
} }, storage: { local: { async get(key) { return { [key]: structuredClone(store[key]) }; }, async set(value) { Object.assign(store, structuredClone(value)); } } } };
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (url, options) => {
  if (url !== 'http://127.0.0.1:3011/api/application-assistant') return nativeFetch(url, options);
  const source = { id: 'resume:0', kind: 'resume', label: 'Reviewed resume', quote: 'Built Kubernetes delivery workflows with Terraform.' };
  const drafts = [
    { id: 'f1', status: 'proposed', value: 'Alex', confidence: 'high', reason: 'Matches your reviewed first name.', sources: [{ id: 'profile:firstName', kind: 'profile', label: 'Reviewed profile', quote: 'Alex' }] },
    { id: 'f5', status: 'question', confidence: 'low', reason: 'No explicit salary answer is saved. What annual salary would you like to enter, in EUR?', sources: [] },
    { id: 'f6', status: 'copy', value: 'I bring experience building Kubernetes delivery workflows with Terraform. I enjoy making delivery easier for product teams and would bring that practical focus to the platform team.', confidence: 'medium', reason: 'Draft wording based on your reviewed experience and notes. Check that it reflects your voice.', sources: [source] },
    { id: 'f8', status: 'proposed', value: ['Kubernetes', 'Terraform'], confidence: 'high', reason: 'Both choices are explicitly supported by your resume.', sources: [source] },
    { id: 'f9', status: 'copy', value: 'I introduced service health checks and documented incident recovery.', confidence: 'high', reason: 'The editor cannot be filled directly. Review and copy this supported answer.', sources: [{ id: 'resume:1', kind: 'resume', label: 'Reviewed resume', quote: 'Introduced service health checks and documented incident recovery.' }] },
  ];
  await new Promise(resolve => setTimeout(resolve, 350));
  return new Response(JSON.stringify({ ok: true, plan: { provider: 'Synthetic AI', model: 'Preview only', fields: drafts } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
await import('/src/panel.mjs');
document.querySelector('#scan').click();
