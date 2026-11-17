import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ats = 'adp applicantpro ashby avature bamboohr breezy brassring careerplug comeet csod dayforce deel dover eightfold firststage freshteam gem gohire greenhouse hibob hirebridge hirehive hireology hiringthing icims isolved jazzhr jobvite join.com kula lever.co manatal oraclecloud pageup paradox paycom paycor paylocity personio phenompeople pinpoint polymer recruitee recooty rippling rival smartrecruiters successfactors talentreef taleo teamtailor trakstar trinet ultipro werecruit workable workday zoho'.split(' ');
const categories = 'Technology|Healthcare|Management & Leadership|Finance & Accounting|Human Resources|Sales|Marketing|Customer Service & Support|Education|Legal|Engineering|Science & Research|Trades|Construction|Manufacturing|Logistics|Creative & Media|Hospitality|Environmental & Sustainability|Retail|Data & Analytics|Software|Energy|Agriculture|Social Services|Administrative|Government & Public Sector|Art & Design|Food & Beverage|Transportation|Consulting|Sports & Recreation|Security & Safety'.split('|');

// The current actor input schema. Deprecated aliases resolve to these canonical fields.
export const fantasticFields = [
  { key: 'limit', label: 'Jobs per run', type: 'integer', min: 10, max: 5000 },
  { key: 'timeRange', label: 'Discovery window', type: 'enum', choices: ['1h', '24h', '7d', '6m'] },
  { key: 'titleSearch', label: 'Job titles', type: 'list' },
  { key: 'locationSearch', label: 'Locations', type: 'list' },
  { key: 'aiExperienceLevelFilter', label: 'Required experience in years', type: 'choices', choices: ['0-2', '2-5', '5-10', '10+'] },
  { key: 'titleExclusionSearch', label: 'Exclude titles', type: 'list', group: 'Job details' },
  { key: 'locationExclusionSearch', label: 'Exclude locations', type: 'list', group: 'Job details' },
  { key: 'descriptionSearch', label: 'Include description terms', type: 'list', group: 'Job details' },
  { key: 'descriptionExclusionSearch', label: 'Exclude description terms', type: 'list', group: 'Job details' },
  { key: 'datePostedAfter', label: 'Earliest posting date or UTC date and time', type: 'date', group: 'Job details' },
  { key: 'descriptionType', label: 'Description format', type: 'enum', choices: ['text', 'html'], group: 'Job details' },
  { key: 'aiEmploymentTypeFilter', label: 'Employment types', type: 'choices', choices: ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'TEMPORARY', 'INTERN', 'VOLUNTEER', 'PER_DIEM', 'OTHER'], group: 'Job details' },
  { key: 'aiWorkArrangementFilter', label: 'Work arrangements', type: 'choices', choices: ['On-site', 'Hybrid', 'Remote OK', 'Remote Solely'], group: 'Job details' },
  { key: 'aiLanguageFilter', label: 'Description languages', type: 'list', group: 'Job details' },
  { key: 'hasSalary', label: 'Require salary information', type: 'boolean', group: 'Job details' },
  { key: 'aiVisaSponsorshipFilter', label: 'Require visa sponsorship', type: 'boolean', group: 'Job details' },
  { key: 'hasNoLocation', label: 'Only postings missing a normalized location', type: 'boolean', group: 'Job details' },
  { key: 'populateAiRemoteLocation', label: 'Fill missing remote location with posting location', type: 'boolean', group: 'Job details' },
  { key: 'populateAiRemoteLocationDerived', label: 'Fill missing normalized remote location with posting location', type: 'boolean', group: 'Job details' },
  { key: 'organizationSearch', label: 'Include employers', type: 'list', group: 'Employers and ATS' },
  { key: 'organizationExclusionSearch', label: 'Exclude employers', type: 'list', group: 'Employers and ATS' },
  { key: 'domainFilter', label: 'Include company domains', type: 'list', group: 'Employers and ATS' },
  { key: 'domainExclusionFilter', label: 'Exclude company domains', type: 'list', group: 'Employers and ATS' },
  { key: 'ats', label: 'Include ATS platforms', type: 'choices', choices: ats, group: 'Employers and ATS' },
  { key: 'atsExclusionFilter', label: 'Exclude ATS platforms', type: 'choices', choices: ats, group: 'Employers and ATS' },
  { key: 'removeAgency', label: 'Exclude recruitment agencies', type: 'boolean', group: 'Employers and ATS' },
  { key: 'includeCompanyDetails', label: 'Include company enrichment', type: 'boolean', group: 'Employers and ATS' },
  { key: 'liIndustryFilter', label: 'Include LinkedIn industries', type: 'list', group: 'Company attributes' },
  { key: 'liIndustryExclusionFilter', label: 'Exclude LinkedIn industries', type: 'list', group: 'Company attributes' },
  { key: 'liOrganizationEmployeesGte', label: 'Minimum company headcount', type: 'integer', min: 0, group: 'Company attributes' },
  { key: 'liOrganizationEmployeesLte', label: 'Maximum company headcount', type: 'integer', min: 0, group: 'Company attributes' },
  { key: 'liOrganizationSizeFilter', label: 'Company size bands', type: 'choices', choices: ['1', '2-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001-10000', '10001+'], group: 'Company attributes' },
  { key: 'aiTaxonomiesFilter', label: 'Include categories', type: 'choices', choices: categories, group: 'Company attributes' },
  { key: 'aiTaxonomiesPrimaryFilter', label: 'Primary categories', type: 'choices', choices: categories, group: 'Company attributes' },
  { key: 'aiTaxonomiesExclusionFilter', label: 'Exclude categories', type: 'choices', choices: categories, group: 'Company attributes' },
];

