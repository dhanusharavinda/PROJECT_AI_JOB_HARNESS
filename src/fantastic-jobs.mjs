import { canonicalJobUrl } from './state.mjs';
import { paid } from './linkedin-discovery.mjs';
import { runPaidActor } from './apify-client.mjs';

const text = (value, limit = 220) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('\u2014', ',').replace(/\s+/g, ' ').trim().slice(0, limit) : '';
const list = value => Array.isArray(value) ? value : value ? [value] : [];

function place(value) {
  if (typeof value === 'string') return text(value);
  const row = value?.address ?? value;
  const country = row?.country || row?.addressCountry;
  return [row?.city || row?.addressLocality, row?.admin || row?.addressRegion, country === 'IE' ? 'Ireland' : country]
    .map(part => text(part)).filter(Boolean).join(', ');
}

export function normalizeFantasticJob(row, capturedAt) {
  const url = canonicalJobUrl(row?.url);
  const title = text(row?.title);
  const company = text(row?.organization);
  if (!url || !title || !company) return null;
  const locations = [...new Set([...list(row.locations_derived), ...list(row.locations_raw), ...list(row.countries_derived),
    ...list(row.location_requirements)].map(place).filter(Boolean).map(value => value === 'IE' ? 'Ireland' : value))];
  const jd = text(row.description_text || text(row.description_html, 80_000).replace(/<[^>]*>/g, ' '), 30_000);
  return { url, title, company, location: locations.join(' / ').slice(0, 1200), jd, source: 'fantastic-jobs',
    portal: text(row.source), capturedAt, sourceUrl: url, seniorityRange: text(row.ai_experience_level, 12),
    postedAt: Number.isFinite(Date.parse(row.date_posted)) ? new Date(row.date_posted).toISOString().slice(0, 10) : undefined };
}

export async function collectFantasticJobs({ state, settings, token, input, now = Date.now, runActor = runPaidActor }) {
  const rows = await paid(state, settings, token, 'fantastic-jobs/career-site-job-listing-api', input, runActor);
  const captured = new Date(now()).toISOString();
  const jobs = rows.map(row => normalizeFantasticJob(row, captured)).filter(Boolean);
  return { jobs, fetched: rows.length, invalid: rows.length - jobs.length };
}
