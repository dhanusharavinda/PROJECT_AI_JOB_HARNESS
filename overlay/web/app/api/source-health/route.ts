import { careerOpsRoot } from '@/lib/career-ops';
import { readSourceHealth } from '@/lib/source-health.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json(await readSourceHealth(careerOpsRoot()), { headers: { 'Cache-Control': 'no-store' } });
}
