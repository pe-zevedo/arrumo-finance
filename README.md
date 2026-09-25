# Arrumo

Arrumo is a personal finance organizer for tracking income, expenses, bills, recurring commitments, and financial documents in one place.

This is an independent application with its own app identity, Supabase project and Expo project.

## What is included

- Email/password user accounts through Supabase Auth.
- Three focused workspaces: Expenses, Income and Division.
- Searchable expense list with labels and a review queue for uncertain email extraction.
- One-time expenses and monthly recurring rules, both created from an in-place modal.
- Salary records with a monthly pay day and dated extra-income records.
- Current-month expected-income totals by currency.
- Allocation-rule storage for the Division workspace.
- Monthly recurring rules with pause, resume and delete controls.
- Immediate current-month and backlog generation for recurring debt that starts in an earlier month.
- Fraction-based split payments such as full, 1/2, 1/3 and 1/4.
- Gmail read-only OAuth connection.
- Automatic Gmail scans through Supabase Cron.
- Rule-based Portuguese/English extraction for creditor, amount, currency and payment deadline.
- Duplicate protection for both email imports and recurring months.
- Encrypted OAuth tokens and Row Level Security.
- Free, on-device Millennium account and credit-card imports from XLSX exports.
- Rule-based seller and category suggestions with an editable review step.
- Duplicate-safe bank imports stored as paid expenses.

## Architecture

```text
Gmail inbox
    │  Gmail API (read-only)
    ▼
Supabase Edge Function: gmail-sync  ◀── Supabase Cron every 5 minutes
    │
    ├── classify email
    ├── extract creditor / value / deadline
    ├── create normal bill or needs-review bill
    └── store message ID to prevent duplicates
    ▼
Supabase Postgres + RLS
    ▲
    │
Expo React Native mobile application

Millennium account or credit-card Saldos e movimentos XLSX
    │  local workbook parser
    ├── keep account debits or individual card purchases
    ├── ignore credits, refunds and card repayments
    ├── detect date / seller / value
    └── suggest an editable category
    ▼
Confirmed paid expenses + duplicate-safe transaction IDs
```

Continuous inbox work belongs on the backend rather than inside the phone. Mobile operating systems can suspend an app, while the scheduled backend continues scanning even when the app is closed. Recurring bill rows for the current month and any backlog are created immediately when a monthly rule is saved, with the backend generator handling future scheduled runs.

## Repository layout

```text
mobile/                       Expo React Native application
supabase/migrations/          Database schema and RLS
supabase/functions/           Gmail OAuth, Gmail sync and recurring generation
supabase/functions/.env.example
                              Local Edge Function environment template
supabase/cron.example.sql     Scheduled job example
supabase/config.toml          Edge Function JWT configuration
tests/                        Email parser and recurring-date tests
VALIDATION.md                 Checks performed before packaging
```

## 1. Prerequisites

- Node.js 22.13 or newer.
- A Supabase project.
- Supabase CLI.
- A Google Cloud project.
- Android Studio for a local Android build, or Xcode on macOS for iOS.

Install and authenticate the Supabase CLI:

```bash
npm install -g supabase
supabase login
```

## 2. Configure Google Cloud

1. In Google Cloud Console, create or select a project.
2. Enable **Gmail API**.
3. Configure the OAuth consent screen.
4. During testing, add the Gmail account as an OAuth test user.
5. Create an OAuth client of type **Web application**.
6. Add this authorized redirect URI, replacing the project reference:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/gmail-auth-callback
```

Keep the client ID and client secret. Do not put the secret in the mobile application or Git.

The MVP requests only:

```text
https://www.googleapis.com/auth/gmail.readonly
```

Google classifies `gmail.readonly` as a restricted scope. Personal and development use can stay in testing mode with explicitly listed test users. A public multi-user release requires restricted-scope OAuth verification; because this architecture processes Gmail data on a server, plan for Google's third-party security-assessment requirement as part of production launch. For an External OAuth app left in Google's Testing status, refresh tokens for scopes beyond basic profile data normally expire after seven days, so development accounts may need to reconnect until the consent screen is moved to an appropriate production status.

## 3. Deploy Supabase

From the repository root:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Generate three independent secrets. The bundled Node script works on Windows, macOS and Linux:

```bash
npm run generate:secrets
```

It prints `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, and `CRON_SECRET`. Keep the values private. The token-encryption key is Base64 for exactly 32 random bytes.

Set the Edge Function secrets:

```bash
supabase secrets set \
  GOOGLE_CLIENT_ID="YOUR_GOOGLE_CLIENT_ID" \
  GOOGLE_CLIENT_SECRET="YOUR_GOOGLE_CLIENT_SECRET" \
  TOKEN_ENCRYPTION_KEY="YOUR_BASE64_32_BYTE_KEY" \
  OAUTH_STATE_SECRET="YOUR_RANDOM_STATE_SECRET" \
  CRON_SECRET="YOUR_RANDOM_CRON_SECRET"
```

Deploy the functions:

```bash
supabase functions deploy gmail-auth-start --no-verify-jwt
supabase functions deploy gmail-auth-callback --no-verify-jwt
supabase functions deploy gmail-sync --no-verify-jwt
supabase functions deploy gmail-disconnect --no-verify-jwt
supabase functions deploy recurring-generate --no-verify-jwt
```

The functions use `verify_jwt = false` at the platform layer because two endpoints also receive Google or Cron requests. Each protected route performs its own user-session or shared-secret validation inside the handler.

If **Connect Gmail** reports an Edge Function error, follow [`GMAIL-CONNECTION-FIX.md`](GMAIL-CONNECTION-FIX.md). Version 0.1.2 displays the actual HTTP status, backend response, and request ID instead of Supabase's generic non-2xx message.

