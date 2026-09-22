import { PDFDocument } from 'npm:pdf-lib@1.17.1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { incomeTables } from './income-domain.ts';
import { IncomeDrive } from './onedrive-income.ts';

export async function publishMonthlyEvidence(admin: SupabaseClient, drive: IncomeDrive, userId: string, reScan: boolean, month: string, onlyExisting = false) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Select a valid month.');
  const tables = incomeTables(reScan);
  const previous = await admin.from(tables.monthly).select('*').eq('user_id', userId).eq('month_key', month).maybeSingle();
  if (previous.error) throw previous.error;
  if (onlyExisting && !previous.data) return null;
  const evidence = await admin.from(tables.evidence).select('*').eq('user_id', userId).eq('month_key', month).eq('pending_delete', false).order('week_start').order('created_at');
  if (evidence.error) throw evidence.error;
  const root = drive.evidenceRoot();
  const folder = await drive.folder(root, reScan ? 're-scan' : month, true);
  if (!folder) throw new Error('The evidence folder is unavailable.');
  if (!evidence.data?.length) {
    if (previous.data) {
      await drive.remove(folder, previous.data.onedrive_item_id);
      const removed = await admin.from(tables.monthly).delete().eq('user_id', userId).eq('month_key', month);
      if (removed.error) throw removed.error;
      return null;
    }
    throw new Error(`No archived photos exist for ${month} in this mode.`);
  }
  const pdf = await PDFDocument.create();
  for (const item of evidence.data) {
    if (item.onedrive_path.startsWith('re-scan/') !== reScan) throw new Error('An evidence file still needs migration to its mode folder.');
    const bytes = await drive.download(root.driveId, item.onedrive_item_id);
    const image = item.mime_type === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const page = pdf.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
  }
  const fileName = `${month} Comprovativos financeiros.pdf`;
  const saved = await drive.upload(folder, fileName, await pdf.save(), 'application/pdf', previous.data?.onedrive_item_id);
  const path = `${reScan ? 're-scan' : month}/${fileName}`;
  const stored = await admin.from(tables.monthly).upsert({ user_id: userId, month_key: month, file_name: fileName, onedrive_item_id: saved.id, onedrive_path: path }, { onConflict: 'user_id,month_key' });
  if (stored.error) throw stored.error;
  return { fileName, path, itemId: saved.id };
}
