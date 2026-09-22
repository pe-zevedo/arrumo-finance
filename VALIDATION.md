# Validation record

Validation updated on 2026-09-22 for Arrumo's personal-finance foundation.

## Passed

- `npm test` passes the backend and shared-logic suite.
- `cd mobile && npm run typecheck` passes.
- Expense labels persist on one-time bills, recurring rules and generated recurring expense rows.
- Salary dates clamp safely to the final day of short months.
- Current-month income totals include salaries and only extra income dated within that month.
- Database tables for expenses, income and division rules use owner-scoped Row Level Security.
- Gmail OAuth tokens remain backend-only and encrypted.
- The active mobile shell contains only Expenses, Income and Division.

## Environment-limited checks

This repository is not linked to a live Arrumo Supabase project yet, so the new migration and native OAuth flow were not deployed or exercised against production services.
