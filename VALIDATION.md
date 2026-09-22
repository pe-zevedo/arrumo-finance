# Validation record

Validation updated on 2026-09-04 for version 0.1.5.

## Passed

- `npm test`: 36/36 tests passed.
  - Four Supabase signup/login error-code tests.
  - Five new Edge Function diagnostics tests covering a missing deployment, missing Gmail secrets, incompatible JWT verification, hidden response-body decoding, and an unknown worker failure.
  - OAuth-state base64url and HMAC helpers.
  - Gmail HTML-body cleanup, sender normalization, attachment handling and PDF text extraction.
  - Portuguese and English invoice extraction.
  - European and US money/date formats.
  - Fraction-based split payments and oldest-first recurring payment allocation.
  - Missing-field review behavior.
  - False-positive protection for a travel booking.
  - Recurring year rollover, short-month due dates and immediate mobile generation of current/backlog rows.
- `cd mobile && npm run typecheck` passed.
- `cd mobile && npx expo-doctor@latest` passed 21/21 checks after upgrading to Expo SDK 57.
- JavaScript syntax check passed for the cross-platform secret generator.
- Supabase migration `202609010002_split_payments.sql` was applied to project `YOUR_PROJECT_REF`.
- Supabase migration `202609010003_backfill_recurring_occurrences.sql` was applied to project `YOUR_PROJECT_REF`.
- Supabase Edge Function `recurring-generate` was deployed after adding split-aware generation.
- Supabase Edge Function `gmail-sync` was deployed after adding text-PDF attachment parsing.
- Secret scan found placeholders and explanatory strings only; no Google, Supabase, email, or private-key credentials are committed.

## Environment-limited checks

This Windows environment does not have the Android SDK or Xcode. Therefore these live checks are not claimed:

- A native APK/AAB/IPA build.
- Completing a live Google OAuth token exchange and Gmail scan inside the mobile UI.

The mobile changes use the existing Supabase and React Native APIs already declared by the project.