export const broadPlatforms = ['greenhouse', 'lever', 'ashby', 'workday', 'icims', 'bamboohr', 'paylocity', 'join', 'workable'];
const experienceChoices = ['internship', 'entry', 'associate', 'mid', 'senior', 'director', 'executive'];

export const jobSourceDefaults = {
  mode: 'all',
  broad: { enabled: false, scheduled: true, limit: 30, platforms: [], sinceDays: 3, maxMinutes: null,
    intervalMinutes: null, maxBoardsPerPlatform: null, experienceLevels: ['internship', 'entry', 'associate', 'mid'] },
  employer: { enabled: true, limit: 30, experienceLevels: ['internship', 'entry', 'associate', 'mid'] },
  fantastic: { enabled: false, input: {
    limit: 20, timeRange: '24h', titleSearch: ['AI engineer', 'machine learning engineer', 'data engineer', 'LLM engineer'],
    locationSearch: ['Ireland'], aiExperienceLevelFilter: ['0-2', '2-5'], descriptionType: 'text', includeCompanyDetails: false,
  } },
};

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const shortList = value => Array.isArray(value) && value.length <= 100 && value.every(item =>
  typeof item === 'string' && item.trim() && item.length <= 250 && !/[\p{Cc}\p{Cf}]/u.test(item));

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d)?$/.test(value)) return false;
  const date = new Date(value.length === 10 ? value + 'T00:00:00Z' : value + 'Z');
  return Number.isFinite(+date) && date.toISOString().startsWith(value);
}

export function validateJobSourceSettings(value) {
  if (!isObject(value) || !['all', 'pick'].includes(value.mode) || !isObject(value.employer)
      || typeof value.employer.enabled !== 'boolean' || !inRange(value.employer.limit, 1, 5000)
      || !isObject(value.fantastic) || typeof value.fantastic.enabled !== 'boolean' || !isObject(value.fantastic.input)) return null;
  const experienceLevels = value.employer.experienceLevels ?? jobSourceDefaults.employer.experienceLevels;
  if (!shortList(experienceLevels) || experienceLevels.some(level => !experienceChoices.includes(level))) return null;
  if (value.broad !== undefined && !isObject(value.broad)) return null;
  // Earlier installs ran scheduled broad scans whenever employer discovery was enabled.
  const broad = { ...jobSourceDefaults.broad, scheduled: value.employer.enabled, ...value.broad };
  if (typeof broad.enabled !== 'boolean' || typeof broad.scheduled !== 'boolean' || !inRange(broad.limit, 1, 5000)
    || !inRange(broad.sinceDays, 1, 365) || (broad.maxMinutes !== null && !inRange(broad.maxMinutes, 1, 60))
    || (broad.intervalMinutes !== null && !inRange(broad.intervalMinutes, 30, 10080))
    || (broad.maxBoardsPerPlatform !== null && !inRange(broad.maxBoardsPerPlatform, 1, 100000))
    || !shortList(broad.platforms) || broad.platforms.some(id => !broadPlatforms.includes(id))
    || !shortList(broad.experienceLevels) || broad.experienceLevels.some(level => !experienceChoices.includes(level))) return null;
  const input = value.fantastic.input;
  if (!Object.hasOwn(input, 'limit') || !Object.hasOwn(input, 'timeRange')) return null;
  for (const [key, fieldValue] of Object.entries(input)) {
    const field = fantasticFields.find(item => item.key === key);
    if (!field) return null;
    switch (field.type) {
      case 'integer': if (!inRange(fieldValue, field.min, field.max)) return null; break;
      case 'boolean': if (typeof fieldValue !== 'boolean') return null; break;
      case 'enum': if (!field.choices.includes(fieldValue)) return null; break;
      case 'date': if (!validDate(fieldValue)) return null; break;
      case 'list': case 'choices':
        if (!shortList(fieldValue) || (field.choices && fieldValue.some(item => !field.choices.includes(item)))) return null;
        break;
    }
  }
  if (input.hasNoLocation && (input.locationSearch?.length || input.locationExclusionSearch?.length)) return null;
  if (input.liOrganizationEmployeesGte > input.liOrganizationEmployeesLte) return null;
  return { mode: value.mode, broad: Object.fromEntries(Object.keys(jobSourceDefaults.broad).map(key => [key, broad[key]])), employer: { enabled: value.employer.enabled, limit: value.employer.limit, experienceLevels: [...new Set(experienceLevels)] },
    fantastic: { enabled: value.fantastic.enabled, input: { ...input } } };
}

export function readJobSourceSettings(dataRoot) {
  try {
    const saved = JSON.parse(readFileSync(join(dataRoot, '.harness', 'job-sources.json'), 'utf8'));
    const settings = validateJobSourceSettings(saved);
    if (!settings) throw new Error('Review the saved job source settings in Config.');
    return settings;
  } catch (error) { if (error.code === 'ENOENT') return structuredClone(jobSourceDefaults); throw error; }
}
