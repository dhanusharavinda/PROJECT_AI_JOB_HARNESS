import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateCompanion, activeRole, effectiveState, addRole, deleteRole, rememberApprovedAnswer, createBackup, importBackup } from '../src/profiles.mjs';
import { buildAssistantRequest } from '../src/agent-client.mjs';
import { buildPlan, questionKey } from '../src/core.mjs';

const field = { id: 'q1', signature: 'q1', label: 'Describe a project', context: 'Relevant project experience', type: 'textarea', required: true };
const snapshot = { url: 'https://jobs.example.test/apply', fields: [field] };
const origin = 'https://jobs.example.test';

test('migration retains all legacy scopes, exact sensitive values, shared notes and resume without inventing role facts', () => {
  const salary = { label: 'Expected salary', type: 'text', context: 'Annual in EUR' };
  const legacy = { profile: { fullName: 'Synthetic Candidate' }, context: 'A shared note', resume: { name: 'base.pdf', base64: 'original-bytes', text: 'Original resume', reviewed: true }, answers: [{ id: 'saved', key: questionKey(salary), label: salary.label, type: salary.type, scope: origin, value: '65000', reviewed: true }, { id: 'all', key: questionKey(field), label: field.label, type: field.type, scope: '*', value: 'I built a test project.', reviewed: true }] };
  const state = migrateCompanion(legacy);
  assert.deepEqual(state.resume, legacy.resume); assert.deepEqual(state.profile, legacy.profile); assert.equal(state.context, legacy.context);
  assert.deepEqual(state.answers.map(item => [item.scope, item.value, item.roleId]), [[origin, '65000', '*'], ['*', 'I built a test project.', '*']]);
  assert.deepEqual(state.roleProfiles.map(role => role.name), ['AI Engineer', 'Data Engineer']);
  assert.ok(state.roleProfiles.every(role => !role.context && !role.projects && !role.resume && Object.keys(role.profile).length === 0));
  assert.deepEqual(migrateCompanion(state), state); assert.equal(state.preferences.learnApprovedAnswers, true); assert.equal(state.preferences.autoNext, true);
  assert.equal(JSON.stringify(legacy).includes('roleId'), false);
});

test('local and AI contexts include only reviewed shared or selected-role answers, with role corrections taking priority', () => {
  const state = migrateCompanion({});
  rememberApprovedAnswer(state, field, 'Shared answer', { scope: origin, roleId: '*', id: 'shared' });
  rememberApprovedAnswer(state, field, 'AI role correction', { scope: origin, roleId: 'ai-engineer', id: 'ai' });
  rememberApprovedAnswer(state, field, 'Data role only', { scope: origin, roleId: 'data-engineer', id: 'data' });
  state.answers.push({ id: 'unreviewed', key: 'another', scope: origin, roleId: 'ai-engineer', label: 'Imported claim', value: 'Not yet reviewed', reviewed: false });
  activeRole(state).context = 'Reviewed AI context'; activeRole(state).projects = 'Reviewed AI project';
  assert.equal(buildPlan(snapshot, effectiveState(state))[0].value, 'AI role correction');
  const request = buildAssistantRequest(snapshot, state);
  assert.deepEqual(request.answers.map(answer => answer.value), ['AI role correction']);
  assert.equal(request.role.name, 'AI Engineer'); assert.equal(request.role.context, 'Reviewed AI context'); assert.equal(request.role.projects, 'Reviewed AI project');
  assert.equal(JSON.stringify(request).includes('Data role only'), false); assert.equal(JSON.stringify(request).includes('Not yet reviewed'), false);
  const aiDigest = JSON.stringify(request);
  state.activeRoleId = 'data-engineer';
  assert.equal(buildPlan(snapshot, effectiveState(state))[0].value, 'Data role only');
  assert.notEqual(JSON.stringify(buildAssistantRequest(snapshot, state)), aiDigest);
});

test('role resume overrides optional base fallback and no attachment bytes reach model requests', () => {
  const state = migrateCompanion({ resume: { name: 'base.txt', text: 'Reviewed base resume', base64: 'BASE_BYTES', reviewed: true } });
  assert.equal(effectiveState(state).resume.name, 'base.txt');
  activeRole(state).resume = { name: 'ai.txt', text: 'Reviewed AI resume', base64: 'ROLE_BYTES', reviewed: true };
  assert.equal(buildAssistantRequest(snapshot, state).resume.name, 'ai.txt');
  state.activeRoleId = 'data-engineer'; activeRole(state).resumeFallback = false;
  assert.equal(effectiveState(state).resume, null); assert.equal(buildAssistantRequest(snapshot, state).resume, null);
  activeRole(state).resumeFallback = true;
  assert.equal(buildAssistantRequest(snapshot, state).resume.name, 'base.txt');
  assert.equal(JSON.stringify(buildAssistantRequest(snapshot, state)).includes('BYTES'), false);
});

test('imported shared and role facts are excluded from local filling and AI until reviewed', () => {
  const state = migrateCompanion({ profile: { firstName: 'Unreviewed shared' }, profileNeedsReview: true, context: 'Unreviewed base context' });
  Object.assign(activeRole(state), { profileNeedsReview: true, context: 'Unreviewed role context', projects: 'Unreviewed projects', profile: { firstName: 'Unreviewed role' } });
  const request = buildAssistantRequest(snapshot, state);
  assert.deepEqual(request.profile.values, {}); assert.equal(request.role.context, ''); assert.equal(request.role.projects, '');
  assert.equal(buildPlan({ ...snapshot, fields: [{ label: 'First name', type: 'text' }] }, effectiveState(state))[0].status, 'question');
  activeRole(state).profileNeedsReview = false; activeRole(state).profile.firstName = 'Reviewed role name';
  assert.equal(effectiveState(state).profile.firstName, 'Reviewed role name'); assert.equal(effectiveState(state).context, '');
});

