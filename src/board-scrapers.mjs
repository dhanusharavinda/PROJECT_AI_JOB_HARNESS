import { createHash } from 'node:crypto';
import { runPaidActor } from './apify-client.mjs';
import { boardVacancyKey, canonicalJobUrl } from './job-identity.mjs';
import { validateBoardSource } from './job-source-settings.mjs';
import { paid } from './linkedin-discovery.mjs';

export const boardActorIds = {
  irishjobs: 'blackfalcondata/irishjobs-scraper',
  indeed: 'kaix/indeed-scraper',
};

export function boardActorInput(source, options) {
  const validated = validateBoardSource(source, options);
  if (!validated) throw new Error('Check the saved job board settings in Config.');
  const { input } = validated;
  if (source === 'indeed') return { ...input, country: 'IE' };
  if (input.startUrls?.length) {
    delete input.query;
    delete input.location;
    delete input.county;
    delete input.radius;
  }
  if (input.county) delete input.location;
  if (!input.incrementalMode) return input;
  // Changing the search scope or admission settings should start a new baseline.
  const scope = Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)));
  const key = createHash('sha256').update(JSON.stringify([scope, [...validated.experienceLevels].sort()])).digest('hex');
  return { ...input, stateKey: 'career-ops-' + key.slice(0, 24), emitUnchanged: false, emitExpired: false };
}

function shortText(value, max = 250) {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replaceAll('\u2014', ',').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function description(text, html) {
  let raw = typeof text === 'string' ? text.trim() : '';
  if (!raw && typeof html === 'string') {
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    raw = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/?(?:br|p|div|li|h[1-6])\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (match, rawKey) => {
        const key = rawKey.toLowerCase();
        if (Object.hasOwn(entities, key)) return entities[key];
        const point = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
        return point >= 1 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
      });
  }
  return raw.replace(/\r\n?/g, '\n').split('\n').map(line => shortText(line, 30_000))
    .filter(Boolean).join('\n').slice(0, 30_000);
}

function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T[\d:.+-]+Z?)?$/.test(value)) return null;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) ? epoch : null;
}

function expired(validThrough, capturedAt) {
  const end = isoTime(validThrough);
  const capture = isoTime(capturedAt);
  return end !== null && capture !== null && (validThrough.length === 10 ? end + 86_400_000 : end) <= capture;
}

function resultLocation(place, country) {
  const namedCountry = shortText(country);
  if (namedCountry && !/^(?:IE|IRL|Ireland|Republic of Ireland|Éire)$/i.test(namedCountry)) return null;
  const label = shortText(place, 500);
  if (!namedCountry || /\bIreland\b/i.test(label)) return label;
  return [label, 'Ireland'].filter(Boolean).join(', ');
}

function irishJobUrl(value) {
  const raw = canonicalJobUrl(value);
  if (!raw) return null;
  const url = new URL(raw);
  if (!['www.irishjobs.ie', 'irishjobs.ie'].includes(url.hostname) || !boardVacancyKey(raw)) return null;
  return 'https://www.irishjobs.ie' + url.pathname;
}

function indeedJobKey(id, supplied) {
  const valid = key => typeof key === 'string' && /^[0-9a-f]{16}$/i.test(key);
  const url = canonicalJobUrl(supplied);
  let linked;
  if (url) {
    const { hostname, pathname, searchParams } = new URL(url);
    if (['www.indeed.com', 'ie.indeed.com', 'indeed.com'].includes(hostname) && pathname === '/viewjob') linked = searchParams.get('jk');
  }
  if (valid(id) && valid(linked) && id.toLowerCase() !== linked.toLowerCase()) return null;
  return valid(id) ? id.toLowerCase() : valid(linked) ? linked.toLowerCase() : null;
}

// Accept employer aliases only when the ATS exposes an identifiable vacancy.
// Search pages, signed click links and generic apply forms cannot identify a job.
function atsVacancy(value) {
  const raw = canonicalJobUrl(value);
  if (!raw) return null;
  const { hostname, port, pathname, searchParams } = new URL(raw);
  if (port) return null;
  const valid = /(^|\.)greenhouse\.io$/.test(hostname) && /\/jobs\/\d+$/.test(pathname)
    || /(^|\.)myworkdayjobs\.com$/.test(hostname) && /\/job\/(?:[^/]+\/)*[^/]+_[\w-]+$/i.test(pathname)
    || /(^|\.)lever\.co$/.test(hostname) && /^\/[^/]+\/[a-f\d-]{36}(?:\/apply)?$/i.test(pathname)
    || hostname === 'jobs.ashbyhq.com' && /^\/[^/]+\/[a-f\d-]{36}(?:\/application)?$/i.test(pathname)
    || hostname === 'jobs.smartrecruiters.com' && /^\/[^/]+\/\d+(?:-[^/]+)?$/.test(pathname)
    || hostname === 'apply.workable.com' && /^\/[^/]+\/j\/[\da-z]+(?:\/apply)?$/i.test(pathname)
    || /(^|\.)icims\.com$/.test(hostname) && /\/jobs\/\d+\/[^/]+(?:\/job)?$/.test(pathname)
    || /(^|\.)successfactors\.(?:com|eu)$/.test(hostname) && /^\d+$/.test(searchParams.get('career_job_req_id') ?? '');
  return valid ? raw.replace(/\/(?:apply|application)(?=\?|$)/, '') : null;
}

