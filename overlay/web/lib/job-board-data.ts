import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
};
function readOptional(file: string) { try { return readFileSync(file, 'utf8'); } catch { return ''; } }
function urlFrom(value: string) { return value.match(/https:\/\/[^\s)<>]+/)?.[0] ?? ''; }
export async function readJobBoard() {
  const root = careerOpsRoot();
  const warnings: string[] = [];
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
      fit: shortVerdict(md), sharedSkills: skills.filter((skill: {name: string}) => cvSkills.has(skill.name)).map((skill: {name: string}) => skill.name),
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
      fit: '', sharedSkills: skills.filter((skill: {name: string}) => cvSkills.has(skill.name)).map((skill: {name: string}) => skill.name),
      cvReady: false, coverReady: false, coverHref: null, detailHref: null });
  }
  return {jobs, warnings, updatedAt: new Date().toISOString()};
}