test('approved corrections update exact role and website scope while keeping other scopes intact', () => {
  const state = migrateCompanion({});
  rememberApprovedAnswer(state, field, 'Shared all sites', { scope: '*', roleId: '*', id: 'shared' });
  rememberApprovedAnswer(state, field, 'Earlier answer', { scope: origin, id: 'first', now: '2026-11-17T01:00:00Z' });
  rememberApprovedAnswer(state, field, 'My correction', { scope: origin, id: 'second', now: '2026-11-17T02:00:00Z' });
  assert.equal(state.answers.length, 2);
  const correction = state.answers.find(answer => answer.roleId === state.activeRoleId);
  assert.equal(correction.id, 'first'); assert.equal(correction.source, 'Your correction'); assert.equal(correction.approvalCount, 2); assert.equal(correction.value, 'My correction');
  assert.equal(correction.reviewed, true); assert.equal(correction.approvedAt, '2026-11-17T02:00:00Z');
  assert.equal(rememberApprovedAnswer(state, field, 'Once only', { scope: 'once' }), false);
  assert.equal(rememberApprovedAnswer(state, { ...field, label: 'I agree to the privacy policy', type: 'checkbox' }, 'Yes', { scope: origin }), false);
  assert.equal(rememberApprovedAnswer(state, { ...field, type: 'file', file: true }, 'resume.pdf', { scope: origin }), false);
  assert.equal(state.answers.length, 2);
});

test('sensitive answers remain exact contextual matches after learning and role changes', () => {
  const state = migrateCompanion({}); const sensitive = { ...field, label: 'Expected salary', context: 'Annual EUR' };
  rememberApprovedAnswer(state, sensitive, '65000', { scope: origin });
  assert.equal(buildPlan({ ...snapshot, fields: [sensitive] }, effectiveState(state))[0].value, '65000');
  assert.equal(buildPlan({ ...snapshot, fields: [{ ...sensitive, context: 'Monthly EUR' }] }, effectiveState(state))[0].status, 'question');
  state.activeRoleId = 'data-engineer';
  assert.equal(buildPlan({ ...snapshot, fields: [sensitive] }, effectiveState(state))[0].status, 'question');
});

test('role add, rename and deletion preserve shared and other role data', () => {
  const state = migrateCompanion({});
  addRole(state, 'Platform Engineer', 'platform'); assert.equal(activeRole(state).name, 'Platform Engineer');
  assert.throws(() => addRole(state, 'Platform Engineer'), /already exists/);
  rememberApprovedAnswer(state, field, 'Platform fact', { scope: origin });
  rememberApprovedAnswer(state, field, 'Shared fact', { scope: origin, roleId: '*' });
  activeRole(state).name = 'Senior Platform Engineer';
  deleteRole(state, 'platform'); assert.equal(state.answers.length, 1); assert.equal(state.answers[0].roleId, '*');
  assert.equal(state.roleProfiles.length, 2); assert.equal(state.activeRoleId, 'ai-engineer');
});

test('version 3 backup excludes every resume and credential while imports preserve existing resumes and role answers', () => {
  const state = migrateCompanion({ resume: { text: 'SECRET_BASE_RESUME', base64: 'SECRET_BASE_FILE' }, pairingToken: 'SECRET_TOKEN', profile: { email: 'original@example.test' }, context: 'Shared context' });
  activeRole(state).resume = { text: 'SECRET_ROLE_RESUME', base64: 'SECRET_ROLE_FILE' };
  activeRole(state).context = 'Reviewed role notes';
  rememberApprovedAnswer(state, field, ['Reviewed choice'], { scope: origin });
  const backup = createBackup(state); assert.equal(backup.version, 3); assert.equal(JSON.stringify(backup).includes('SECRET'), false);
  let sequence = 0; const imported = importBackup(state, backup, () => `import-${++sequence}`);
  assert.deepEqual(imported.resume, state.resume); assert.deepEqual(imported.roleProfiles[0].resume, state.roleProfiles[0].resume);
  assert.equal(imported.roleProfiles.length, 4); assert.equal(imported.answers.length, 2);
  assert.deepEqual(imported.answers[0], state.answers[0]); assert.equal(imported.answers[1].reviewed, false);
  assert.notEqual(imported.answers[1].roleId, state.activeRoleId); assert.equal(imported.roleProfiles[2].resumeFallback, false);
  assert.equal(imported.roleProfiles[2].profileNeedsReview, true);
  assert.equal(effectiveState(imported).answers.length, 1);
});

test('legacy backups retain exact site scopes and invalid role references fail without mutating current data', () => {
  const state = migrateCompanion({}); const before = structuredClone(state);
  const legacy = { format: 'apply-companion-backup', version: 2, profile: {}, answers: [{ key: questionKey(field), label: field.label, scope: origin, value: 'Imported old answer' }] };
  const imported = importBackup(state, legacy); assert.equal(imported.answers[0].roleId, '*'); assert.equal(imported.answers[0].scope, origin); assert.equal(imported.answers[0].reviewed, false);
  const invalid = { ...createBackup(state), answers: [{ ...legacy.answers[0], roleId: 'unknown-role' }] };
  assert.throws(() => importBackup(state, invalid), /unknown role/); assert.deepEqual(state, before);
});
