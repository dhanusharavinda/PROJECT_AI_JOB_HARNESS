import { readJobBoard } from '@/lib/job-board-data';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { return Response.json(await readJobBoard(), {headers: {'Cache-Control':'no-store'}}); }
  catch { return Response.json({error:'Could not read Pipeline. Try refreshing or open the table view.'}, {status:500}); }
}
