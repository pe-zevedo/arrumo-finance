# OneDrive evidence archive setup

The app keeps the original JPEG for every scanned income form. When **Finish entries** is pressed, the Edge Function creates these folders under the shared OneDrive folder:

```text
2026-09/
  2026-09-06/
    2026-09-06-01-Contributor.jpg
2026-09 Comprovativos financeiros.pdf
```

## Microsoft Entra application

Create an app registration for the Microsoft account that owns the shared folder. Use this redirect URI:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/onedrive-auth-callback
```

Create a client secret and grant delegated Microsoft Graph permissions:

- `User.Read`
- `Files.ReadWrite`
- `offline_access`

For a personal OneDrive account, allow personal Microsoft accounts in the app registration.

## Supabase secrets

Set these in the Supabase project, never in the mobile app:

```text
MICROSOFT_CLIENT_ID
MICROSOFT_CLIENT_SECRET
ONEDRIVE_SHARED_FOLDER_URL=https://1drv.ms/...
OAUTH_STATE_SECRET
TOKEN_ENCRYPTION_KEY
```

The existing `OAUTH_STATE_SECRET` and `TOKEN_ENCRYPTION_KEY` can be reused. The shared URL should be the folder link supplied for the evidence archive.

Weekly Excel reports use a separate folder secret:

```text
ONEDRIVE_WEEKLY_REPORTS_FOLDER_URL=https://1drv.ms/...
```

The app previews the workbook first. Only after **Accept and save** does it upload the workbook to this second folder.

After the first connection, the app stores only encrypted delegated tokens in Supabase. The Microsoft client secret is never sent to the phone.
