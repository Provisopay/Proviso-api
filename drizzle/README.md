# Migrations

Written by `pnpm db:generate` from `src/db/schema`. Never edit a merged migration; add a new one.

| File | Contents |
|---|---|
| `0000_initial.sql` | Every table from architecture section 7.2 (A-02) |
| `0001_auditors.sql` | `auditor_grants` for read-only auditor access (A-17) |

Apply with `pnpm exec drizzle-kit migrate` against `DATABASE_URL`. Not yet run against a real database in CI: that needs PostgreSQL in the workflow, which is a maintainer change to `.github/`.