## 4. Enable automatic scans

Open `supabase/cron.example.sql` and replace:

- `YOUR_PROJECT_REF`
- `REPLACE_WITH_THE_SAME_CRON_SECRET_USED_BY_EDGE_FUNCTIONS`

Run the resulting SQL in the Supabase SQL Editor. It creates:

- `gmail-sync` every five minutes.
- `recurring-generate` daily, generating the current month idempotently.

The jobs use Supabase Vault so the project URL and Cron secret are not written directly into the scheduled command.

## 5. Configure and run the mobile app

```bash
cd mobile
cp .env.example .env
```

Fill `.env` with the values from the Supabase project **Connect** dialog:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

### Required for the first development signup

A hosted Supabase project normally requires a confirmation email. Supabase's built-in email service only sends to addresses belonging to members of your Supabase organization. Without a custom SMTP provider, normal Gmail or Hotmail addresses can therefore fail with `email_address_not_authorized`.

For local development:

1. Open **Supabase Dashboard → Authentication → Sign In / Providers → Email**.
2. Make sure **Email** and **Allow new users to sign up** are enabled.
3. Turn **Confirm email** off and save. This implicitly confirms newly created test users and avoids sending a confirmation email.
4. Open **Authentication → Users**. If the failed address already appears as an unconfirmed test user, delete it before trying the signup again.

For production, configure **Authentication → Custom SMTP**, turn **Confirm email** back on, and configure a mobile confirmation redirect before accepting public users. Do not leave confirmation disabled for a public deployment.

The password entered on this screen is a new password for **Arrumo**. It is not the Gmail or Hotmail password. Mailbox access is connected separately after login through OAuth. The current MVP monitors Gmail only; Outlook/Hotmail inbox monitoring is not yet implemented.

Install dependencies and let Expo align package versions:

```bash
npm install
npx expo install --fix
npx expo-doctor@latest
```

The native identifiers are configured as `com.pezevedo.arrumo`.

The Gmail callback uses the custom scheme `arrumo://`, so use a native development or preview build rather than relying on Expo Go:

```bash
npx expo run:android
```

On macOS for iOS:

```bash
npx expo run:ios
```

After the app opens:

1. Create an account using a Arrumo password. If signup fails, the app now displays the Supabase error code and an actionable explanation directly on the screen.
2. Open **Expenses** and tap **Scan email**.
3. Tap **Connect Gmail** and approve read-only access.
4. Tap **Scan inbox now** for the first import.
5. Tap **Add expense** and choose **Every month** for rent or another fixed payment.
6. Open **Income** to add a salary or a dated extra-income payment.
7. In **Expenses**, tap **Import Millennium XLSX** to select an account or credit-card **Saldos e movimentos** export, review the suggested seller/category/date/value, and save the selected expenses.

## Email behavior

Each scan checks up to the 50 newest inbox messages from the previous 30 days. Previously processed Gmail message IDs are skipped. The parser:

- Creates a `pending` bill when creditor, amount and deadline are sufficiently clear.
- Creates a `needs_review` bill when the message looks financial but the amount or deadline is uncertain.
- Ignores messages without a reliable billing signal.

The full email body is processed transiently and is not saved. The database keeps only limited metadata such as sender, subject, received time, parse result and Gmail message ID.

## Recurring and payment behavior

A monthly rule has a creditor, value, currency, due day, first month and payment split. For months that do not contain the selected day, the final calendar day is used. If the first month is earlier than the current month, the app generates each unpaid month as its own bill line so old debt remains visible.

Split payments are tracked by fractions, not typed payment values. A bill marked as `1/2` has two payment parts. Pressing **Paid 1/2** records the first half; pressing **Paid 2/2** completes it. For recurring debt, payment actions apply to the oldest unpaid line in that recurring series first. Database uniqueness prevents duplicate recurring months if Cron retries. Deleting a rule stops future generation while preserving bills already created.

## Millennium import behavior

Arrumo does not collect or store Millennium credentials. The user exports account or credit-card **Saldos e movimentos** from Millennium as XLSX and selects that file in the app. Arrumo reads it locally on the phone. Account exports contribute debit movements; credit-card exports contribute individual purchases and fees while refunds and repayments are ignored. The workbook is never uploaded or stored, and the import does not use a paid AI service.

Confirmed rows are saved as paid bank expenses with the suggested seller, date, value and category. A per-user transaction fingerprint prevents overlapping exports from creating duplicate expenses. Grouped credit-card repayments from an account export are excluded by default when reviewing, because the credit-card export provides the individual purchases. They can still be enabled manually when only the account export is being used. Direct account synchronization remains a separate future option that would require a licensed PSD2 provider and explicit bank consent.

## Current MVP limitations

- Gmail is the only email provider.
- Automatic detection runs on the Cron interval, so a new bill can take up to roughly five minutes to appear.
- Small text-based PDF attachments are parsed when the email body is not clear enough. Image-only/scanned invoices are not parsed without OCR.
- The parser is deterministic and does not invent missing data. New sender-specific rules can be added in `email-parser.ts`.
- Store release signing, Google restricted-scope verification/security assessment, privacy policy and app-store metadata are deployment tasks, not embedded credentials.
- Account and credit-card exports can overlap through the grouped card repayment, so use the credit-card export for the individual card expenses and exclude the grouped repayment from the account review.

## Tests

Parser and recurring-date tests do not require Supabase:

```bash
npm test
```

The test suite covers Supabase authentication and Edge Function diagnostics, OAuth-state signing helpers, Gmail body cleanup, sender normalization, attachment handling, PDF text extraction, Portuguese/English billing messages, European/US date and money formats, split-payment allocation, recurring-date behavior, and monthly income projections.

After installing mobile dependencies:

```bash
cd mobile
npm run typecheck
```
