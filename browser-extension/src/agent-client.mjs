import { isConsent, isSensitive, matchingOption } from './core.mjs';
import { effectiveState, roleContext } from './profiles.mjs';

export const answerText = value => Array.isArray(value) ? value.join('\n') : String(value ?? '');
export const hasAnswer = value => Array.isArray(value) ? value.length > 0 && value.every(item => typeof item === 'string' && item.trim()) : typeof value === 'string' && Boolean(value.trim());

export async function requestAssistantPlan(request, { token, extensionOrigin, signal, fetcher = fetch } = {}) {
  if (!token) throw new Error('Connect Apply Companion in Form options and connection first.');
  const timeout = AbortSignal.timeout(240000);
  const response = await fetcher('http://127.0.0.1:3011/api/application-assistant', {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Apply-Companion-Origin': extensionOrigin },
    body: JSON.stringify(request), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error || !result.plan) throw new Error(result.error || `CareerOps could not prepare answers (${response.status}). Check the local app and provider in Config.`);
  return result;
}

// Only reviewed facts leave the extension. Resume bytes and the pairing token never
// enter the model request. The persistent panel sends the authenticated loopback
// request so a long model response can outlive an idle extension service worker.
export function buildAssistantRequest(snapshot, state) {
  const effective = effectiveState(state);
  return {
    snapshot,
    role: roleContext(state),
    profile: { reviewed: true, values: { ...effective.profile, ...(effective.context ? { knownExperience: effective.context.slice(0, 10000) } : {}) } },
    resume: effective.resume?.reviewed && effective.resume.text ? { name: effective.resume.name, text: effective.resume.text, reviewed: true } : null,
    answers: effective.answers.filter(answer => hasAnswer(answer.value)).map(answer => ({
      id: answer.id, key: answer.key, label: answer.label, context: answer.context || '', type: answer.type || '',
      help: answer.help || '', section: answer.section || '', nearbyText: answer.nearbyText || '', multiple: answer.multiple === true,
      options: answer.options || [], value: answer.value, scope: answer.scope, roleId: answer.roleId || '*', source: answer.source || 'Approved answer', approvedAt: answer.approvedAt || answer.updatedAt || '', reviewed: true,
    })),
  };
}

// Page identities, safety classifications and exact available options remain
// authoritative even when the planner supplies a plausible answer.
export function mergeAgentPlan(localPlan, agentPlan) {
  const drafts = new Map((agentPlan?.fields || []).map(field => [field.id, field]));
  return localPlan.map(field => {
    const draft = drafts.get(field.id);
    if (!draft || field.filled || isConsent(field) || ['file', 'password', 'checkbox'].includes(field.type) || !field.label?.trim()) return field;
    const metadata = {
      agentDraft: true, reviewRequired: true, sensitive: isSensitive(field),
      confidence: ['high', 'medium', 'low'].includes(draft.confidence) ? draft.confidence : 'low',
      reason: String(draft.reason || 'Review this draft against your experience.'),
      sources: Array.isArray(draft.sources) ? draft.sources.filter(source => source && typeof source.quote === 'string').map(source => ({
        id: String(source.id || ''), kind: String(source.kind || ''), label: String(source.label || 'Reviewed source'), quote: source.quote,
      })) : [],
      source: `AI draft${agentPlan.provider ? ` · ${agentPlan.provider}` : ''}`,
    };
    if (!hasAnswer(draft.value) || ['question', 'manual', 'existing'].includes(draft.status)) {
      return { ...field, ...metadata, status: field.status === 'manual' && !field.copyOnly ? 'manual' : 'question', value: undefined };
    }
    // The bridge only proposes sensitive values backed by an exact saved answer.
    // Recheck locally so an unexpected bridge response cannot infer one.
    if (metadata.sensitive && field.status !== 'proposed') return { ...field, ...metadata, status: 'question', value: undefined, reason: 'Your explicit answer is required. Sensitive facts are never inferred.' };
    if (metadata.sensitive && answerText(draft.value) !== answerText(field.value)) return { ...field, ...metadata, status: 'question', value: undefined, reason: 'The draft differs from your saved sensitive answer. Enter your answer explicitly.' };
    const matched = matchingOption(field, draft.value);
    const copyOnly = field.copyOnly || field.unsupported || !matched;
    return { ...field, ...metadata, ...(matched || { value: draft.value }), status: copyOnly || draft.status === 'copy' ? 'copy' : 'proposed', copyOnly };
  });
}

export function preserveReviewedPlan(nextPlan, previousPlan, checked) {
  const prior = new Map(previousPlan.map(field => [field.id, field]));
  const nextChecked = new Set();
  const fields = nextPlan.map(field => {
    const old = prior.get(field.id);
    if (!old || old.signature !== field.signature || field.filled) return field;
    if (checked.has(field.id) && field.status === 'proposed' && answerText(field.value) === answerText(old.value)) nextChecked.add(field.id);
    if (!old.agentDraft && !old.source?.startsWith('Your answer')) return field;
    if (!['proposed', 'question', 'copy'].includes(old.status)) return field;
    const result = { ...field, ...old, options: field.options, filled: field.filled };
    if (checked.has(field.id) && result.status === 'proposed') nextChecked.add(field.id);
    return result;
  });
  return { fields, checked: nextChecked };
}
