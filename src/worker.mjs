import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { canonicalJobUrl } from './state.mjs';
import { intervalFor } from './job-settings.mjs';
import { scanLinkedinSources } from './linkedin-discovery.mjs';
import { runJobPipeline } from './job-pipeline.mjs';
import { readLinkedinSettings } from './linkedin-settings.mjs';
import { readJobSourceSettings } from './job-source-settings.mjs';
import { evaluationUsageHooks } from './discovery-evaluations.mjs';

const minute = 60_000;

function oneLine(value, fallback = '') {
  return String(value || fallback).replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('\u2014', ',').trim().slice(0, 250);
}

function jobMessage(job, result) {
  const title = oneLine(result.title || job.title, 'AI job');
  return [[title, result.company || job.company, result.location || job.location, result.score == null ? '' : `${result.score}/5`]
    .map(value => oneLine(value).slice(0, 95)).filter(Boolean).join(' · '), result.url || job.url].join('\n');
}

async function checkPdf(pdf, dataRoot) {
  if (!pdf || !isAbsolute(pdf) || !/\.pdf$/i.test(pdf)) throw new Error('Invalid Career Ops PDF path');
  const pathFromRoot = relative(await realpath(join(dataRoot, 'output')), await realpath(pdf));
  if (!pathFromRoot || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot)) {
    throw new Error('Invalid Career Ops PDF path');
  }
  if (!(await stat(pdf)).isFile()) throw new Error('Career Ops PDF is missing');
}

