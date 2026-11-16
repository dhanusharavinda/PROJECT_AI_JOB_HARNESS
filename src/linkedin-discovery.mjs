import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runPaidActor } from './apify-client.mjs';
import { canonicalJobUrl, jobIdentity } from './state.mjs';
import { makeCareerOps } from './career-ops.mjs';
import { postFilterKey, readApifyToken, readLinkedinSettings, buildPostSearchQueries, postSearchQueryLimit } from './linkedin-settings.mjs';
import { filterLinkedinPosts } from './linkedin-post-filter.mjs';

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
  const posted = typeof item?.postedAt === 'string' && /^\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?$/.test(item.postedAt)
    && Number.isFinite(Date.parse(item.postedAt)) ? new Date(item.postedAt).toISOString().slice(0, 10) : undefined;
  const applicants = typeof item?.applicantsCount === 'number' ? item.applicantsCount
    : typeof item?.applicantsCount === 'string' && /^\d+$/.test(item.applicantsCount) ? Number(item.applicantsCount) : null;
  return {
    url, title, company, location, jd, source: 'apify-linkedin-job', capturedAt,
    postedAt: posted, seniorityLevel: clean(item?.seniorityLevel, 100), employmentType: clean(item?.employmentType, 100),
    applicantsCount: Number.isSafeInteger(applicants) && applicants >= 0 ? applicants : null,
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
  if (!content) return null;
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

export function linkedinJobInput(settings) {
  const labels = { internship: 'internship', entry: 'entry level', associate: 'associate level', mid: 'mid level',
    senior: 'senior level', director: 'director level', executive: 'executive level' };
  const experience = settings.jobExperienceLevels.map(level => labels[level]);
  // The actor's current OpenAPI has no experience field. Supported keywords can
  // express preferences; LinkedIn decides how closely those preferences match.
  return {
    ...(settings.jobSearchUrls.length ? { urls: settings.jobSearchUrls } : {
      keywords: settings.jobKeywords + (experience.length ? `; experience levels: ${experience.join(' OR ')}` : ''),
      location: settings.jobLocation, datePosted: settings.jobDatePosted,
      ...(settings.jobGeoId ? { geoId: settings.jobGeoId } : {}),
      ...(settings.jobDistanceMiles !== null ? { distance: settings.jobDistanceMiles } : {}),
      under10Applicants: settings.jobUnder10Applicants, companyIds: settings.jobCompanyIds,
    }),
    limitPerSource: settings.jobLimit, scrapeCompany: false,
    splitByLocation: !settings.jobSearchUrls.length && settings.jobSplitIreland,
    ...(!settings.jobSearchUrls.length && settings.jobSplitIreland ? { splitCountry: 'IE' } : {}),
    autoConvertToAiSearch: settings.jobAutoConvertToAiSearch,
  };
}

export function linkedinPostInput(settings) {
  const searchQueries = buildPostSearchQueries(settings);
  if (searchQueries.some(query => !query.trim() || query.length > postSearchQueryLimit)) {
    throw new Error('Shorten the post queries or location keywords. Each combined search must be at most 1,000 characters.');
  }
  return {
    searchQueries, maxPosts: settings.postMaxPerQuery, postedLimit: settings.postPostedLimit,
    sortBy: settings.postSortBy, contentType: settings.postContentType,
    ...(settings.postAuthorUrls.length ? { authorUrls: settings.postAuthorUrls } : {}),
    ...(settings.postAuthorCompanies.length ? { authorsCompanies: settings.postAuthorCompanies } : {}),
    ...(settings.postAuthorKeywords ? { authorKeywords: settings.postAuthorKeywords } : {}),
    ...(settings.postMentioningCompanies.length ? { mentioningCompany: settings.postMentioningCompanies } : {}),
    profileScraperMode: 'short', scrapeComments: false, scrapeReactions: false,
  };
}

export async function scanLinkedinSources({ config, state, now = Date.now, runActor = runPaidActor, runPostModel, force = false,
  sources = ['jobs', 'posts'] }) {
  const settings = readLinkedinSettings(config.dataRoot);
  const token = readApifyToken(config.dataRoot);
  const summary = { jobs: 0, posts: 0, postsAccepted: 0, postsReview: 0, postsRejected: 0, warnings: [] };
  const due = (key, enabled, minutes) => enabled && (force || !state.get(key) || now() - Number(state.get(key)) >= minutes * 60_000);
  const jobsDue = sources.includes('jobs') && due('last_linkedin_jobs_attempt', settings.jobsEnabled, settings.jobIntervalMinutes);
  const postsDue = sources.includes('posts') && due('last_linkedin_posts_attempt', settings.postsEnabled, settings.postIntervalMinutes);
  if (!jobsDue && !postsDue) return summary;
  const receipt = { startedAt: new Date(now()).toISOString(), finishedAt: null, sources,
    jobs: { due: jobsDue, attempted: false, completed: false, fetched: 0, admitted: 0 },
    posts: { due: postsDue, attempted: false, completed: false, fetched: 0, added: 0, accepted: 0, review: 0, rejected: 0 },
    warnings: summary.warnings };
  const saveReceipt = async () => { receipt.finishedAt = new Date(now()).toISOString();
    await atomicJson(join(config.dataRoot, '.harness', 'linkedin-scan-status.json'), receipt); };
  if (!token) { summary.warnings.push('Set your Apify token in Config before enabling LinkedIn scans.'); await saveReceipt(); return summary; }
  const tasks = [];
  if (jobsDue) tasks.push((async () => {
    state.set('last_linkedin_jobs_attempt', now());
    receipt.jobs.attempted = true;
    const input = linkedinJobInput(settings);
    const items = await paid(state, settings, token, 'curious_coder/linkedin-jobs-scraper', input, runActor);
    receipt.jobs.fetched = items.length;
    const { isAggregatorUrl, canonicalJobKey } = await import(pathToFileURL(join(config.careerOps, 'url-key.mjs')).href);
    const jobs = items.map(item => normalizeJob(item, new Date(now()).toISOString())).filter(Boolean).map(job => {
      const apply = job.applyUrl && new URL(job.applyUrl);
      const direct = apply && !isAggregatorUrl(apply.href) && apply.pathname !== '/'
        && !/(?:^|\/)(?:login|signin|auth|search)(?:\/|$)/i.test(apply.pathname);
      return { ...job, sourceUrl: job.url, url: direct ? job.applyUrl : job.url };
    });
    const careerOps = makeCareerOps(config);
    const before = new Set((await careerOps.readPending()).map(job => canonicalJobKey(job.url)));
    const scanModule = await import(pathToFileURL(join(config.careerOps, 'scan.mjs')).href);
    const paths = { pipelinePath: join(config.dataRoot, 'data', 'pipeline.md'),
      scanHistoryPath: join(config.dataRoot, 'data', 'scan-history.tsv'),
      applicationsPath: join(config.dataRoot, 'data', 'applications.md') };
    const { seen, identityPromotableUrls } = scanModule.loadSeenUrls({}, paths);
    const batchKeys = new Set();
    const unseen = jobs.filter(job => {
      const key = canonicalJobKey(job.url);
      if (batchKeys.has(key) || scanModule.isOfferSeen(job, seen, identityPromotableUrls)) return false;
      batchKeys.add(key); return true;
    });
    receipt.jobs.eligible = jobs.length;
    receipt.jobs.duplicates = jobs.length - unseen.length;
    await scanModule.appendToPipeline(unseen.map(({ jd, posterProfileUrl, posterName, capturedAt, applyUrl,
      companyLinkedinUrl, companyWebsite, source, postedAt, ...row }) => ({ ...row,
      postedAt: postedAt ? Date.parse(postedAt) : undefined })), paths);
    const after = new Set((await careerOps.readPending()).map(job => canonicalJobKey(job.url)));
    const details = await readLinkedinJobDetails(config.dataRoot);
    for (const job of jobs) {
      const detail = { title: job.title, company: job.company, companyLinkedinUrl: job.companyLinkedinUrl,
        companyWebsite: job.companyWebsite, posterProfileUrl: job.posterProfileUrl, posterName: job.posterName,
        seniorityLevel: job.seniorityLevel, employmentType: job.employmentType, applicantsCount: job.applicantsCount,
        sourceUrl: job.sourceUrl, jobUrl: job.url, capturedAt: job.capturedAt };
      details[job.url] = detail;
      details[job.sourceUrl] = detail;
      const key = canonicalJobKey(job.url);
      if (after.has(key) && !before.has(key)) summary.jobs += state.add(job, 'queued', now());
      state.attachJob(job);
    }
    await atomicJson(detailsPath(config.dataRoot), details);
    receipt.jobs.admitted = summary.jobs;
    receipt.jobs.completed = true;
  })().catch(error => { summary.warnings.push(`LinkedIn jobs: ${clean(error.message, 180)}`); }));
  if (postsDue) tasks.push((async () => {
    state.set('last_linkedin_posts_attempt', now());
    receipt.posts.attempted = true;
    const input = linkedinPostInput(settings);
    receipt.posts.searchByLocation = settings.postSearchByLocation;
    receipt.posts.searchQueries = input.searchQueries;
    const items = await paid(state, settings, token, 'harvestapi/linkedin-post-search', input, runActor);
    receipt.posts.fetched = items.length;
    const previous = await readLinkedinPosts(config.dataRoot);
    const known = new Map(previous.map(post => [post.id, post]));
    for (const item of items) {
      const post = normalizePost(item, settings, new Date(now()).toISOString());
      if (!post) continue;
      if (!known.has(post.id)) summary.posts++;
      known.set(post.id, { ...post, classification: known.get(post.id)?.classification,
        firstSeen: known.get(post.id)?.firstSeen ?? post.firstSeen });
    }
    const filtered = await filterLinkedinPosts({ posts: [...known.values()].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen)),
      settings, config, now, runModel: runPostModel });
    summary.warnings.push(...filtered.warnings);
    for (const post of filtered.posts) {
      const field = { accepted: 'postsAccepted', review: 'postsReview', rejected: 'postsRejected' }[post.classification.status];
      if (field) summary[field]++;
    }
    await atomicJson(postsPath(config.dataRoot), filtered.posts);
    Object.assign(receipt.posts, { completed: true, added: summary.posts, accepted: summary.postsAccepted,
      review: summary.postsReview, rejected: summary.postsRejected });
  })().catch(error => { summary.warnings.push(`LinkedIn posts: ${clean(error.message, 180)}`); }));
  await Promise.all(tasks);
  await saveReceipt();
  return summary;
}

