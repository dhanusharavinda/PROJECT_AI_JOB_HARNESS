import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runPaidActor } from './apify-client.mjs';
import { canonicalJobUrl, jobIdentity } from './state.mjs';
import { makeCareerOps } from './career-ops.mjs';
import { readApifyToken, readLinkedinSettings } from './linkedin-settings.mjs';

const ireland = /\b(?:ireland|dublin|cork|galway|limerick|waterford|sligo|kilkenny|athlone|maynooth|letterkenny)\b/i;
const profileUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)linkedin\.com$/i.test(url.hostname)
      && /^\/in\/[\w%-]+\/?$/.test(url.pathname) ? `https://www.linkedin.com${url.pathname.replace(/\/$/, '')}` : null;
  } catch { return null; }
};
const clean = (value, max = 400) => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ')
  .replaceAll('\u2014', ',').replace(/\s+/g, ' ').trim().slice(0, max);
const postsPath = dataRoot => join(dataRoot, '.harness', 'linkedin-posts.json');
const contactsPath = dataRoot => join(dataRoot, '.harness', 'linkedin-contacts.json');
const companiesPath = dataRoot => join(dataRoot, '.harness', 'linkedin-companies.json');
const detailsPath = dataRoot => join(dataRoot, '.harness', 'linkedin-job-details.json');
const publicUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
};
const companyUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)linkedin\.com$/i.test(url.hostname)
      && /^\/company\/[\w%-]+\/?$/.test(url.pathname)
      ? `https://www.linkedin.com${url.pathname.replace(/\/$/, '')}` : null;
  } catch { return null; }
};

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function atomicJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); await rename(temporary, path); }
  finally { await rm(temporary, { force: true }).catch(() => {}); }
}

export function normalizeJob(item, capturedAt = new Date().toISOString()) {
  const url = canonicalJobUrl(item?.link);
  const title = clean(item?.title, 180);
  const company = clean(item?.companyName, 150);
  const location = clean(item?.location, 200);
  const jd = clean(item?.descriptionText, 30_000);
  if (!url || !/^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+$/.test(url)
    || !title || !company || !ireland.test(location.replace(/northern ireland/ig, ''))
    || jd.length < 300) return null;
  const posterProfileUrl = profileUrl(item?.jobPosterProfileUrl);
  return {
    url, title, company, location, jd, source: 'apify-linkedin-job', capturedAt,
    postedAt: /^\d{4}-\d{2}-\d{2}$/.test(item?.postedAt) ? item.postedAt : undefined,
    posterProfileUrl, posterName: clean(item?.jobPosterName, 100),
    companyLinkedinUrl: companyUrl(item?.companyLinkedinUrl),
    companyWebsite: publicUrl(item?.companyWebsite),
    applyUrl: canonicalJobUrl(item?.applyUrl),
  };
}

export function normalizePost(item, settings, capturedAt = new Date().toISOString()) {
  const url = String(item?.linkedinUrl ?? '');
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== 'https:' || !/(^|\.)linkedin\.com$/i.test(parsed.hostname)
    || !/^\/(?:posts\/|feed\/update\/)/.test(parsed.pathname)) return null;
  const content = clean(item?.content, 5000);
  const lower = content.toLowerCase();
  if (!content || !settings.postRequiredPhrases.some(phrase => lower.includes(phrase.toLowerCase()))
    || settings.postExcludePhrases.some(phrase => lower.includes(phrase.toLowerCase()))) return null;
  const author = item?.author ?? {};
  const postedAt = item?.postedAt?.date;
  return {
    id: clean(item?.id, 100) || `${parsed.pathname}`,
    url: `https://www.linkedin.com${parsed.pathname}`,
    content, authorName: clean(author.name, 120), authorUrl: profileUrl(author.linkedinUrl),
    authorHeadline: clean(author.info, 180),
    postedAt: typeof postedAt === 'string' && Number.isFinite(Date.parse(postedAt)) ? new Date(postedAt).toISOString() : null,
    firstSeen: capturedAt,
  };
}

export async function readLinkedinPosts(dataRoot) {
  const rows = await readJson(postsPath(dataRoot), []);
  return Array.isArray(rows) ? rows.slice(0, 500) : [];
}

export async function readLinkedinContacts(dataRoot) {
  const rows = await readJson(contactsPath(dataRoot), {});
  return rows && typeof rows === 'object' && !Array.isArray(rows) ? rows : {};
}

export async function readLinkedinCompanies(dataRoot) {
  const rows = await readJson(companiesPath(dataRoot), {});
  return rows && typeof rows === 'object' && !Array.isArray(rows) ? rows : {};
}

export async function readLinkedinJobDetails(dataRoot) {
  const rows = await readJson(detailsPath(dataRoot), {});
  return rows && typeof rows === 'object' && !Array.isArray(rows) ? rows : {};
}

function savedForUrl(rows, url) {
  const identity = jobIdentity(url);
  return rows[url] ?? Object.entries(rows).find(([key]) => identity && jobIdentity(key) === identity)?.[1];
}

