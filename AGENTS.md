# Mailbit agent instructions

## Security-critical features

- Fail closed when a required security control is unavailable or fails. Surface an actionable error and let the user retry after restoring the control.
- Desktop authentication requires the operating system's credential store. Never fall back to webview storage, files, or an in-memory-only session. Activate a new session only after secure storage succeeds. An existing token in legacy storage may be read for migration only, and can be used to authenticate requests only after migration succeeds.


## Local database

- Keep the Drizzle TypeScript schema as the source of truth. After changing it, run `bun run db:push` from `cloud-server` against the local development database. Review any data-loss prompt before accepting it.
- Use schema push for local setup and disposable integration databases. Skip generating or checking in SQL migrations and snapshots while Mailbit is local-only.
