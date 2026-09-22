import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { incomeMode, incomeTables, isUuid, validWeek } from '../_shared/income-domain.ts';
import { decodeBase64, IncomeDrive } from '../_shared/onedrive-income.ts';

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await requireUser(req);
    const body = await req.json();
    const reScan = incomeMode(body.reScan);
    const week = validWeek(body.weekStart);
    if (!isUuid(body.entryId) || typeof body.imageBase64 !== 'string') return json({ error: 'An entry ID and photo are required.' }, 400);
    const admin = adminClient();
    const tables = incomeTables(reScan);
    const entry = await admin.from(tables.entries).select('id,contributor_name').eq('user_id', user.id).eq('week_start', week).eq('id', body.entryId).single();
    if (entry.error) throw new Error('This entry is not in the selected report.');
    const previous = await admin.from(tables.evidence).select('onedrive_item_id,onedrive_path').eq('user_id', user.id).eq('entry_id', body.entryId).eq('pending_delete', false).limit(1).maybeSingle();
    if (previous.error) throw previous.error;
    if (previous.data) return json({ itemId: previous.data.onedrive_item_id, path: previous.data.onedrive_path });
    const drive = await IncomeDrive.connect(admin, user.id);
    const folder = await drive.evidenceFolder(reScan, week, true);
    if (!folder) throw new Error('The evidence folder is unavailable.');
    const mime = body.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
    const name = `${week}-${body.entryId}.${mime === 'image/png' ? 'png' : 'jpg'}`;
    const file = await drive.upload(folder, name, decodeBase64(body.imageBase64), mime);
    const path = `${reScan ? 're-scan' : `${week.slice(0, 7)}/${week}`}/${name}`;
    const stored = await admin.from(tables.evidence).upsert({ user_id: user.id, week_start: week, month_key: week.slice(0, 7), contributor_name: entry.data.contributor_name,
      entry_id: body.entryId, upload_key: body.entryId, file_name: name, mime_type: mime, onedrive_item_id: file.id, onedrive_path: path }, { onConflict: 'user_id,upload_key' });
    if (stored.error) throw stored.error;
    return json({ itemId: file.id, path });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Could not archive the photo.' }, error instanceof AuthError ? error.status : 500);
  }
});
