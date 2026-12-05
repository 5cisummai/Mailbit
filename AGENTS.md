# Mailbit agent instructions

## Security-critical features

- Fail closed when a required security control is unavailable or fails. Surface an actionable error and let the user retry after restoring the control.
- Desktop authentication requires the operating system's credential store. Never fall back to webview storage, files, or an in-memory-only session. Activate a new session only after secure storage succeeds. An existing token in legacy storage may be read for migration only, and can be used to authenticate requests only after migration succeeds.


## Database

- Keep the Drizzle TypeScript schema under `cloud-server/src/db/` as the source of truth.
- After changing it, run `bun run db:generate` from `cloud-server`, review the SQL under `cloud-server/drizzle/`, and commit the migration with the schema change.
- Apply migrations with `bun run db:migrate` (local Postgres, disposable integration databases, and Railway pre-deploy). Do not rely on `db:push` for shared or production databases.
