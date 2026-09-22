import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { invokeAuthenticatedFunction } from './invokeFunction';
export { moneyCents, moneyInput } from './incomeAmounts';

export interface EditableIncomeEntry {
  id?: string;
  name: string;
  annualTemplateName?: string;
  titheCents: number;
  faithPromiseCents: number;
  firstfruitsCents: number;
  paymentType: string;
}

export interface SavedIncomeReport {
  id: string;
  week_start: string;
  revision: number;
  offering_cents: number;
  treasurer_name: string;
  presbyter_name: string;
  entries_snapshot: EditableIncomeEntry[];
  sync_pending: boolean;
  sync_error?: string | null;
}

export interface IncomeReportPayload {
  reScan: boolean;
  weekStart: string;
  entries: EditableIncomeEntry[];
  offeringCents: number;
  treasurerName: string;
  presbyterName: string;
  expectedRevision?: number;
  commitId?: string;
}

export interface IncomePreview {
  fileName: string;
  workbookBase64: string;
  entries: EditableIncomeEntry[];
  commitId: string;
}

export async function incomeRequest<T>(name: string, body: object): Promise<T> {
  const result = await invokeAuthenticatedFunction<T>(name, body as Record<string, unknown>);
  if (result.error) {
    const response = (result.error as { context?: Response }).context;
    if (response?.clone) {
      const data = await response.clone().json().catch(() => null);
      if (typeof data?.error === 'string') throw new Error(data.error);
    }
    throw result.error;
  }
  if (!result.data) throw new Error('The server did not return a result.');
  return result.data;
}

export async function shareIncomePreview(preview: IncomePreview) {
  const target = `${FileSystem.cacheDirectory}${preview.fileName}`;
  await FileSystem.writeAsStringAsync(target, preview.workbookBase64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(target, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
