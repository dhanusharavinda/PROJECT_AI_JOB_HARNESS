import { createHash } from 'node:crypto';
import { careerOpsRoot } from '@/lib/career-ops';
import { readApifyToken } from '@/lib/harness-linkedin-settings.mjs';
import { readApifySpend } from '@/lib/apify-spend.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = {'Cache-Control':'no-store'};
let cached: { account: string; until: number; value: ReturnType<typeof readApifySpend> } | undefined;

export async function GET() {
  try {
    const token = readApifyToken(careerOpsRoot());
    if (!token) return Response.json({error:'Save your Apify token in Connections & extensions to view account usage.'}, {status:400, headers});
    const account = createHash('sha256').update(token).digest('hex');
    if (!cached || cached.account !== account || cached.until <= Date.now()) {
      cached = {account, until:Date.now()+60_000, value:readApifySpend(token)};
    }
    const request = cached;
    try { return Response.json(await request.value, {headers}); }
    catch (error) {
      if (cached === request) cached = undefined;
      throw error;
    }
  } catch {
    return Response.json({error:'Could not read Apify billing and run history. Check that the saved token can read account usage and actor runs.'}, {status:502, headers});
  }
}
