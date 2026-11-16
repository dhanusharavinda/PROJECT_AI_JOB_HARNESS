import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const linkedinDefaults = {
  jobsEnabled: false,
  jobKeywords: 'AI engineer OR machine learning engineer OR LLM engineer',
  jobLocation: 'Ireland',
  jobSearchUrls: [],
  jobDatePosted: 'past24Hours',
  jobLimit: 20,
  jobIntervalMinutes: 30,
  jobUnder10Applicants: false,
  jobCompanyIds: [],
  jobSplitIreland: false,
  postsEnabled: false,
  postQueries: ['hiring AI engineer', 'machine learning engineer vacancy', 'LLM engineer opening'],
  postAuthorUrls: [],
  postAuthorCompanies: [],
  postRequiredPhrases: ['hiring', 'opening', 'vacancy', 'join our team', 'we are recruiting'],
  postExcludePhrases: ['course', 'webinar', 'newsletter'],
  postPostedLimit: '24h',
  postMaxPerQuery: 10,
  postIntervalMinutes: 30,
  profileMaxPerDay: 3,
  perRunCapUsd: 0.10,
  monthlyCapUsd: 5,
};

function strings(value, limit, length = 300) {
  return Array.isArray(value) && value.length <= limit && value.every(item => typeof item === 'string'
    && item.trim().length > 0 && item.length <= length && !/[\p{Cc}\p{Cf}]/u.test(item));
}

function linkedinUrls(value, segment) {
  return strings(value, 20, 1800) && value.every(item => {
    try {
      const url = new URL(item);
      return url.protocol === 'https:' && /(^|\.)linkedin\.com$/i.test(url.hostname)
        && url.pathname.startsWith(segment) && !url.username && !url.password;
    } catch { return false; }
  });
}

export function validateLinkedinSettings(input) {
  const value = Object.fromEntries(Object.keys(linkedinDefaults).map(key => [key, input?.[key]]));
  if (!['jobsEnabled', 'postsEnabled', 'jobUnder10Applicants', 'jobSplitIreland'].every(key => typeof value[key] === 'boolean')
    || typeof value.jobKeywords !== 'string' || !value.jobKeywords.trim() || value.jobKeywords.length > 500
    || typeof value.jobLocation !== 'string' || !value.jobLocation.trim() || value.jobLocation.length > 120
    || !linkedinUrls(value.jobSearchUrls, '/jobs/search') || value.jobSearchUrls.length > 5
    || !['past24Hours', 'pastWeek', 'pastMonth', 'anyTime'].includes(value.jobDatePosted)
    || !Number.isInteger(value.jobLimit) || value.jobLimit < 1 || value.jobLimit > 50
    || !Number.isInteger(value.jobIntervalMinutes) || value.jobIntervalMinutes < 30 || value.jobIntervalMinutes > 1440
    || !strings(value.jobCompanyIds, 20, 30) || value.jobCompanyIds.some(id => !/^\d+$/.test(id))
    || !strings(value.postQueries, 10, 500) || value.postQueries.length === 0
    || !linkedinUrls(value.postAuthorUrls, '/') || value.postAuthorUrls.length > 10
    || !strings(value.postAuthorCompanies, 20, 120)
    || !strings(value.postRequiredPhrases, 20, 120) || value.postRequiredPhrases.length === 0
    || !strings(value.postExcludePhrases, 20, 120)
    || !['1h', '24h', 'week', 'month'].includes(value.postPostedLimit)
    || !Number.isInteger(value.postMaxPerQuery) || value.postMaxPerQuery < 1 || value.postMaxPerQuery > 50
    || !Number.isInteger(value.postIntervalMinutes) || value.postIntervalMinutes < 30 || value.postIntervalMinutes > 1440
    || !Number.isInteger(value.profileMaxPerDay) || value.profileMaxPerDay < 1 || value.profileMaxPerDay > 20
    || !Number.isFinite(value.perRunCapUsd) || value.perRunCapUsd < 0.01 || value.perRunCapUsd > 5
    || !Number.isFinite(value.monthlyCapUsd) || value.monthlyCapUsd < value.perRunCapUsd || value.monthlyCapUsd > 200) return null;
  if (value.postAuthorUrls.some(item => !/^\/((in|company)\/)/.test(new URL(item).pathname))) return null;
  return value;
}

export function readLinkedinSettings(dataRoot) {
  let saved = {};
  try { saved = JSON.parse(readFileSync(join(dataRoot, '.harness', 'linkedin-settings.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const value = validateLinkedinSettings({ ...linkedinDefaults, ...saved });
  if (!value) throw new Error('LinkedIn settings are invalid. Open Config and save valid search controls.');
  return value;
}

export function writeLinkedinSettings(dataRoot, value) {
  const settings = validateLinkedinSettings(value);
  if (!settings) throw new Error('Check the LinkedIn searches, limits and budget.');
  const dir = join(dataRoot, '.harness');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'linkedin-settings.json'), JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
  return settings;
}

export function readApifyToken(dataRoot) {
  if (process.env.APIFY_TOKEN?.trim()) return process.env.APIFY_TOKEN.trim();
  try { return readFileSync(join(dataRoot, '.harness', 'apify-token'), 'utf8').trim(); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

export function writeApifyToken(dataRoot, token) {
  if (typeof token !== 'string' || !/^apify_api_[A-Za-z0-9_-]{12,500}$/.test(token.trim())) {
    throw new Error('Paste a complete Apify API token from API & Integrations.');
  }
  const dir = join(dataRoot, '.harness');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, 'apify-token');
  const temp = join(dir, `.apify-token.${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, token.trim() + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temp, target);
  } finally { rmSync(temp, { force: true }); }
}
