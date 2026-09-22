import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { incomeMode } from '../_shared/income-domain.ts';
import { IncomeDrive } from '../_shared/onedrive-income.ts';
import { publishMonthlyEvidence } from '../_shared/income-monthly.ts';

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await requireUser(req);
    const body = await req.json();
    const admin = adminClient();
    const drive = await IncomeDrive.connect(admin, user.id);
    return json(await publishMonthlyEvidence(admin, drive, user.id, incomeMode(body.reScan), body.monthKey));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not create the monthly PDF.' }, error instanceof AuthError ? error.status : 500);
  }
});
