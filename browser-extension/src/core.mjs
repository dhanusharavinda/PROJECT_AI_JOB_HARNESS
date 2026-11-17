export const PROFILE_FIELDS = {
  firstName: 'First name', lastName: 'Last name', fullName: 'Full name', email: 'Email', phone: 'Phone',
  address: 'Street address', city: 'City', region: 'State / county / region', postalCode: 'Postal code',
  country: 'Country', linkedin: 'LinkedIn profile URL', github: 'GitHub URL', website: 'Portfolio / website URL',
  currentCompany: 'Current employer', currentTitle: 'Current job title'
};
export const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();
export function isAllowedUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.+$/, '');
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && host !== 'linkedin.com' && !host.endsWith('.linkedin.com');
  } catch { return false; }
}
export function isConsent(field) {
  return /\b(consent|agree|agreement|certify|certification of accuracy|terms|privacy|marketing|subscribe|newsletter|attest|acknowledge|declaration|electronic signature|signature|opt in|opt out|contact you|contact me|receive updates|receive communications|receive emails|personal data|data processing|data retention|permission to)\b/i.test([field.label, field.context, field.help, ...(field.options || []).map(option => option.label)].join(' '));
}
export const SENSITIVE_FIELD_PATTERN = String.raw`\b(authori[sz]|eligible|eligibility|visa|sponsor|sponsorship|citizen|citizenship|permit|right to work|salary|compensation|pay expectation|remuneration|disability|disabled|gender|sex|race|ethnic|veteran|religion|criminal|conviction|background check|date of birth|birth date|age|nationality|marital|medical|health|social security|passport|national insurance|relocat|notice period|start date|available to start|conflict of interest|political|sexual|orientation|legally? (?:entitled|allowed|permitted|able)|legal (?:right|entitlement)|work rights|immigration|residen(?:cy|t) status|expected pay|desired pay|wages?|hourly rate|annual gross|pronouns?|accommodations?|equal opportunit|equal employment|self.identif|protected characteristic|racial|ancestry|country of birth|economic background)\w*`;
const sensitivePattern = new RegExp(SENSITIVE_FIELD_PATTERN, 'i');
export function isSensitive(field) {
  return sensitivePattern.test([field.label, field.context, field.help, field.section, field.nearbyText].filter(Boolean).join(' '));
}
const ALIASES = {
  firstName: ['first name', 'given name'], lastName: ['last name', 'surname', 'family name'],
  fullName: ['full name', 'your name', 'name'], email: ['email', 'email address', 'your email', 'e mail', 'e mail address'],
  phone: ['phone', 'phone number', 'mobile', 'mobile number', 'telephone', 'telephone number'],
  address: ['street address', 'address line 1', 'address 1'], city: ['city', 'town', 'city town'],
  region: ['state', 'county', 'province', 'region', 'state province', 'state region'],
  postalCode: ['zip', 'zip code', 'postal code', 'postcode', 'eircode', 'zip postal code'], country: ['country', 'country of residence'],
  linkedin: ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin profile url'], github: ['github', 'github url', 'github profile'],
  website: ['website', 'website url', 'portfolio', 'portfolio url', 'personal website', 'personal website url'],
  currentCompany: ['current employer', 'current company'], currentTitle: ['current job title', 'current title']
};
const AUTOCOMPLETE = { 'given-name': 'firstName', 'family-name': 'lastName', name: 'fullName', email: 'email', tel: 'phone',
  'street-address': 'address', 'address-line1': 'address', 'address-level2': 'city', 'address-level1': 'region', 'postal-code': 'postalCode', 'country-name': 'country' };
export function semanticKey(field) {
  const label = normalize(field.label).replace(/\s+(required|optional)$/, '');
  const keys = Object.entries(ALIASES).filter(([, words]) => words.includes(label)).map(([key]) => key);
  const auto = AUTOCOMPLETE[(field.autocomplete || '').split(/\s+/).at(-1)];
  if (keys.length !== 1 || (auto && auto !== keys[0])) return null;
  if (/\b(reference|referee|emergency|previous|past employer|education|school|university|college|employment history|work history)\b/i.test(field.context || '')) return null;
  return keys[0];
}
export const exactText = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export const questionKey = field => JSON.stringify(['context-v2', exactText(field.label), exactText(field.context), exactText(field.help), exactText(field.section), exactText(field.nearbyText), field.type,
  (field.options || []).map(option => exactText(option.label)).sort(), Boolean(field.multiple)]);