export async function runTick({ config, state, careerOps, telegram, gmail, scanOnly = false, scheduled = false, now = Date.now, collectBoard }) {
  const summary = { discovered: 0, baseline: 0, linkedinJobs: 0, hiringPosts: 0, prepared: 0, delivered: 0, review: 0, skipped: 0, problems: [], warnings: [] };
  if (!state.acquire('tick')) return { ...summary, busy: true };
  const record = (job, status) => {
    const added = state.add(job, status, now());
    summary[status === 'baseline' ? 'baseline' : 'discovered'] += added;
  };
  const scan = async sources => {
    const result = await runJobPipeline({ config, state, careerOps, now, sources, collectBoard, lockHeld: true, scheduled: true,
      employerStatus: state.get('fast_baseline') ? 'queued' : 'baseline', broadStatus: state.get('broad_baseline') ? 'queued' : 'baseline' });
    for (const [id, key] of [['employer', 'fast_baseline'], ['broad', 'broad_baseline']]) {
      if (!sources.includes(id)) continue;
      summary[state.get(key) ? 'discovered' : 'baseline'] += result[id].added;
      if (result[id].status === 'complete' || (id === 'broad' && result[id].added)) state.set(key, now());
    }
    summary.linkedinJobs += result.linkedin.added;
    for (const id of ['linkedin', 'fantastic', 'irishjobs', 'indeed']) {
      summary.discovered += result[id].added;
      summary.problems.push(...result[id].warnings);
      if (result[id].status === 'blocked') summary.warnings.push(id + ': ' + result[id].reason);
    }
    summary.warnings.push(...result.broad.warnings);
    summary.problems.push(...result.employer.warnings);
  };
  const fail = (row, error, status) => {
    const attempts = row.attempts + 1;
    const reason = oneLine(error.message || error, 'Unknown failure');
    state.result(row.id, {
      status: attempts < config.maxAttempts ? status : 'failed',
      pdf: status === 'delivery' ? row.pdf : null,
      score: row.score,
      reason,
      nextAttempt: now() + Math.min(60, 5 * 2 ** (attempts - 1)) * minute
    });
    summary.problems.push(reason);
  };
  const sendDocuments = async (row, result) => {
    try {
      const title = oneLine(result.title || row.job.title, 'AI job').slice(0, 95);
      const link = state.employerUrl(row.id) || canonicalJobUrl(result.url || row.job.url) || row.job.url;
      const paths = JSON.parse(state.get(`documents:${row.id}`) ?? '{}');
      for (const [key, label] of [['pdf', 'CV ready'], ['coverPdf', 'Cover letter ready']]) {
        const file = paths[key] || result[key];
        if (!file || state.get(`delivered:${key}:${row.id}`)) continue;
        await checkPdf(file, config.dataRoot);
        await telegram.sendPdf(file, `${label} · ${title}\n${link}`);
        state.set(`delivered:${key}:${row.id}`, now());
      }
      state.result(row.id, { ...result, status: 'sent' });
      summary.delivered++;
    } catch (error) {
      fail({ ...row, pdf: result.pdf, score: result.score }, error, 'delivery');
    }
  };
  try {
    const hadBaseline = Boolean(state.get('fast_baseline'));
    for (const job of await careerOps.readPending()) record(job, hadBaseline ? 'queued' : 'baseline');

    const collect = async (source, enabled, fetch, summaryKey) => {
      if (!gmail || scanOnly || !enabled) return;
      const key = `last_${source}_attempt`;
      const lastChecked = Number(state.get(key) || 0);
      if (now() - lastChecked < config.gmail.intervalMinutes * minute) return;
      state.set(key, now());
      try {
        const result = await fetch();
        summary[summaryKey] = result.count;
        summary.warnings.push(...result.problems);
      } catch (error) {
        summary.warnings.push(`${source}: ${oneLine(error.message)}`);
      }
    };
    await collect('gmail', config.gmail?.enabled, () => gmail.collectAlerts(), 'gmailFiles');

    let alertProblems;
    try {
      const imported = await careerOps.importAlerts();
      const pending = new Map((await careerOps.readPending()).map(job => [canonicalJobUrl(job.url), job]));
      for (const url of imported.urls) record(pending.get(canonicalJobUrl(url)) ?? { url }, 'queued');
      alertProblems = imported.problems;
    } catch (error) {
      alertProblems = [error.message];
    }
    summary.problems.push(...alertProblems);
    const sourceSettings = readJobSourceSettings(config.dataRoot);
    const linkedinSettings = readLinkedinSettings(config.dataRoot);
    const due = (key, minutes) => !state.get(key) || now() - Number(state.get(key)) >= minutes * minute;
    const cadence = intervalFor(config, now());
    const sources = [];
    if (sourceSettings.employer.enabled && (!scheduled || due('last_fast_attempt', cadence))) sources.push('employer');
    if (sourceSettings.broad?.scheduled && due('last_broad_attempt', sourceSettings.broad.intervalMinutes ?? config.broadEveryMinutes)) sources.push('broad');
    if (!scanOnly && linkedinSettings.jobsEnabled && due('last_linkedin_jobs_attempt', linkedinSettings.jobIntervalMinutes)) sources.push('linkedin');
    if (!scanOnly && sourceSettings.fantastic.enabled && due('last_fantastic_attempt', cadence)) sources.push('fantastic');
    for (const id of ['irishjobs', 'indeed']) {
      const board = sourceSettings[id];
      if (!scanOnly && board.enabled && board.scheduled && due('last_' + id + '_attempt', board.intervalMinutes)) sources.push(id);
    }
    if (sources.length) {
      try { await scan(sources); } catch (error) { summary.problems.push(oneLine(error.message)); }
    }

    if (!scanOnly) {
      try {
        const linkedin = await scanLinkedinSources({ config, state, now, sources: ['posts'] });
        summary.hiringPosts = linkedin.posts;
        summary.warnings.push(...linkedin.warnings);
      } catch (error) {
        summary.warnings.push(`LinkedIn discovery: ${oneLine(error.message)}`);
      }
    }

    if (!scanOnly) {
      for (let index = 0; index < config.jobsPerTick; index++) {
        const row = state.next(now());
        if (!row) break;
        state.attempt(row.id);
        if (row.status === 'delivery') {
          await sendDocuments(row, { pdf: row.pdf, score: row.score });
          continue;
        }
        try {
          const result = await careerOps.prepare(row.job, {
            beforeEvaluate: url => state.claimEmployerUrl(row.id, url),
            isBlocked: job => state.isJobBlocked?.(job) || false,
            usage: state.startEvaluationModelCall ? evaluationUsageHooks(state, row.id) : undefined,
            reserveDraft: () => {
              const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin', dateStyle: 'short' }).format(now());
              const key = `drafts:${day}`;
              const ids = JSON.parse(state.get(key) ?? '[]');
              if (ids.includes(row.id)) return true;
              if (ids.length >= (config.dailyLimit ?? 5)) return false;
              state.set(key, JSON.stringify([...ids, row.id]));
              return true;
            },
            onMatch: async match => {
              if (row.alert_sent) return;
              try {
                await telegram.sendText(jobMessage(row.job, match));
                state.markAlert(row.id);
              } catch (error) {
                throw new Error(`Initial alert: ${oneLine(error.message)}`);
              }
            }
          });
          if (result.status === 'ready') {
            state.set(`documents:${row.id}`, JSON.stringify({ pdf: result.pdf, coverPdf: result.coverPdf }));
            state.result(row.id, { ...result, status: 'delivery' });
            summary.prepared++;
            await sendDocuments(row, result);
          } else {
            state.result(row.id, result);
            if (result.status === 'review' || result.status === 'skip') {
              summary[result.status === 'review' ? 'review' : 'skipped']++;
            }
          }
        } catch (error) {
          fail(row, error, 'retry');
        }
      }
    }

    await collect('eventbrite', config.gmail?.eventbriteEnabled, () => gmail.collectEventbrite(), 'eventbriteFiles');
    state.set('last_tick', now());
    state.set('last_summary', JSON.stringify(summary));
    return summary;
  } finally {
    state.release('tick');
  }
}
