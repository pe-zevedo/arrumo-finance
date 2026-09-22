# Arrumo development notes

## Product invariants

- A user can only access their own `expenses`, `recurring_rules`, `income_sources` and `division_rules` through Row Level Security.
- Gmail OAuth tokens never enter the mobile app and must always be encrypted before database storage.
- Email imports are idempotent. Keep the unique `(user_id, source_message_id)` and `(user_id, gmail_message_id)` protections.
- Recurring generation is idempotent. Keep the unique `(recurring_rule_id, occurrence_month)` protection.
- An uncertain email becomes `needs_review`; do not invent a value or deadline.
- Do not store full email bodies unless the product owner explicitly accepts the privacy impact.
- Bank credentials must never enter the app. Future Millennium bcp imports must use a licensed PSD2 provider, explicit user consent and idempotent transaction IDs.

## Stack

- Mobile: Expo / React Native / TypeScript.
- Backend: Supabase Postgres, Auth, Row Level Security and Edge Functions.
- Email provider in this MVP: Gmail API with `gmail.readonly`.
- Automatic processing: Supabase Cron calls `gmail-sync`; a second job calls `recurring-generate`.
- Personal finance navigation has exactly three workspaces: Expenses, Income and Division.

## Validation

- Run all backend utility tests from the repository root: `npm test`.
- Run the mobile type check after installing dependencies: `cd mobile && npm run typecheck`.
- Use `npx expo-doctor@latest` after dependency changes.
