import { PROFILE_FIELDS, questionKey, isConsent } from './core.mjs';

export const SHARED_ROLE = '*';
export const DEFAULT_PREFERENCES = { learnApprovedAnswers: true, autoNext: true };
const defaults = () => [
  { id: 'ai-engineer', name: 'AI Engineer', context: '', projects: '', profile: {}, resume: null, resumeFallback: true },
  { id: 'data-engineer', name: 'Data Engineer', context: '', projects: '', profile: {}, resume: null, resumeFallback: true },
];
const hasValue = value => Array.isArray(value) ? value.length > 0 && value.every(item => typeof item === 'string' && item.trim()) : typeof value === 'string' && Boolean(value.trim());
const clone = value => structuredClone(value);

// Keep the legacy shared profile, context and resume intact. A role name is a
// target, never evidence that the candidate holds that title or has its skills.
export function migrateCompanion(input = {}) {
  const state = { profile: {}, answers: [], context: '', resume: null, ...clone(input || {}) };
  state.roleProfiles = Array.isArray(state.roleProfiles) && state.roleProfiles.length ? state.roleProfiles.map(role => ({ context: '', projects: '', profile: {}, resume: null, resumeFallback: true, ...role })) : defaults();
  state.activeRoleId = state.roleProfiles.some(role => role.id === state.activeRoleId) ? state.activeRoleId : state.roleProfiles[0].id;
  state.answers = (state.answers || []).map(answer => ({ ...answer, roleId: answer.roleId || SHARED_ROLE, source: answer.source || 'Previously saved answer' }));
  state.preferences = { ...DEFAULT_PREFERENCES, ...state.preferences };
  state.version = 3;
  return state;
}
export function activeRole(state) { return state.roleProfiles?.find(role => role.id === state.activeRoleId) || state.roleProfiles?.[0] || null; }
export function roleContext(state) {
  const role = activeRole(state);
  return role ? { id: role.id, name: role.name, context: role.profileNeedsReview ? '' : role.context || '', projects: role.profileNeedsReview ? '' : role.projects || '', reviewed: !role.profileNeedsReview } : null;
}
export function effectiveState(state) {
  const role = activeRole(state);
  const shared = state.profileNeedsReview ? {} : state.profile || {};
  const personal = role?.profileNeedsReview ? {} : role?.profile || {};
  const seen = new Set();
  const eligible = (state.answers || []).filter(answer => answer.reviewed !== false && (!answer.roleId || answer.roleId === SHARED_ROLE || answer.roleId === role?.id));
  const answers = [...eligible.filter(answer => answer.roleId === role?.id), ...eligible.filter(answer => answer.roleId !== role?.id)].filter(answer => {
    const identity = JSON.stringify([answer.key, answer.scope]);
    if (seen.has(identity)) return false;
    seen.add(identity); return true;
  });
  return { ...state, profile: { ...shared, ...personal }, profileNeedsReview: false,
    context: state.profileNeedsReview ? '' : state.context || '',
    resume: role?.resume || (role?.resumeFallback !== false ? state.resume : null), answers };
}
export function addRole(state, name, id = crypto.randomUUID()) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new Error('Enter a role name.');
  if (state.roleProfiles.some(role => role.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) throw new Error('A role with this name already exists.');
  state.roleProfiles.push({ id, name: clean, context: '', projects: '', profile: {}, resume: null, resumeFallback: true });
  state.activeRoleId = id; return state;
}
export function deleteRole(state, id) {
  if (state.roleProfiles.length < 2) throw new Error('Keep at least one role profile.');
  state.roleProfiles = state.roleProfiles.filter(role => role.id !== id);
  state.answers = state.answers.filter(answer => answer.roleId !== id);
  if (state.activeRoleId === id) state.activeRoleId = state.roleProfiles[0].id;
  return state;
}
export function rememberApprovedAnswer(state, field, value, { scope, roleId = state.activeRoleId || SHARED_ROLE, source = 'Approved answer', now = new Date().toISOString(), id = crypto.randomUUID() } = {}) {
  if (!hasValue(value) || field.file || ['file', 'password', 'checkbox'].includes(field.type) || isConsent(field) || !field.label?.trim() || scope === 'once') return false;
  if (scope !== '*' && !/^https?:\/\/[^/]+$/.test(scope || '')) throw new Error('Choose a website scope for this answer.');
  if (roleId !== SHARED_ROLE && !state.roleProfiles.some(role => role.id === roleId)) throw new Error('Choose an existing role profile.');
  const key = questionKey(field);
  const previous = state.answers.find(answer => answer.key === key && answer.scope === scope && answer.roleId === roleId);
  const next = { id: previous?.id || id, key, label: field.label, context: field.context || '', help: field.help || '', section: field.section || '', nearbyText: field.nearbyText || '', multiple: field.multiple === true, type: field.type || '', options: clone(field.options || []), scope, roleId, value: clone(value), reviewed: true,
    source: previous && JSON.stringify(previous.value) !== JSON.stringify(value) ? 'Your correction' : source,
    approvedAt: now, updatedAt: now, createdAt: previous?.createdAt || now, approvalCount: (previous?.approvalCount || 0) + 1 };
  state.answers = state.answers.filter(answer => !(answer.key === key && answer.scope === scope && answer.roleId === roleId));
  state.answers.push(next); return true;
}

