import { stat } from 'node:fs/promises';
import { locateTailoredPdf } from '@/lib/cv-pdf-file';
import { cvStatusApplication } from '@/lib/harness-pdf-recovery.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const application = cvStatusApplication(new URL(request.url).searchParams.get('application'));
  if (!application) return Response.json({ error: 'Choose a valid application.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  try {
    const located = await locateTailoredPdf({ application, n: '', company: '', kind: 'cv' });
    if (!('file' in located)) return Response.json({ exists: false, modifiedAt: null }, { headers: { 'Cache-Control': 'no-store' } });
    const file = await stat(located.file);
    return Response.json({ exists: file.isFile(), modifiedAt: file.isFile() ? file.mtimeMs : null }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: 'Could not check the saved CV.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
