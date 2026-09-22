import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { incomeMode, incomeTables, validWeek, weeklyFiles } from '../_shared/income-domain.ts';
import { IncomeDrive } from '../_shared/onedrive-income.ts';

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await requireUser(req);
    const body = await req.json();
    const reScan = incomeMode(body.reScan);
    const tables = incomeTables(reScan);
    const admin = adminClient();
    const drive = await IncomeDrive.connect(admin, user.id);
    const folder = await drive.weeklyFolder(reScan);
    const files = folder ? await drive.children(folder) : [];
    if (body.action === 'list') {
      const result = await admin.from(tables.reports).select('id,week_start,revision,sync_pending').eq('user_id', user.id).order('week_start', { ascending: false });
      if (result.error) throw result.error;
      return json({ folderName: folder?.name ?? (reScan ? 'Re-Scan' : 'RFS'), reports: (result.data ?? []).filter((report) => weeklyFiles(files, report.week_start).xlsx) });
    }
    if (body.action !== 'get') return json({ error: 'Unknown action.' }, 400);
    const week = validWeek(body.weekStart);
    if (!weeklyFiles(files, week).xlsx) return json({ error: 'This report is not in the selected folder.' }, 404);
    const result = await admin.from(tables.reports).select('*').eq('user_id', user.id).eq('week_start', week).single();
    if (result.error) return json({ error: 'No database report exists for this date.' }, 404);
    const photos = await admin.from(tables.evidence).select('id,entry_id,contributor_name').eq('user_id', user.id).eq('week_start', week).eq('pending_delete', false);
    if (photos.error) throw photos.error;
    return json({ report: result.data, photos: photos.data, folderName: folder?.name });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Could not load reports.' }, error instanceof AuthError ? error.status : 500);
  }
});
