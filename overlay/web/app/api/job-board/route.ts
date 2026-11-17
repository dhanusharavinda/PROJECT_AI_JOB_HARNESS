import { readJobBoard } from '@/lib/job-board-data';
import { openState } from '@/lib/harness-state.mjs';
import { readJsonObject } from '@/lib/json-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { return Response.json(await readJobBoard(), {headers: {'Cache-Control':'no-store'}}); }
  catch { return Response.json({error:'Could not read Pipeline. Try refreshing or open the table view.'}, {status:500}); }
}

export async function PATCH(request: Request) {
  const body = await readJsonObject<{id?: string; field?: string; enabled?: boolean}>(request);
  if (!body || typeof body.id !== 'string' || !['flagged','rejected'].includes(body.field ?? '') || typeof body.enabled !== 'boolean')
    return Response.json({error:'Choose a posting and a valid action.'}, {status:400});
  const dir = process.env.CAREER_OPS_HARNESS_STATE_DIR;
  if (!dir) return Response.json({error:'Open the dashboard through the job harness.'}, {status:503});
  let state;
  try {
    const job = (await readJobBoard()).jobs.find(item => item.id === body.id);
    if (!job) return Response.json({error:'This posting has moved. Refresh the board and retry.'}, {status:404});
    state = openState(dir);
    const decision = state.setJobDecision(job, body.field, body.enabled);
    return Response.json(decision, {headers:{'Cache-Control':'no-store'}});
  } catch { return Response.json({error:'The listing decision could not be saved. Refresh and try again.'}, {status:500}); }
  finally { state?.close(); }
}