const safeProfile = profile => Object.fromEntries(Object.keys(PROFILE_FIELDS).filter(key => typeof profile?.[key] === 'string').map(key => [key, profile[key].slice(0, 2000)]));
const backupRole = role => ({ id: role.id, name: role.name, context: role.context || '', projects: role.projects || '', profile: safeProfile(role.profile), profileNeedsReview: Boolean(role.profileNeedsReview), resumeFallback: role.resumeFallback !== false });
export function createBackup(state) {
  // Whitelist fields. No resume text, files, pairing credentials or arbitrary
  // imported metadata can enter an export.
  return { format: 'apply-companion-backup', version: 3, exportedAt: new Date().toISOString(), profile: safeProfile(state.profile), profileNeedsReview: Boolean(state.profileNeedsReview), context: state.context || '', activeRoleId: state.activeRoleId,
    roleProfiles: state.roleProfiles.map(backupRole), preferences: { learnApprovedAnswers: state.preferences.learnApprovedAnswers !== false, autoNext: state.preferences.autoNext !== false },
    answers: state.answers.map(answer => Object.fromEntries(['id', 'key', 'label', 'context', 'help', 'section', 'nearbyText', 'multiple', 'type', 'options', 'scope', 'roleId', 'value', 'reviewed', 'source', 'approvedAt', 'updatedAt', 'createdAt', 'approvalCount'].filter(key => answer[key] !== undefined).map(key => [key, clone(answer[key])]))) };
}
export function importBackup(current, data, uuid = () => crypto.randomUUID()) {
  if (data?.format !== 'apply-companion-backup' || ![1, 2, 3].includes(data.version) || !Array.isArray(data.answers) || data.answers.length > 1000) throw new Error('Choose an Apply Companion backup.');
  const next = migrateCompanion(current);
  const roleMap = new Map();
  if (data.version === 3) {
    if (!Array.isArray(data.roleProfiles) || !data.roleProfiles.length || data.roleProfiles.length > 100) throw new Error('Backup contains invalid role profiles.');
    for (const item of data.roleProfiles) {
      if (typeof item.id !== 'string' || !item.id || item.id === SHARED_ROLE || roleMap.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80) throw new Error('Backup contains an invalid role.');
      // Imported roles are kept separately, preserving existing role facts,
      // reviewed answers and local resume attachments without replacement.
      let name = item.name.trim();
      if (next.roleProfiles.some(role => role.name === name)) name = `${name.slice(0, 69)} (imported)`;
      let suffix = 2; const base = name;
      while (next.roleProfiles.some(role => role.name === name)) name = `${base.slice(0, 72)} ${suffix++}`;
      const id = uuid(); roleMap.set(item.id, id);
      next.roleProfiles.push({ id, name, context: String(item.context || '').slice(0, 10000), projects: String(item.projects || '').slice(0, 10000), profile: safeProfile(item.profile), profileNeedsReview: true, resume: null, resumeFallback: false });
    }
  }
  // Legacy imports and shared notes remain editable, but are excluded from
  // both local matching and AI until the user saves their reviewed profile.
  next.profile = { ...next.profile, ...safeProfile(data.profile) };
  next.profileNeedsReview = true;
  if (typeof data.context === 'string') next.context = data.context.slice(0, 10000);
  for (const answer of data.answers) {
    if (!answer || !['key', 'label', 'scope'].every(key => typeof answer[key] === 'string') || !hasValue(answer.value) || JSON.stringify(answer.value).length > 22000 || answer.key.length > 30000 || answer.label.length > 1200) throw new Error('Backup contains an invalid answer.');
    if (answer.scope !== '*' && !/^https?:\/\/[^/]+$/.test(answer.scope)) throw new Error('Backup contains an invalid website scope.');
    const roleId = !answer.roleId || answer.roleId === SHARED_ROLE ? SHARED_ROLE : roleMap.get(answer.roleId);
    if (!roleId) throw new Error('Backup answer refers to an unknown role.');
    next.answers.push({ id: uuid(), key: answer.key, label: answer.label, context: String(answer.context || '').slice(0, 2400), help: String(answer.help || '').slice(0, 2400), section: String(answer.section || '').slice(0, 2400), nearbyText: String(answer.nearbyText || '').slice(0, 2400), multiple: answer.multiple === true, type: String(answer.type || '').slice(0, 50), options: Array.isArray(answer.options) ? answer.options.filter(option => typeof option.label === 'string' && typeof option.value === 'string').slice(0, 300).map(option => ({ label: option.label, value: option.value, disabled: Boolean(option.disabled) })) : [], scope: answer.scope, roleId, value: clone(answer.value), reviewed: false, source: 'Imported answer', updatedAt: new Date().toISOString() });
  }
  return next;
}
