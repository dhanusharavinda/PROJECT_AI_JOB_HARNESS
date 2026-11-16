import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runPaidActor } from './apify-client.mjs';
import { canonicalJobUrl } from './state.mjs';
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

async function paid(state, settings, token, actor, input, runActor) {
  const allowance = state.reserveApify(settings.monthlyCapUsd, settings.perRunCapUsd);
  if (!allowance) throw new Error('Apify monthly cap reached. Increase it in Events to resume scans.');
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
  if (!token) { summary.warnings.push('Set your Apify token in Events before enabling LinkedIn scans.'); return summary; }
  const tasks = [];
  if (jobsDue) tasks.push((async () => {
    state.set('last_linkedin_jobs_attempt', now());
    const input = {
      ...(settings.jobSearchUrls.length ? { urls: settings.jobSearchUrls } : { keywords: settings.jobKeywords, location: settings.jobLocation }),
      datePosted: settings.jobDatePosted, limitPerSource: settings.jobLimit,
      scrapeCompany: false, splitByLocation: false, autoConvertToAiSearch: true,
    };
    const items = await paid(state, settings, token, 'curious_coder/linkedin-jobs-scraper', input, runActor);
    const jobs = items.map(item => normalizeJob(item, new Date(now()).toISOString())).filter(Boolean);
    const scanModule = await import(pathToFileURL(join(config.careerOps, 'scan.mjs')).href);
    await scanModule.appendToPipeline(jobs.map(({ jd, posterProfileUrl, posterName, capturedAt, applyUrl, source, ...row }) => row));
    const status = state.get('linkedin_jobs_baseline') ? 'queued' : 'baseline';
    for (const job of jobs) {
      summary.jobs += state.add(job, status, now());
      state.attachJob(job);
    }
    state.set('linkedin_jobs_baseline', now());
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

export async function enrichTopJob({ config, state, telegram, now = Date.now, runActor = runPaidActor }) {
  const settings = readLinkedinSettings(config.dataRoot);
  if (!settings.profileEnabled) return false;
  const token = readApifyToken(config.dataRoot);
  if (!token) return false;
  const chosen = state.topProfileCandidate(settings.profilePercent, settings.profileMinScore, settings.profileMaxPerDay, now());
  if (!chosen) return false;
  const job = JSON.parse(chosen.payload);
  if (!profileUrl(job.posterProfileUrl)) return false;
  const items = await paid(state, settings, token, 'harvestapi/linkedin-profile-scraper', {
    profileScraperMode: 'Profile details + email search ($10 per 1k)',
    urls: [job.posterProfileUrl],
  }, runActor);
  const profile = items.find(item => profileUrl(item?.linkedinUrl) === profileUrl(job.posterProfileUrl)) ?? items[0];
  const foundEmail = profile?.email ?? profile?.emailAddress ?? profile?.emails?.[0];
  const email = typeof foundEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(foundEmail) ? foundEmail : null;
  const contacts = await readLinkedinContacts(config.dataRoot);
  contacts[job.url] = {
    jobUrl: job.url, profileUrl: job.posterProfileUrl, name: clean(profile?.fullName || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || job.posterName, 100),
    email, checkedAt: new Date(now()).toISOString(),
  };
  await atomicJson(contactsPath(config.dataRoot), contacts);
  state.markProfileEnriched(chosen.id, now());
  if (email && telegram) await telegram.sendText(`${clean(job.title, 90)} · ${clean(job.company, 70)}\nContact: ${clean(contacts[job.url].name, 80)} · ${email}\n${job.url}`);
  return true;
}
