import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { jobIdentity } from './state.mjs';
import { boardVacancyKey } from './job-identity.mjs';
import { linkedinDefaults, readLinkedinSettings } from './linkedin-settings.mjs';
import { jobSourceDefaults, readJobSourceSettings } from './job-source-settings.mjs';
import { queueDiscoveryEvaluations } from './discovery-evaluations.mjs';

const defaultWatchlist = fileURLToPath(new URL('../config/ireland-watchlist.yml', import.meta.url));
const fold = value => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sourceName = { employer: 'employer', broad: 'broad-ats', linkedin: 'apify-linkedin-job', fantastic: 'fantastic-jobs', irishjobs: 'irishjobs', indeed: 'indeed' };

export function experienceMatches(job, levels) {
  if (!levels?.length) return true;
  const title = fold(job.title);
  const label = fold(job.seniorityLevel);
  const bands = [
    ['executive', /\b(chief|vp|vice president|executive director)\b/],
    ['director', /\b(director|head of)\b/],
    ['senior', /\b(senior|sr|lead|principal|staff|distinguished|engineering manager|manager of engineering)\b/],
    ['internship', /\b(intern|internship|placement)\b/],
    ['entry', /\b(junior|jr|entry|graduate|new grad|apprentice|(?:engineer|scientist|developer) i)\b/],
    ['associate', /\bassociate\b/],
    ['mid', /\b(mid|intermediate)\b/],
  ];
  const titleBand = bands.find(([, pattern]) => pattern.test(title))?.[0];
  const includesSenior = ['senior', 'director', 'executive'].some(level => levels.includes(level));
  if (Number.isFinite(job.minimumYears) && !includesSenior && job.minimumYears > (levels.includes('mid') ? 5 : 3)) return false;
  if (titleBand) return levels.includes(titleBand);
  if (Number.isFinite(job.minimumYears) && job.minimumYears <= 3) {
    if (job.minimumYears <= 2 && (levels.includes('entry') || levels.includes('associate'))) return true;
    if (job.minimumYears >= 2 && levels.includes('mid')) return true;
  }
  if (/\bmid senior\b/.test(label)) return levels.includes('mid') || levels.includes('senior');
  const labeled = bands.find(([, pattern]) => pattern.test(label))?.[0] ?? (label === 'executive' ? 'executive' : null);
  return !labeled || levels.includes(labeled);
}

