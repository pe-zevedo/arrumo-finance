# Changelog

## 0.1.10 - 2026-09-08

### Fixed

- OCR now reads only checked euro fields and ignores totals, contributor numbers, and dates.
- Simplified the review model to Dízimo, Promessa de fé, and Primícias.
- Promessa de fé is stored as one value, regardless of whether the form labels it Provedor or Ofertas.

## 0.1.9 - 2026-09-08

### Changed

- Corrected income grouping: Dízimos, Promessas de fé (Oferta + Provedor), and Primícias are now separate totals.
- Expected cash deposit now includes cash from all three groups.
- Weekly reports preserve Primícias separately from Promessas de fé.

## 0.1.8 - 2026-09-08

### Changed

- Switched income handwriting recognition back to the Supabase OpenAI OCR function so the app runs in Expo Go.
- Added the configured `OPENAI_API_KEY` to the Supabase Edge Function environment.
- Removed the custom native OCR build requirement for this version.

## 0.1.7 - 2026-09-08

### Changed

- Replaced paid cloud handwriting recognition with free on-device OCR using Apple Vision on iOS and ML Kit on Android.
- Added a custom development-build profile because native OCR is not available in Expo Go.

### Validation

- `npm test` passes 39/39 tests.
- `cd mobile && npm run typecheck` passes.

## 0.1.6 - 2026-09-08

### Added

- Added an Income tab with camera capture, handwriting extraction, editable review, multiple entries, offering totals, and weekly workbook export.
- Added Supabase storage and database support for weekly income report files.
- Added the `income-parse` and `income-report` Edge Functions.

### Validation

- `npx expo-doctor@latest` passes 21/21 checks.
- `cd mobile && npm run typecheck` passes.
- `npm test` passes 37/37 tests.

## 0.1.5 - 2026-09-04

### Fixed

- Upgraded the mobile app to Expo SDK 57 so it opens in the current iOS Expo Go build.
- Added an explicit “Existing debt” selector for monthly bills.
- Monthly debt start month is now shown only when “Has debt” is selected, making rent backlog setup clear.

### Validation

- `npx expo-doctor@latest` passes 21/21 checks.
- `cd mobile && npm run typecheck` passes.
- `npm test` passes 36/36 tests.

## 0.1.4 - 2026-09-01

### Fixed

- Monthly rules now create their current-month bill line inside the mobile save flow instead of only requesting the backend generator.
- Current and overdue recurring lines are upserted with the existing duplicate protection, so saved rules show in Upcoming immediately.
- A database backfill adds missing active recurring occurrences through the current month for rules that were already created.

### Validation

- Added tests for immediate recurring row generation in the mobile app.

## 0.1.3 - 2026-09-01

### Added

- Dashboard now separates confirmed current-month payments, upcoming open current-month bills, and overdue unpaid debt.
- Recurring rules can start in an earlier month to generate overdue backlog lines.
- Bills and recurring rules can use fraction-based splits: full, 1/2, 1/3 or 1/4.
- Payment actions apply to the oldest unpaid recurring line first.
- Split payment progress is shown as paid parts, such as `1/2 paid`.

### Validation

- 34/34 automated tests pass, including split-payment and oldest-first payment allocation.
- Mobile TypeScript typecheck passes.

## 0.1.1 — 2026-09-01

### Fixed

- Account-creation failures now remain visible in the login screen instead of relying only on a generic alert.
- Supabase Auth error codes are translated into actionable setup instructions.
- `email_address_not_authorized` now explains the default SMTP restriction and the development/production fixes.
- Invalid Supabase URL/key and network failures now show targeted guidance.
- Email and password validation runs before sending the request.

### Clarified

- The first password is a new Arrumo password, not the Gmail or Hotmail password.
- Connecting a mailbox is a separate OAuth step after login.
- The current MVP monitors Gmail only; Outlook/Hotmail monitoring is not included yet.

### Validation

- 21 automated tests pass, including four new authentication-error tests.
- Mobile TypeScript source passes a strict compiler check using local declarations for unavailable dependencies.

## 0.1.2 — 2026-09-01

### Fixed

- Gmail connection errors now display the actual Edge Function status and response body instead of only “Edge Function returned a non-2xx status code”.
- Protected function calls explicitly include the current Arrumo access token.
- Edge Functions now support both current Supabase key dictionaries (`SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS`) and legacy key environment variables.
- `gmail-auth-start` validates all Gmail OAuth secrets before redirecting to Google and returns actionable error codes.
- Google callback failures are shown inside the app and written to Edge Function logs.

### Validation

- Added tests for missing deployment, missing Gmail secrets, incompatible JWT verification, response-body decoding, and unknown worker errors.
- 26/26 automated tests pass; all 35 TypeScript/TSX source files pass syntax/transpile validation.