export function answerFor(field, answers, origin) {
  const key = questionKey(field);
  const matches = (answers || []).filter(answer => answer.key === key && (answer.scope === '*' || answer.scope === origin));
  return matches.find(answer => answer.scope === origin) || matches.find(answer => answer.scope === '*');
}
export function matchingOption(field, value) {
  if (!['select', 'radio', 'checkbox-group', 'combobox', 'listbox'].includes(field.type)) return typeof value === 'string' && value.trim() ? { value } : null;
  if (field.multiple || field.type === 'checkbox-group') {
    if (!Array.isArray(value) || !value.length || value.some(item => typeof item !== 'string') || new Set(value.map(exactText)).size !== value.length) return null;
    const matches = value.map(label => (field.options || []).filter(option => !option.disabled && exactText(option.label) === exactText(label)));
    if (matches.some(options => options.length !== 1 || (field.options || []).filter(option => option.value === options[0].value).length !== 1)) return null;
    return { value: matches.map(options => options[0].label), optionValues: matches.map(options => options[0].value) };
  }
  if (typeof value !== 'string') return null;
  const options = (field.options || []).filter(option => !option.disabled && exactText(option.label) === exactText(value));
  return options.length === 1 && (field.options || []).filter(option => option.value === options[0].value).length === 1 ? { value: options[0].label, optionValue: options[0].value } : null;
}
export function classify(field, state, origin) {
  if (field.filled) return { status: 'existing', reason: 'Already filled. Preserved.' };
  if (isConsent(field) || field.type === 'checkbox') return { status: 'manual', reason: 'Read and choose this directly on the page.' };
  const sensitive = isSensitive(field);
  const remembered = answerFor(field, state.answers, origin);
  const key = !sensitive && semanticKey(field);
  const value = remembered?.value ?? (key ? state.profile?.[key] : undefined);
  if (field.unsupported || !field.label.trim()) return { status: 'manual', copyOnly: true, sensitive,
    ...(value !== undefined && value !== '' ? { value, source: remembered ? 'Remembered answer, copy only' : `Reviewed profile: ${PROFILE_FIELDS[key]}` } : {}),
    reason: field.manualReason || (!field.label.trim() ? 'Unlabelled control. Review its nearby context and copy an answer if appropriate.' : 'Custom control. Copy the answer and complete this directly on the page.') };
  if (field.type === 'file') {
    const resume = /^(upload |attach |your )?(resume|cv|curriculum vitae|resume cv|cv resume)( file| upload| attachment)?$/i.test(normalize(field.label));
    return resume && state.resume ? { status: 'proposed', value: state.resume.name, source: 'Selected resume', file: true, sensitive: true }
      : { status: 'manual', reason: resume ? 'Choose a resume in Profile first, or upload it on the page.' : 'Choose this attachment directly on the page.' };
  }
  if (value === undefined || value === '' || Array.isArray(value) && !value.length) return { status: 'question', sensitive, reason: sensitive ? 'Your explicit answer is required. No inference is used.' : 'No reviewed fact or exact remembered answer matches.' };
  const match = matchingOption(field, value);
  if (!match) return { status: 'question', sensitive, reason: 'Saved answer does not exactly match the available choices.' };
  return { status: 'proposed', ...match, sensitive, reviewRequired: Boolean(remembered), source: remembered ? `Remembered answer (${remembered.scope === '*' ? 'all sites' : 'this site'})` : `Reviewed profile: ${PROFILE_FIELDS[key]}` };
}
export function buildPlan(snapshot, state) {
  if (!isAllowedUrl(snapshot.url)) throw new Error('This website is excluded. LinkedIn is always blocked.');
  return snapshot.fields.map(field => ({ ...field, ...classify(field, state, new URL(snapshot.url).origin) }));
}
export function resumeSuggestions(text, headerLinks = []) {
  const emails = [...new Set(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig) || [])];
  const links = [...new Set([...(text.match(/https?:\/\/[^\s<>"()]+/ig) || []), ...headerLinks].map(link => String(link).replace(/\/$/, '')))];
  const suggestions = {};
  const firstLine = text.split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
  if (firstLine.length <= 70 && /^[\p{L}][\p{L} .'\u2019-]+$/u.test(firstLine) && firstLine.split(/\s+/).length >= 2 && firstLine.split(/\s+/).length <= 5
    && !/\b(resume|curriculum|vitae|engineer|developer|manager|consultant|profile|contact|designer|experience|education)\b/i.test(firstLine)) suggestions.fullName = firstLine;
  const header = text.slice(0, 700);
  const phones = [...new Set((header.match(/\+\d[\d ()-]{7,24}\d/g) || []).map(phone => phone.trim()).filter(phone => { const digits = phone.replace(/\D/g, ''); return digits.length >= 9 && digits.length <= 15; }))];
  if (phones.length === 1) suggestions.phone = phones[0];
  if (emails.length === 1) suggestions.email = emails[0];
  for (const [key, host] of [['linkedin', 'linkedin.com'], ['github', 'github.com']]) {
    const matches = links.filter(link => { try { const h = new URL(link).hostname; return h === host || h.endsWith(`.${host}`); } catch { return false; } });
    if (matches.length === 1) suggestions[key] = matches[0].replace(/[.,;]+$/, '');
  }
  const contactUrls = [...new Set([...headerLinks, ...(header.match(/https?:\/\/[^\s<>"()]+/ig) || [])].map(link => {
    try { const url = new URL(link.replace(/[.,;]+$/, '')); if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''; return url.href.replace(/\/$/, ''); } catch { return ''; }
  }).filter(Boolean))];
  const websites = contactUrls.filter(link => !/(^|\.)(linkedin\.com|github\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|google\.com)$/i.test(new URL(link).hostname));
  if (websites.length === 1) suggestions.website = websites[0];
  return suggestions;
}
