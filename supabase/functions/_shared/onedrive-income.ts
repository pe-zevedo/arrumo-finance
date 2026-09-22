import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { decryptSecret, encryptSecret } from './crypto.ts';
import type { DriveFile } from './income-domain.ts';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const part = encodeURIComponent;
export interface DriveFolder { id: string; name: string; driveId: string }

export class IncomeDrive {
  constructor(readonly token: string, readonly connection: Record<string, string>) {}

  static async connect(admin: SupabaseClient, userId: string) {
    const { data: connection, error } = await admin.from('onedrive_connections').select('*').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (!connection) throw new Error('Connect OneDrive before opening or saving reports.');
    if (new Date(connection.token_expires_at).getTime() > Date.now() + 60_000) {
      return new IncomeDrive(await decryptSecret(connection.encrypted_access_token), connection);
    }
    const clientId = Deno.env.get('MICROSOFT_CLIENT_ID');
    const clientSecret = Deno.env.get('MICROSOFT_CLIENT_SECRET');
    if (!clientId || !clientSecret) throw new Error('Microsoft OAuth is not configured.');
    const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: await decryptSecret(connection.encrypted_refresh_token), grant_type: 'refresh_token', scope: 'offline_access User.Read Files.ReadWrite' }),
    });
    if (!response.ok) throw new Error(`OneDrive session expired (${response.status}). Connect OneDrive again.`);
    const tokens = await response.json();
    const changes = {
      encrypted_access_token: await encryptSecret(tokens.access_token),
      encrypted_refresh_token: tokens.refresh_token ? await encryptSecret(tokens.refresh_token) : connection.encrypted_refresh_token,
      token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    };
    const saved = await admin.from('onedrive_connections').update(changes).eq('user_id', userId);
    if (saved.error) throw saved.error;
    return new IncomeDrive(tokens.access_token, { ...connection, ...changes });
  }

  async request(path: string, init: RequestInit = {}) {
    const url = path.startsWith('https://') ? path : `${GRAPH}${path}`;
    if (!url.startsWith(`${GRAPH}/`)) throw new Error('Invalid OneDrive API path.');
    const response = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${this.token}` } });
    if (!response.ok) throw new Error(`OneDrive request failed (${response.status}): ${(await response.text()).slice(0, 250)}`);
    return response;
  }

  async children(folder: DriveFolder): Promise<DriveFile[]> {
    let next: string | undefined = `/drives/${part(folder.driveId)}/items/${part(folder.id)}/children?$top=200`;
    const files: DriveFile[] = [];
    while (next) {
      const page = await (await this.request(next)).json();
      // Graph may attach pre-authorized download URLs; keep them out of metadata.
      files.push(...page.value.map((item: Record<string, unknown>) => {
        const { '@microsoft.graph.downloadUrl': _downloadUrl, ...metadata } = item;
        return metadata as unknown as DriveFile;
      }));
      next = page['@odata.nextLink'];
    }
    return files;
  }

  async folder(parent: DriveFolder, name: string, create = false): Promise<DriveFolder | null> {
    const match = (await this.children(parent)).find((item) => item.folder && item.name === name);
    if (match) return { id: match.id, name: match.name, driveId: parent.driveId };
    if (!create) return null;
    const response = await this.request(`/drives/${part(parent.driveId)}/items/${part(parent.id)}/children`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
    });
    const item = await response.json();
    return { id: item.id, name: item.name, driveId: parent.driveId };
  }

  async weeklyFolder(reScan: boolean, create = false): Promise<DriveFolder | null> {
    const url = Deno.env.get('ONEDRIVE_WEEKLY_REPORTS_FOLDER_URL');
    if (!url) throw new Error('The weekly reports folder is not configured.');
    const share = `u!${btoa(String.fromCharCode(...new TextEncoder().encode(url))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
    const item = await (await this.request(`/shares/${share}/driveItem`)).json();
    const root = { id: item.id, name: item.name, driveId: item.parentReference?.driveId ?? this.connection.drive_id };
    return reScan ? await this.folder(root, 'Re-Scan', create) : root;
  }

  evidenceRoot(): DriveFolder {
    return { id: this.connection.shared_folder_item_id, name: this.connection.shared_folder_name, driveId: this.connection.drive_id };
  }

  async evidenceFolder(reScan: boolean, week: string, create = false) {
    const root = this.evidenceRoot();
    if (reScan) return await this.folder(root, 're-scan', create);
    const month = await this.folder(root, week.slice(0, 7), create);
    return month ? await this.folder(month, week, create) : null;
  }

  async upload(folder: DriveFolder, name: string, bytes: Uint8Array, mimeType: string, existingId?: string | null): Promise<DriveFile> {
    if (existingId) {
      const item = await (await this.request(`/drives/${part(folder.driveId)}/items/${part(existingId)}`)).json();
      if (item.folder || item.parentReference?.id !== folder.id) throw new Error('The saved file is not in this mode\'s folder.');
    }
    const path = existingId
      ? `/drives/${part(folder.driveId)}/items/${part(existingId)}/content`
      : `/drives/${part(folder.driveId)}/items/${part(folder.id)}:/${part(name)}:/content`;
    return await (await this.request(path, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: new Uint8Array(bytes).buffer })).json();
  }

  async remove(folder: DriveFolder, id: string) {
    const path = `/drives/${part(folder.driveId)}/items/${part(id)}`;
    const response = await fetch(`${GRAPH}${path}`, { headers: { Authorization: `Bearer ${this.token}` } });
    if (response.status === 404) return;
    if (!response.ok) throw new Error(`Could not check the archived photo (${response.status}).`);
    const item = await response.json();
    if (item.folder || item.parentReference?.id !== folder.id) throw new Error('The archived photo is outside this report\'s folder.');
    await this.request(path, { method: 'DELETE' });
  }

  async download(driveId: string, id: string, pdf = false) {
    return new Uint8Array(await (await this.request(`/drives/${part(driveId)}/items/${part(id)}/content${pdf ? '?format=pdf' : ''}`)).arrayBuffer());
  }
}

export function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