function searchTerms(query) {
  return String(query ?? '').split(/\s+OR\s+/i).map(value => value.replace(/[()"]/g, '').trim()).filter(Boolean);
}

// Only expand the shipped AI/ML search. A custom title query or saved URL is
// a deliberate scope, and explicit negative titles always take precedence.
export function relatedAiRole(job) {
  const title = fold(job.title);
  if (/\b(?:sales|marketing|recruiter|account executive|ambassador|tutor)\b/.test(title)) return false;
  const aiDomain = /\b(?:ai|ml|nlp|llm|machine learning|artificial intelligence|deep learning|natural language processing|computer vision|reinforcement learning)\b/;
  const technicalRole = /\b(?:engineer|developer|scientist|researcher|intern|internship|graduate|apprentice)\b/;
  if (technicalRole.test(title) && aiDomain.test(title)) return true;
  if (/\bdata (?:scientist|science)\b/.test(title)
    && /\b(?:junior|associate|intern|internship|entry|graduate|apprentice|scientist i)\b/.test(title)) return true;
  if (!/\b(?:(?:software|data|python|platform|research) (?:engineer|developer|scientist)|data science|applied scientist)\b/.test(title)) return false;
  // Require an action assigned to the applicant and a concrete ML task in
  // that same clause. Company/product boilerplate frequently mentions AI.
  const task = /\b(?:build|develop|deploy|implement|train|fine[ -]?tune|evaluate|optimise|optimize|design)\b.{0,90}\b(?:machine learning (?:model|system|pipeline)s?|ml (?:model|system|pipeline)s?|predictive models?|neural networks?|language models?|model inference|retrieval augmented generation|embeddings?|llms?|computer vision models?)\b/i;
  return String(job.jd ?? '').split(/[.!?;\n•]+/).some(clause => {
    const duties = clause.trim().replace(/^(?:responsibilities|what you(?:'ll| will) do)\s*:\s*/i, '').replace(/^[-*]\s*/, '');
    return /^(?:you (?:will|would|can expect to)|you['’]ll|build|develop|deploy|implement|train|fine[ -]?tune|evaluate|optimise|optimize|design)\b/i.test(duties) && task.test(duties);
  });
}

export function linkedinRoleGate(scan, watch, linkedin) {
  const sourceTerms = linkedin.jobSearchUrls.flatMap(url => searchTerms(new URL(url).searchParams.get('keywords')));
  const expandDefault = !linkedin.jobSearchUrls.length && fold(linkedin.jobKeywords) === fold(linkedinDefaults.jobKeywords);
  const includeWatch = expandDefault || (linkedin.jobSearchUrls.length > 0 && !sourceTerms.length);
  const negative = watch.title_filter?.negative ?? [];
  const byTitle = scan.buildTitleFilter({ negative, positive: [
    ...(includeWatch ? watch.title_filter?.positive ?? [] : []), ...(sourceTerms.length ? sourceTerms : searchTerms(linkedin.jobKeywords)),
  ] });
  const allowed = scan.buildTitleFilter({ negative });
  return job => byTitle(job.title) || (expandDefault && allowed(job.title) && relatedAiRole(job));
}

export function statedMinimumYears(job, parseYearsRequirement) {
  const parsed = job.jd ? parseYearsRequirement(job.jd) : null;
  const structured = Number.isSafeInteger(job.minimumYears) && job.minimumYears >= 0 ? job.minimumYears : null;
  return parsed?.status === 'stated' && parsed.confident ? Math.max(parsed.min, structured ?? 0) : structured;
}

export function verifiedIrishLocation(location) {
  const evidence = String(location ?? '').replace(/\bnorthern ireland\b/ig, '')
    .replace(/\bdublin,\s*(?:oh(?:io)?|ca(?:lifornia)?|georgia|virginia|texas|pennsylvania)(?=\b)/ig, '');
  return /\b(?:ireland|éire|dublin|cork|galway|limerick|waterford|sligo|kilkenny|athlone|maynooth|letterkenny|donegal|louth|kildare|wexford|wicklow|carlow|clare|mayo|kerry|westmeath|meath|offaly|laois|leitrim|roscommon|tipperary|monaghan|cavan|longford)\b/i.test(evidence);
}

export async function admitJobCandidates({ config, state, batches, now = Date.now, runStartedAt, addedUrls = [] }) {
  const counts = Object.fromEntries(batches.map(batch => [batch.id, { added: 0, eligible: 0, duplicates: 0, rejected: 0, blocked: 0, limited: 0, reasons: {} }]));
  if (!batches.some(batch => batch.jobs.length)) return counts;
  const load = file => import(pathToFileURL(join(config.careerOps, file)).href);
  const [scan, { loadYaml }, { parseInbox }, { resolveTrackerPath }, { parseYearsRequirement }] = await Promise.all([
    load('scan.mjs'), load('lib/yaml-document.mjs'), load('web/src/lib/pipeline-table.mjs'), load('path-resolver.mjs'), load('jd-years.mjs'),
  ]);
  const watch = loadYaml(await readFile(config.fastPortals || defaultWatchlist, 'utf8')) ?? {};
  const linkedin = readLinkedinSettings(config.dataRoot);
  const settings = readJobSourceSettings(config.dataRoot);
  const linkedinAccepts = linkedinRoleGate(scan, watch, linkedin);
  const titleGate = (terms, exclusions = [], includeWatch = true) => scan.buildTitleFilter({
    positive: [...(includeWatch ? watch.title_filter?.positive ?? [] : []), ...terms],
    negative: [...(watch.title_filter?.negative ?? []), ...exclusions],
  });
  const fantasticRelated = JSON.stringify(settings.fantastic.input.titleSearch) === JSON.stringify(jobSourceDefaults.fantastic.input.titleSearch);
  const fantasticTerms = settings.fantastic.input.titleSearch ?? [];
  const fantasticTitle = titleGate(fantasticTerms, settings.fantastic.input.titleExclusionSearch, fantasticRelated || !fantasticTerms.length);
  const negativeGate = terms => scan.buildTitleFilter({ negative: [...(watch.title_filter?.negative ?? []), ...terms] });
  const fantasticAllowed = negativeGate(settings.fantastic.input.titleExclusionSearch ?? []);
  const boardTitle = scan.buildTitleFilter(watch.title_filter ?? {});
  const boardAllowed = negativeGate([]);
  const paths = { pipelinePath: join(config.dataRoot, 'data', 'pipeline.md'),
    scanHistoryPath: join(config.dataRoot, 'data', 'scan-history.tsv'), applicationsPath: resolveTrackerPath(config.dataRoot) };
  await mkdir(join(config.dataRoot, 'data'), { recursive: true });
  const policy = scan.scanHistoryPolicy(watch);
  const { seen, identityPromotableUrls } = scan.loadSeenUrls(policy, paths);
  // Older tracker and scan-history entries can have a previous IrishJobs slug.
  const seenBoardKeys = new Set([...seen].map(boardVacancyKey).filter(Boolean));
  const readBoard = async () => parseInbox(await readFile(paths.pipelinePath, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  }));
  const before = await readBoard();
  const keysFor = url => [jobIdentity(url), scan.seenJobKey(url), boardVacancyKey(url)].filter(Boolean);
  const destinations = new Map(before.flatMap(row => keysFor(row.url).map(key => [key, row.url])));
  const priorKeys = new Set(destinations.keys());
  const pending = new Map();
  const observed = [];
  for (const batch of batches) {
    const stats = counts[batch.id];
    const board = batch.id === 'irishjobs' || batch.id === 'indeed';
    const ranked = batch.jobs.map(input => {
      const minimumYears = statedMinimumYears(input, parseYearsRequirement);
      const early = /\b(?:entry|junior|graduate|associate|intern|internship|new grad|(?:engineer|scientist|developer) i)\b/i.test(input.title)
        || /^(?:entry level|associate|internship)$/i.test(input.seniorityLevel ?? '') || input.seniorityRange === '0-2';
      const rank = early || (minimumYears !== null && minimumYears <= 3) ? 0 : 1;
      return { input: { ...input, ...(minimumYears !== null ? { minimumYears } : {}) }, rank };
    }).sort((a, b) => a.rank - b.rank || String(b.input.postedAt ?? '').localeCompare(String(a.input.postedAt ?? '')));
    let accepted = 0;
    for (const { input } of ranked) {
      const job = { ...input, source: input.source || sourceName[batch.id] };
      const keys = [...new Set([job.url, job.sourceUrl, job.applyUrl].filter(Boolean).flatMap(keysFor))];
      const direct = keys.map(key => destinations.get(key) || state.get('discovery-alias:' + key)).find(Boolean);
      let reason;
      if (state.isJobBlocked?.(job) || (direct && state.isJobBlocked?.({ ...job, url: direct }))) reason = 'blocked';
      else if (!keys.length || !job.company || !job.title) reason = 'incomplete';
      else if (!verifiedIrishLocation(job.location)) reason = 'location';
      else if (batch.id === 'linkedin' && !linkedinAccepts(job)) reason = 'title';
      else if (board && !boardTitle(job.title) && !(boardAllowed(job.title) && relatedAiRole(job))) reason = 'title';
      else if (batch.id === 'fantastic' && !fantasticTitle(job.title)
        && !(fantasticRelated && fantasticAllowed(job.title) && relatedAiRole(job))) reason = 'title';
      else if (batch.id !== 'fantastic' && !experienceMatches(job, batch.id === 'linkedin' ? linkedin.jobExperienceLevels : settings[batch.id].experienceLevels)) reason = 'experience';
      else if (batch.id === 'fantastic') {
        const bands = settings.fantastic.input.aiExperienceLevelFilter ?? [];
        if (bands.length && job.seniorityRange && !bands.includes(job.seniorityRange)) reason = 'experience';
        else if (bands.length && !bands.includes('5-10') && !bands.includes('10+')
          && !experienceMatches(job, ['internship', 'entry', 'associate', ...(bands.includes('2-5') ? ['mid'] : [])])) reason = 'experience';
      }
      else if (batch.id === 'linkedin' && linkedin.jobUnder10Applicants && Number.isFinite(job.applicantsCount) && job.applicantsCount >= 10) reason = 'applicants';
      if (reason) {
        stats.rejected++;
        stats.reasons[reason] = (stats.reasons[reason] ?? 0) + 1;
        if (reason === 'blocked') stats.blocked++;
        continue;
      }
      stats.eligible++;
      const destination = direct || job.url;
      const inRegistry = scan.isOfferSeen({ ...job, url: destination }, seen, identityPromotableUrls)
        || keys.some(key => seen.has(key) || seenBoardKeys.has(key));
      // Persistent aliases only identify the destination. The live inbox/history
      // controls whether a previously seen posting may be re-admitted.
      const key = jobIdentity(destination);
      if (inRegistry || pending.has(key) || priorKeys.has(key)) stats.duplicates++;
      else if (accepted >= batch.limit) { stats.limited++; continue; }
      else {
        accepted++;
        pending.set(key, { job: { ...job, url: destination }, batch });
      }
      for (const alias of keys) destinations.set(alias, destination);
      observed.push({ job, destination, batch, keys });
    }
  }
  const asOffer = job => ({ ...job, source: job.portal || job.source, description: job.jd,
    postedAt: job.postedAt ? Date.parse(job.postedAt) : undefined });
  await scan.appendToPipeline([...pending.values()].map(({ job }) => asOffer(job)), { ...paths, historyPolicy: policy });
  const after = new Set((await readBoard()).map(row => jobIdentity(row.url)));
  const captured = [];
  for (const [key, { job, batch }] of pending) {
    if (!after.has(key)) { counts[batch.id].duplicates++; continue; }
    state.add(job, batch.status ?? 'queued', now());
    if (batch.status !== 'baseline') {
      if (runStartedAt) state.set('discovery-run:' + key, runStartedAt);
      addedUrls.push(job.url);
    }
    counts[batch.id].added++;
    captured.push(asOffer(job));
  }
  queueDiscoveryEvaluations({ state, config, urls: addedUrls, runStartedAt });
  const date = new Date(now()).toISOString().slice(0, 10);
  if (captured.length) await scan.appendToScanHistory(captured, date, 'added', { historyPath: paths.scanHistoryPath, historyPolicy: policy });
  for (const { job, destination, batch, keys } of observed) {
    const key = jobIdentity(destination);
    const records = JSON.parse(state.get('discovery-sources:' + key) || '[]');
    const sourceUrl = job.sourceUrl || job.url;
    if (!records.some(row => row.source === batch.id && row.url === sourceUrl)) records.push({ source: batch.id, url: sourceUrl });
    state.set('discovery-sources:' + key, JSON.stringify(records));
    for (const alias of keys) state.set('discovery-alias:' + alias, destination);
    if (after.has(key)) {
      const supplied = Object.fromEntries(Object.entries(job).filter(([, value]) => value !== undefined && value !== null && value !== ''));
      if (supplied.jd && (batch.id === 'irishjobs' || batch.id === 'indeed')) supplied.capturedForUrl = destination;
      // A search-only duplicate must not relabel or refresh an earlier full JD.
      if (!supplied.jd && state.captureForEvaluation(destination)?.jd) {
        delete supplied.capturedAt;
        delete supplied.portal;
        delete supplied.source;
        delete supplied.sourceUrl;
      }
      state.attachJob({ ...supplied, url: destination, sources: records });
    }
    if (batch.onObserved) await batch.onObserved(job, destination);
  }
  return counts;
}