async function paid(state, settings, token, actor, input, runActor) {
  const allowance = state.reserveApify(settings.monthlyCapUsd, settings.perRunCapUsd);
  if (!allowance) throw new Error('Apify monthly cap reached. Review it in Config before another run.');
  try {
    const result = await runActor(actor, input, { token, maxChargeUsd: settings.perRunCapUsd });
    state.settleApify(allowance, result.costUsd);
    return result.items;
  } catch (error) {
    state.settleApify(allowance, settings.perRunCapUsd);
    throw error;
  }
}

export async function scanLinkedinSources({ config, state, now = Date.now, runActor = runPaidActor, force = false }) {
  const settings = readLinkedinSettings(config.dataRoot);
  const token = readApifyToken(config.dataRoot);
  const summary = { jobs: 0, posts: 0, warnings: [] };
  const due = (key, enabled, minutes) => enabled && (force || !state.get(key) || now() - Number(state.get(key)) >= minutes * 60_000);
  const jobsDue = due('last_linkedin_jobs_attempt', settings.jobsEnabled, settings.jobIntervalMinutes);
  const postsDue = due('last_linkedin_posts_attempt', settings.postsEnabled, settings.postIntervalMinutes);
  if (!jobsDue && !postsDue) return summary;
  if (!token) { summary.warnings.push('Set your Apify token in Config before enabling LinkedIn scans.'); return summary; }
  const tasks = [];
  if (jobsDue) tasks.push((async () => {
    state.set('last_linkedin_jobs_attempt', now());
    const input = {
      ...(settings.jobSearchUrls.length ? { urls: settings.jobSearchUrls } : { keywords: settings.jobKeywords, location: settings.jobLocation }),
      datePosted: settings.jobDatePosted, limitPerSource: settings.jobLimit,
      under10Applicants: settings.jobUnder10Applicants,
      companyIds: settings.jobCompanyIds,
      scrapeCompany: false, splitByLocation: settings.jobSplitIreland,
      ...(settings.jobSplitIreland ? { splitCountry: 'IE' } : {}),
      autoConvertToAiSearch: true,
    };
    const items = await paid(state, settings, token, 'curious_coder/linkedin-jobs-scraper', input, runActor);
    const { isAggregatorUrl } = await import(pathToFileURL(join(config.careerOps, 'url-key.mjs')).href);
    const jobs = items.map(item => normalizeJob(item, new Date(now()).toISOString())).filter(Boolean).map(job => {
      const apply = job.applyUrl && new URL(job.applyUrl);
      const direct = apply && !isAggregatorUrl(apply.href) && apply.pathname !== '/'
        && !/(?:^|\/)(?:login|signin|auth|search)(?:\/|$)/i.test(apply.pathname);
      return { ...job, sourceUrl: job.url, url: direct ? job.applyUrl : job.url };
    });
    const careerOps = makeCareerOps(config);
    const before = new Set((await careerOps.readPending()).map(job => canonicalJobUrl(job.url)));
    const scanModule = await import(pathToFileURL(join(config.careerOps, 'scan.mjs')).href);
    const paths = { pipelinePath: join(config.dataRoot, 'data', 'pipeline.md'),
      scanHistoryPath: join(config.dataRoot, 'data', 'scan-history.tsv'),
      applicationsPath: join(config.dataRoot, 'data', 'applications.md') };
    const { seen, identityPromotableUrls } = scanModule.loadSeenUrls({}, paths);
    const unseen = jobs.filter(job => !scanModule.isOfferSeen(job, seen, identityPromotableUrls));
    await scanModule.appendToPipeline(unseen.map(({ jd, posterProfileUrl, posterName, capturedAt, applyUrl,
      companyLinkedinUrl, companyWebsite, source, postedAt, ...row }) => ({ ...row,
      postedAt: postedAt ? Date.parse(postedAt) : undefined })), paths);
    const after = new Set((await careerOps.readPending()).map(job => canonicalJobUrl(job.url)));
    const details = await readLinkedinJobDetails(config.dataRoot);
    for (const job of jobs) {
      const detail = { title: job.title, company: job.company, companyLinkedinUrl: job.companyLinkedinUrl,
        companyWebsite: job.companyWebsite, posterProfileUrl: job.posterProfileUrl, posterName: job.posterName,
        sourceUrl: job.sourceUrl, jobUrl: job.url, capturedAt: job.capturedAt };
      details[job.url] = detail;
      details[job.sourceUrl] = detail;
      if (after.has(job.url) && !before.has(job.url)) summary.jobs += state.add(job, 'queued', now());
      state.attachJob(job);
    }
    await atomicJson(detailsPath(config.dataRoot), details);
  })().catch(error => { summary.warnings.push(`LinkedIn jobs: ${clean(error.message, 180)}`); }));
  if (postsDue) tasks.push((async () => {
    state.set('last_linkedin_posts_attempt', now());
    const input = {
      searchQueries: settings.postQueries,
      maxPosts: settings.postMaxPerQuery,
      postedLimit: settings.postPostedLimit,
      sortBy: 'date',
      ...(settings.postAuthorUrls.length ? { authorUrls: settings.postAuthorUrls } : {}),
      ...(settings.postAuthorCompanies.length ? { authorsCompanies: settings.postAuthorCompanies } : {}),
      profileScraperMode: 'short', scrapeComments: false, scrapeReactions: false,
    };
    const items = await paid(state, settings, token, 'harvestapi/linkedin-post-search', input, runActor);
    const previous = await readLinkedinPosts(config.dataRoot);
    const known = new Map(previous.map(post => [post.id, post]));
    for (const item of items) {
      const post = normalizePost(item, settings, new Date(now()).toISOString());
      if (!post) continue;
      if (!known.has(post.id)) summary.posts++;
      known.set(post.id, { ...post, firstSeen: known.get(post.id)?.firstSeen ?? post.firstSeen });
    }
    await atomicJson(postsPath(config.dataRoot), [...known.values()].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen)).slice(0, 500));
  })().catch(error => { summary.warnings.push(`LinkedIn posts: ${clean(error.message, 180)}`); }));
  await Promise.all(tasks);
  return summary;
}

