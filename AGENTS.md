# Mailbit agent instructions

## Security-critical features

- Fail closed when a required security control is unavailable or fails. Surface an actionable error and let the user retry after restoring the control.
- Desktop authentication requires the operating system's credential store. Never fall back to webview storage, files, or an in-memory-only session. Activate a new session only after secure storage succeeds. An existing token in legacy storage may be read for migration only, and can be used to authenticate requests only after migration succeeds.


## Database

- Keep the Drizzle TypeScript schema under `cloud-server/src/db/` as the source of truth.
- After changing it, run `bun run db:generate` from `cloud-server`, review the SQL under `cloud-server/drizzle/`, and commit the migration with the schema change.
- Apply migrations with `bun run db:migrate` (local Postgres, disposable integration databases, and Railway pre-deploy). Do not rely on `db:push` for shared or production databases.

## Desktop releases

- Only prepare or create a release when the user explicitly says it is ready for release. Routine builds, installs, commits, and pushes do not authorize bumping the release version, creating or pushing a release tag, triggering the release workflow, or publishing a draft.
- Follow [the desktop release runbook](apps/desktop/RELEASING.md). Bump the version in `apps/desktop/src-tauri/tauri.conf.json` before tagging, and make sure the matching `app-v<version>` tag points to the intended source commit.
- Update the [marketing site changelog](marketing/src/routes/changelog/+page.svelte) for every desktop release before tagging. Label unsigned builds as test builds.
- Tag pushes run the signed release workflow. It verifies the notarized macOS installer and updater feed in a draft. Publish the verified draft manually for a production release.
- For testing without Apple credentials, manually run **Desktop release** on the matching tag with `unsigned_macos` selected. The workflow uploads only the universal DMG to a separate draft prerelease. Keep unsigned builds out of the production updater feed.