export async function reclassifyLinkedinPosts({ config, runPostModel, now = Date.now }) {
  const settings = readLinkedinSettings(config.dataRoot);
  const saved = await readLinkedinPosts(config.dataRoot);
  const summary = { operation: 'filter-saved-posts', startedAt: new Date(now()).toISOString(), finishedAt: null,
    provider: settings.postAiEnabled ? settings.postAiProvider : null, model: settings.postAiEnabled ? settings.postAiModel : null,
    aiEnabled: settings.postAiEnabled, locationKeywordFilter: settings.postLocationKeywordFilter, total: saved.length, attempted: 0,
    reused: 0, accepted: 0, review: 0, rejected: 0, pending: 0, warnings: [] };
  summary.reused = saved.filter(post => post.classification?.key === postFilterKey(post, settings)
    && !post.classification.retryable).length;
  const filtered = await filterLinkedinPosts({ posts: saved, settings, config, now, runModel: runPostModel });
  summary.attempted = filtered.classified;
  summary.warnings.push(...filtered.warnings.map(message => ({ code: 'ai_filter_failed', message })));
  for (const post of filtered.posts) {
    summary[post.classification.status]++;
    if (post.classification.retryable) summary.pending++;
  }
  if (summary.pending && !summary.warnings.length) summary.warnings.push({ code: 'batch_pending',
    message: `${summary.pending} posts are waiting for a later batch. Recheck saved posts again to continue.` });
  await atomicJson(postsPath(config.dataRoot), filtered.posts);
  summary.finishedAt = new Date(now()).toISOString();
  // A model-only review must never look like fresh collection or reset its timers.
  await atomicJson(join(config.dataRoot, '.harness', 'linkedin-filter-status.json'), summary);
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
