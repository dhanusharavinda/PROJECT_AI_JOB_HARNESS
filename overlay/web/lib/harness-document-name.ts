import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { careerOpsRoot, findApplication, readApplications, requestReportReader } from '@/lib/career-ops';
import { getProfilePath } from '@/lib/core/profile-path.mjs';
import { reportNumberFor } from '@/lib/apply-checklist.mjs';
import { fileWords } from '@/lib/apply/upload-name.mjs';
import type { CvPdfSelectors } from '@/lib/cv-pdf-file';

// Keep indexed storage paths stable; give downloads a name from the exact job.
export function harnessDocumentName(query: CvPdfSelectors, file: string): string {
  const reportFor = requestReportReader();
  const app = query.n
    ? readApplications().find(item => String(reportNumberFor(item.n, item, reportFor(item)?.file ?? null)) === String(Number(query.n)))
    : query.application ? findApplication(query.application) : undefined;
  if (!app) return path.basename(file);
  let fullName = '';
  try {
    const profile = yaml.load(fs.readFileSync(getProfilePath(careerOpsRoot()), 'utf8')) as { candidate?: { full_name?: string } } | null;
    fullName = profile?.candidate?.full_name ?? '';
  } catch { /* Company and role still identify this document without a profile. */ }
  const parts = [
    fileWords(fullName, { recaseCaps: true }).slice(0, 50),
    fileWords(app.company).slice(0, 55),
    fileWords(app.role).slice(0, 120),
    query.kind === 'cover' ? 'Cover-Letter' : 'CV',
  ];
  return parts.filter(Boolean).join('-') + '.pdf';
}
