import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { incomeMode, validWeek } from '../_shared/income-domain.ts';
import { publishIncomeReport } from '../_shared/income-publish.ts';

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await requireUser(req);
    const body = await req.json();
    if (!Number.isInteger(body.revision)) return json({ error: 'A saved report revision is required.' }, 400);
    return json(await publishIncomeReport(adminClient(), user.id, incomeMode(body.reScan), validWeek(body.weekStart), body.revision, req.headers.get('Authorization')!));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not publish the report.' }, error instanceof AuthError ? error.status : 500);
  }
});
