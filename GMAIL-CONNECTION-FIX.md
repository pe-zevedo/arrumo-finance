# Fix: “Edge Function returned a non-2xx status code”

This error occurs **before Google opens**. It is not caused by the Gmail address or Gmail password. The mobile app called the Supabase Edge Function `gmail-auth-start`, and Supabase returned an HTTP error.

For this project, the usual causes are:

1. `gmail-auth-start` was not deployed to the Supabase project used by the app.
2. The Google OAuth secrets were not added to Supabase Edge Function secrets.
3. The mobile app and Edge Functions point to different Supabase projects.
4. The user session was not forwarded or the function was deployed with incompatible JWT verification.

Version 0.1.2 displays the actual HTTP status and backend response so these cases are no longer hidden behind the generic message.

## 1. Identify the Supabase project used by the app

Open:

```text
mobile/.env
```

The project reference is the section before `.supabase.co`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

All commands below must target **that same project**.

From the repository root:

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

## 2. Configure Google Cloud

In the same Google Cloud project:

1. Enable **Gmail API**.
2. Configure the OAuth consent screen.
3. While the app is in testing, add the Gmail address you will connect as a test user.
4. Create an OAuth client of type **Web application**.
5. Add this exact authorized redirect URI:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/gmail-auth-callback
```

The scheme, project reference, path, capitalization, and absence of a trailing slash must match exactly.

Copy the generated Google client ID and client secret. Do not put the client secret in `mobile/.env`, source control, screenshots, or chat messages.

## 3. Generate the application secrets

Run this from the repository root:

```powershell
node .\scripts\generate-secrets.mjs
```

It prints three independent values:

```text
TOKEN_ENCRYPTION_KEY=...
OAUTH_STATE_SECRET=...
CRON_SECRET=...
```

Keep them private.

## 4. Add the secrets to Supabase

Use the values from Google Cloud and the generator:

```powershell
supabase secrets set GOOGLE_CLIENT_ID="YOUR_GOOGLE_CLIENT_ID" GOOGLE_CLIENT_SECRET="YOUR_GOOGLE_CLIENT_SECRET" TOKEN_ENCRYPTION_KEY="YOUR_BASE64_32_BYTE_KEY" OAUTH_STATE_SECRET="YOUR_RANDOM_STATE_SECRET" CRON_SECRET="YOUR_RANDOM_CRON_SECRET"
```

The Gmail connection itself requires:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `TOKEN_ENCRYPTION_KEY`
- `OAUTH_STATE_SECRET`

`CRON_SECRET` is required when automatic scheduled scans are enabled.

You can also confirm the names exist under **Supabase Dashboard → Edge Functions → Secrets**. Never expose the values.

From the CLI, you can verify the names without exposing their values:

```powershell
supabase secrets list
```

## 5. Deploy every Edge Function

Run these commands from the repository root. `--no-verify-jwt` is intentional: the callback and scheduled endpoints cannot use the platform’s normal user-JWT gateway, while protected handlers validate the user token or Cron secret inside the function.

```powershell
supabase functions deploy gmail-auth-start --no-verify-jwt
supabase functions deploy gmail-auth-callback --no-verify-jwt
supabase functions deploy gmail-sync --no-verify-jwt
supabase functions deploy gmail-disconnect --no-verify-jwt
supabase functions deploy recurring-generate --no-verify-jwt
```

In the Supabase Dashboard, **Edge Functions** should now list all five names.

## 6. Restart the mobile application

Because version 0.1.2 changes the mobile error handler, restart the development server after replacing the project files:

```powershell
cd mobile
npm install
npx expo start --clear
```

For the Gmail callback, use a native development build rather than Expo Go:

```powershell
npx expo run:android
```

Then:

1. Sign out of Arrumo.
2. Sign in again.
3. Open **Email**.
4. Tap **Connect Gmail**.

The expected result is that the Google authorization page opens.

## What the next message means

### HTTP 404 — function not deployed

Deploy `gmail-auth-start` to the same project used by `mobile/.env`.

### HTTP 401 or 403 — session rejected

Sign out and sign in again. Redeploy the function with `--no-verify-jwt` if the error remains.

### HTTP 503 — backend not configured

The response now names the missing secret. Add it with `supabase secrets set` and retry; Supabase applies secret changes immediately. Redeploy only when changing function code or JWT verification.

### `redirect_uri_mismatch` on the Google page

The authorized redirect URI in the Google OAuth web client is not an exact match. It must be:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/gmail-auth-callback
```

### Google says the user is not allowed or the app is being tested

Add the Gmail address under the OAuth consent screen’s test users. A Hotmail address may be used for the Arrumo login, but this MVP can connect and monitor Gmail mailboxes only.

### Error after approving Google access

Version 0.1.2 returns the callback error and a request ID to the app. Open:

```text
Supabase Dashboard → Edge Functions → gmail-auth-callback → Logs
```

Use the request ID to find the matching execution.

## Important deployment note

Changing Supabase secrets or redeploying an Edge Function does not require rebuilding the native app. Supabase applies secret changes to hosted functions immediately. Installing version 0.1.2’s improved mobile diagnostics does require reloading or rebuilding the mobile application.
