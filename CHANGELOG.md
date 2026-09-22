# Changelog

## 0.1.0 - 2026-09-22

### Added

- Created Arrumo as an independent personal-finance application.
- Added Expenses, Income and Division navigation.
- Added one-time and monthly expenses with labels.
- Added salary pay days and dated extra-income records.
- Added current-month expected-income totals.
- Added the Division data model for future allocation categories.
- Preserved Gmail bill scanning and recurring expense generation.
- Prepared idempotent bank transaction storage for a future PSD2 provider.

### Removed

- Removed the copied organization-income workflow, report templates, OneDrive archive, OCR functions and related database migrations.

### Validation

- Mobile TypeScript typecheck passes.
- Automated shared-logic tests pass.
