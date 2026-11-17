import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveCodeRoot } from '@/lib/core/code-root.mjs';
import { DatabaseSync } from 'node:sqlite';
import { openState } from '@/lib/harness-state.mjs';
import { readMachineSummary } from '@/lib/machine-summary.mjs';
import { careerOpsRoot, readApplications, readInbox, requestReportReader, pdfReadyForReport, pdfPathStatusForReport, isRegularContainedFile } from '@/lib/career-ops';
import * as archivePatterns from '@/lib/native-jd-archive.mjs';
import { resolveTailoredCover } from '@/lib/apply/cover';
import { reportNumberFor } from '@/lib/apply-checklist.mjs';
import { canonicalJobKey } from '@/lib/core/url-key.mjs';
import { canonicalizeStatus } from '@/lib/core/states';
import { archivedJd, cleanCopy, explicitSeniority, extractSkills, shortVerdict, stageFor } from '@/lib/job-evidence.mjs';

export type BoardJob = {
  id: string; postingKey: string; row: string | null; report: string | null; company: string; role: string; url: string;
  location: string; status: string; stage: string; score: number | null; postedAt: string | null;
  seniority: string; skills: {name: string; quote: string}[]; evidenceSource: string;
  fit: string; sharedSkills: string[]; cvReady: boolean; coverReady: boolean; coverHref: string | null; detailHref: string | null;
  flagged?: boolean; rejected?: boolean; previousStage?: string; archivedDecision?: boolean;
  sourceUrl?: string; applyUrl?: string;
  minimumYears?: number | null;
  assessment?: {strength: string; gap: string; hardStops: string[]; verify: string[]};
  evaluation?: {status: string; reason: string};
};
function readOptional(file: string) { try { return readFileSync(file, 'utf8'); } catch { return ''; } }
function urlFrom(value: string) { return value.match(/https:\/\/[^\s)<>]+/)?.[0] ?? ''; }
export async function readJobBoard() {
  const root = careerOpsRoot();
  const warnings: string[] = [];
  let yearsParser: ((text: string) => {status:string; confident:boolean; min:number|null}) | undefined;
  try {
    const location = pathToFileURL(join(resolveCodeRoot(process.cwd()), 'jd-years.mjs')).href;
    yearsParser = (await import(/* webpackIgnore: true */ location)).parseYearsRequirement;
  } catch { warnings.push('Experience requirements are available only for previously classified postings.'); }
  const minimumYears = (jd: string, stored: unknown) => {
    if (typeof stored === 'number' && Number.isFinite(stored)) return stored;
    const years = jd && yearsParser ? yearsParser(jd) : null;
    return years?.status === 'stated' && years.confident ? years.min : null;
  };
  const captured = new Map<string, Record<string, unknown>>();
  const dir = process.env.CAREER_OPS_HARNESS_STATE_DIR;
  if (dir && existsSync(join(dir, 'state.sqlite'))) {
    let db;
    try {
      db = new DatabaseSync(join(dir, 'state.sqlite'), { readOnly: true });
      for (const row of db.prepare('SELECT payload FROM jobs').all()) {
        try { const job = JSON.parse(String(row.payload)); captured.set(canonicalJobKey(job.url), job); } catch { /* Bad capture is not evidence. */ }
      }
    } catch { warnings.push('Captured job descriptions could not be read. Report archives are still available.'); }
    finally { db?.close(); }
  }
  const cvSkills = new Set(extractSkills(readOptional(join(root, 'cv.md'))).map((skill: {name: string}) => skill.name));
  const applications = readApplications();
  const reportFor = requestReportReader();
  const jobs: BoardJob[] = [];
  const tracked = new Set<string>();
  for (const app of applications) {
    const resolvedReport = reportFor(app);
    const report = reportNumberFor(app.n, app, resolvedReport?.file ?? null);
    const md = resolvedReport?.content ?? '';
    const url = urlFrom(app.url) || urlFrom(app.applyLink) || md.match(/^\*\*URL:\*\*\s+(https:\/\/\S+)/m)?.[1] || '';
    if (url) tracked.add(canonicalJobKey(url));
    const capture = captured.get(canonicalJobKey(url));
    const archived = archivedJd(md, archivePatterns);
    const jd = archived || String(capture?.jd ?? '');
    const skills = extractSkills(jd);
    const summary = readMachineSummary(md);
    const parsedScore = parseFloat(app.score);
    const indexedCover = report ? (await pdfPathStatusForReport(String(report), 'cover')).status === 'found' : false;
    const draftPath = report ? join(root, '.harness', `cover-draft-${Number(report)}.json`) : '';
    let draftReady = false;
    if (draftPath && isRegularContainedFile(draftPath, join(root, '.harness'))) {
      try { const draft = JSON.parse(readOptional(draftPath)); draftReady = draft.version === 1 && draft.reportNumber === Number(report) && Boolean(draft.text?.trim()); } catch { /* A broken file is not a ready letter. */ }
    }
    const coverHref = draftReady ? `/api/cover-draft?n=${encodeURIComponent(app.n)}&format=text`
      : indexedCover ? `/api/cv-pdf?n=${report}&kind=cover`
        : await resolveTailoredCover(app.company, app.n) ? `/api/cover-pdf?application=${encodeURIComponent(app.n)}` : null;
    jobs.push({ id: `tracker:${app.n}`, postingKey: url ? canonicalJobKey(url) : `tracker:${app.n}`, row: app.n, report: report ? String(report) : null,
      company: cleanCopy(app.company), role: cleanCopy(app.role), url, location: cleanCopy(app.location || capture?.location),
      status: canonicalizeStatus(app.status) ?? cleanCopy(app.status), stage: stageFor(canonicalizeStatus(app.status) ?? app.status),
      score: Number.isFinite(parsedScore) ? parsedScore : null,
      postedAt: typeof capture?.postedAt === 'string' ? capture.postedAt : null,
      seniority: explicitSeniority(app.role), skills, evidenceSource: archived ? 'Archived job description' : jd ? 'Captured job description' : 'No job description captured',
      minimumYears:minimumYears(jd,capture?.minimumYears),
      fit: shortVerdict(md), sharedSkills: skills.filter((skill: {name: string}) => cvSkills.has(skill.name)).map((skill: {name: string}) => skill.name),
      assessment: summary ? {strength: cleanCopy(summary.strengths[0]), gap: cleanCopy(summary.softGaps[0]),
        hardStops: summary.hardStops.map(cleanCopy), verify: summary.confidenceGaps.map(cleanCopy)} : undefined,
      cvReady: report ? await pdfReadyForReport(String(report)) : false,
      coverReady: Boolean(coverHref), coverHref, detailHref: `/pipeline/${encodeURIComponent(app.n)}` });
  }
  const pending = new Set<string>();
  for (const job of readInbox(applications).filter(item => !item.done)) {
    const key = canonicalJobKey(job.url);
    if (tracked.has(key) || pending.has(key)) continue;
    pending.add(key);
    const capture = captured.get(key);
    const jd = String(capture?.jd ?? '');
    const skills = extractSkills(jd);
    jobs.push({id: `inbox:${key}`, postingKey: key, row: null, report: null, company: cleanCopy(job.company), role: cleanCopy(job.role),
      url: job.url, location: cleanCopy(job.location), status: 'Inbox', stage: 'Inbox', score: null,
      postedAt: typeof capture?.postedAt === 'string' ? capture.postedAt : job.postedAt ?? null,
      seniority: explicitSeniority(job.role), skills, evidenceSource: jd ? 'Captured job description' : 'No job description captured',
      minimumYears:minimumYears(jd,capture?.minimumYears),
      fit: '', sharedSkills: skills.filter((skill: {name: string}) => cvSkills.has(skill.name)).map((skill: {name: string}) => skill.name),
      cvReady: false, coverReady: false, coverHref: null, detailHref: null });
  }
  if (dir) {
    let state;
    try {
      state = openState(dir);
      const keys = new Set(jobs.map(job => job.postingKey));
      for (const stored of state.savedDecisions()) {
        const key = stored.url ? canonicalJobKey(stored.url) : stored.id;
        if (keys.has(key)) continue;
        keys.add(key);
        jobs.push({ id: 'saved:' + key, postingKey:key, row:null, report:null, company:cleanCopy(stored.company),
          role:cleanCopy(stored.role), url:stored.url || '', sourceUrl:stored.sourceUrl, applyUrl:stored.applyUrl,
          location:cleanCopy(stored.location), status:'Archived', stage:'Closed', score:null, postedAt:null,
          seniority:explicitSeniority(stored.role), skills:[], evidenceSource:'Saved listing decision', fit:'', sharedSkills:[],
          cvReady:false, coverReady:false, coverHref:null, detailHref:null, archivedDecision:true });
      }
      for (const job of jobs) {
        const capture = captured.get(job.postingKey);
        if (typeof capture?.sourceUrl === 'string') job.sourceUrl = capture.sourceUrl;
        if (typeof capture?.applyUrl === 'string') job.applyUrl = capture.applyUrl;
        const decision = state.decisionFor(job);
        const evaluation = state.evaluationFor(job.url);
        if (evaluation) job.evaluation = {status: String(evaluation.status),reason: cleanCopy(evaluation.reason)};
        Object.assign(job, decision, { previousStage:job.stage });
        if (decision.flagged) job.stage = 'Flagged';
        else if (decision.rejected) job.stage = 'Rejected';
      }
    } catch { warnings.push('Saved flags and rejections could not be loaded. Refresh before changing a posting.'); }
    finally { state?.close(); }
  }
  return {jobs, warnings, updatedAt: new Date().toISOString()};
}