export async function researchLinkedinJob({ config, state, jobUrl, companyName, kind, now = Date.now,
  runActor = runPaidActor }) {
  const url = canonicalJobUrl(jobUrl);
  if (!url || !['company', 'poster'].includes(kind)) throw new Error('Choose a valid job and research action.');
  const settings = readLinkedinSettings(config.dataRoot);
  const token = readApifyToken(config.dataRoot);
  if (!token) throw new Error('Save an Apify token in Config first.');
  const detail = savedForUrl(await readLinkedinJobDetails(config.dataRoot), url) ?? {};
  if (kind === 'company') {
    const companies = await readLinkedinCompanies(config.dataRoot);
    const cached = savedForUrl(companies, url) ?? savedForUrl(companies, detail.sourceUrl);
    if (cached) return { company: cached, cached: true };
    const name = clean(detail.company || companyName, 150);
    if (!companyUrl(detail.companyLinkedinUrl) && !name) throw new Error('This report has no company name to research.');
    const items = await paid(state, settings, token, 'harvestapi/linkedin-company',
      companyUrl(detail.companyLinkedinUrl) ? { companies: [detail.companyLinkedinUrl] } : { searches: [name] }, runActor);
    const expectedUrl = companyUrl(detail.companyLinkedinUrl);
    const target = (expectedUrl && items.find(item => companyUrl(item?.linkedinUrl) === expectedUrl))
      ?? (name && items.find(item => clean(item?.name).toLowerCase() === name.toLowerCase()));
    if (!target) throw new Error('No matching company details were returned. Check the company on LinkedIn.');
    companies[url] = { name: clean(target.name, 150), linkedinUrl: companyUrl(target.linkedinUrl),
      website: publicUrl(target.website), description: clean(target.description, 1200),
      employeeCount: Number.isSafeInteger(target.employeeCount) ? target.employeeCount : null,
      industries: Array.isArray(target.industries) ? target.industries.slice(0, 3).map(value => clean(value, 80)) : [],
      checkedAt: new Date(now()).toISOString() };
    await atomicJson(companiesPath(config.dataRoot), companies);
    return { company: companies[url], cached: false };
  }
  const contacts = await readLinkedinContacts(config.dataRoot);
  const cached = savedForUrl(contacts, url) ?? savedForUrl(contacts, detail.sourceUrl);
  if (cached) return { contact: cached, cached: true };
  const poster = profileUrl(detail.posterProfileUrl);
  if (!poster) throw new Error('No job poster profile was captured for this role.');
  const day = new Date(now()).toISOString().slice(0, 10);
  const key = `profile_count:${day}`;
  if (Number(state.get(key) ?? 0) >= settings.profileMaxPerDay) throw new Error('Today’s profile lookup limit is reached.');
  const items = await paid(state, settings, token, 'harvestapi/linkedin-profile-scraper', {
    profileScraperMode: 'Profile details + email search ($10 per 1k)', urls: [poster],
  }, runActor);
  const profile = items.find(item => profileUrl(item?.linkedinUrl) === poster);
  if (!profile) throw new Error('No matching poster profile was returned. Check the profile on LinkedIn.');
  const foundEmail = profile?.email ?? profile?.emailAddress ?? profile?.emails?.[0];
  const email = typeof foundEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(foundEmail) ? foundEmail : null;
  contacts[url] = { jobUrl: url, profileUrl: poster,
    name: clean(profile?.fullName || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || detail.posterName, 100),
    email, checkedAt: new Date(now()).toISOString() };
  await atomicJson(contactsPath(config.dataRoot), contacts);
  state.set(key, Number(state.get(key) ?? 0) + 1);
  return { contact: contacts[url], cached: false };
}
