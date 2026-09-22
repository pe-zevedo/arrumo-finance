import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { incomeTables, weeklyFiles } from './income-domain.ts';
import { decodeBase64, IncomeDrive } from './onedrive-income.ts';
import { publishMonthlyEvidence } from './income-monthly.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function publishIncomeReport(admin: SupabaseClient, userId: string, reScan: boolean, week: string, revision: number, authorization: string) {
  const tables = incomeTables(reScan);
  const token = crypto.randomUUID();
  const locked = await admin.rpc('lock_income_sync', { p_user_id: userId, p_rescan: reScan, p_week: week, p_revision: revision, p_token: token });
  if (locked.error) throw locked.error;
  if (!locked.data) throw new Error('Another report is being saved or this report changed. Try again shortly.');
  try {
    const selected = await admin.from(tables.reports).select('*').eq('user_id', userId).eq('week_start', week).eq('revision', revision).single();
    if (selected.error) throw selected.error;
    const report = selected.data;
    const drive = await IncomeDrive.connect(admin, userId);
    const folder = await drive.weeklyFolder(reScan, true);
    if (!folder) throw new Error('The reports folder is unavailable.');
    const files = await drive.children(folder);
    const previous = weeklyFiles(files, week);
    const source = await admin.storage.from('income-reports').download(report.storage_path);
    if (source.error || !source.data) throw source.error ?? new Error('The saved report is unavailable.');
    const xlsxId = report.xlsx_item_id ?? previous.xlsx?.id;
    const name = (xlsxId ? files.find((file) => file.id === xlsxId)?.name : null) ?? report.file_name;
    const xlsx = await drive.upload(folder, name, new Uint8Array(await source.data.arrayBuffer()), XLSX, xlsxId);
    const remembered = await admin.from(tables.reports).update({ xlsx_item_id: xlsx.id, onedrive_drive_id: folder.driveId }).eq('user_id', userId).eq('id', report.id).eq('revision', revision);
    if (remembered.error) throw remembered.error;
    const pdfName = name.replace(/\.xlsx$/i, '.pdf');
    const pdfId = report.pdf_item_id ?? files.find((file) => !file.folder && file.name === pdfName)?.id;
    const pdf = await drive.upload(folder, pdfName, await drive.download(folder.driveId, xlsx.id, true), 'application/pdf', pdfId);
    const pdfSaved = await admin.from(tables.reports).update({ pdf_item_id: pdf.id }).eq('user_id', userId).eq('id', report.id).eq('revision', revision);
    if (pdfSaved.error) throw pdfSaved.error;

    // The annual builder reads only this mode's committed database snapshots.
    const financialsResponse = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/income-financials`, {
      method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ reScan }),
    });
    const financials = await financialsResponse.json();
    if (!financialsResponse.ok) throw new Error(financials.error ?? 'Could not regenerate the annual workbook.');
    if (financials.needsNameMatch) throw new Error(`Match "${financials.missingName}" in the annual template before saving.`);
    if (!financials.workbookBase64) throw new Error('The annual workbook was not returned.');
    await drive.upload(folder, financials.fileName, decodeBase64(financials.workbookBase64), XLSX);
    const annualPath = `${userId}/${reScan ? 're-scan' : 'scan'}/annual-2026.xlsx`;
    const annualStored = await admin.storage.from('income-reports').upload(annualPath, decodeBase64(financials.workbookBase64), { contentType: XLSX, upsert: true });
    if (annualStored.error) throw annualStored.error;

    const removed = await admin.from(tables.evidence).select('*').eq('user_id', userId).eq('week_start', week).eq('pending_delete', true);
    if (removed.error) throw removed.error;
    for (const evidence of removed.data ?? []) {
      const evidenceFolder = await drive.evidenceFolder(reScan, week);
      if (!evidenceFolder) throw new Error('The photo folder is unavailable.');
      await drive.remove(evidenceFolder, evidence.onedrive_item_id);
    }
    if (removed.data?.length) await publishMonthlyEvidence(admin, drive, userId, reScan, week.slice(0, 7), true);
    const deleted = await admin.from(tables.evidence).delete().eq('user_id', userId).eq('week_start', week).eq('pending_delete', true);
    if (deleted.error) throw deleted.error;
    const complete = await admin.from(tables.reports).update({ sync_pending: false, sync_error: null }).eq('user_id', userId).eq('id', report.id).eq('revision', revision);
    if (complete.error) throw complete.error;
    return { itemId: xlsx.id, pdfItemId: pdf.id, fileName: name, folderName: folder.name, annualFileName: financials.fileName };
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Report sync failed.';
    await admin.from(tables.reports).update({ sync_error: message, sync_pending: true }).eq('user_id', userId).eq('week_start', week).eq('revision', revision);
    throw new Error(message);
  } finally {
    await admin.from(tables.reports).update({ sync_lock_until: null }).eq('user_id', userId).eq('week_start', week).eq('revision', revision);
    await admin.from('income_sync_locks').delete().eq('user_id', userId).eq('rescan', reScan).eq('token', token);
  }
}