function statedYears(level, duration) {
  const values = [level, ...(Array.isArray(duration) ? duration : [])].map(value => shortText(value));
  const years = new Set(values.flatMap(value => {
    const match = /^(?:at least |minimum (?:of )?)?(\d{1,2})(?:\+|\s*[-–]\s*\d{1,2})?\s+years?(?: of experience)?$/i.exec(value);
    return match ? [Number(match[1])] : [];
  }));
  return years.size === 1 ? [...years][0] : undefined;
}

function irishJobsRow(row, capturedAt) {
  if (row.changeType === 'EXPIRED' || expired(row.validThrough ?? row.publishToDate, capturedAt)) return null;
  const html = row.descriptionHtml || (Array.isArray(row.textSections)
    ? row.textSections.map(section => section?.content).filter(part => typeof part === 'string').join('\n') : '');
  const seniorityLevel = shortText(row.seniorityLevel || row.experienceLevel);
  const posted = isoTime(row.datePosted) ?? isoTime(row.publishFromDate);
  return {
    portal: 'IrishJobs.ie', sourceUrl: irishJobUrl(row.canonicalUrl) || irishJobUrl(row.url), applyUrl: atsVacancy(row.applyUrl),
    title: shortText(row.title), company: shortText(row.company), location: resultLocation(row.location || row.locationDetail?.city, row.locationDetail?.country),
    jd: description(row.description || row.descriptionMarkdown, html), seniorityLevel, minimumYears: statedYears(seniorityLevel),
    postedAt: posted === null ? undefined : new Date(posted).toISOString().slice(0, 10),
  };
}

function indeedRow(row, capturedAt) {
  if (row.signals?.isExpired || row.signals?.jobPageExists === false || expired(row.dates?.validThrough, capturedAt)) return null;
  const key = indeedJobKey(row.id, row.urls?.indeed);
  const seniorityLevel = shortText(row.requirements?.experienceLevel);
  const location = row.location ?? {};
  const posted = isoTime(row.dates?.posted) ?? isoTime(row.dates?.onIndeed);
  return {
    portal: 'Indeed Ireland', sourceUrl: key && 'https://ie.indeed.com/viewjob?jk=' + key,
    applyUrl: [row.urls?.external, row.urls?.apply, row.apply?.url].map(atsVacancy).find(Boolean) || null,
    title: shortText(row.title?.text || row.title?.normalized), company: shortText(row.company?.name),
    location: resultLocation(location.formatted || location.formattedShort || location.city, location.country || location.countryName),
    jd: description(row.description?.text, row.description?.html), seniorityLevel, minimumYears: statedYears(seniorityLevel, row.requirements?.experienceDuration),
    postedAt: posted === null ? undefined : new Date(posted).toISOString().slice(0, 10),
  };
}

export function normalizeBoardJob(source, row, capturedAt = new Date().toISOString()) {
  if (!Object.hasOwn(boardActorIds, source) || !row || typeof row !== 'object') return null;
  const job = source === 'irishjobs' ? irishJobsRow(row, capturedAt) : indeedRow(row, capturedAt);
  if (!job?.sourceUrl || !job.title || !job.company || job.location === null) return null;
  return { ...job, source, capturedAt, url: job.applyUrl || job.sourceUrl };
}

export async function collectBoardJobs({ source, state, settings, token, options, now = Date.now, runActor = runPaidActor }) {
  const input = boardActorInput(source, options);
  const rows = await paid(state, settings, token, boardActorIds[source], input, runActor);
  const capturedAt = new Date(now()).toISOString();
  const jobs = rows.map(row => normalizeBoardJob(source, row, capturedAt)).filter(Boolean);
  return { jobs, fetched: rows.length, invalid: rows.length - jobs.length };
}
