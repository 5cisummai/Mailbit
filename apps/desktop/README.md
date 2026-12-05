# Mailbit Desktop

Desktop app using Tauri 2, SvelteKit, TypeScript, and Vite.

## Development

```sh
bun install
bun run tauri dev
```

The desktop app connects to `http://localhost:3000` by default. Set `VITE_API_URL`
before starting or building the app to use another server (use HTTPS outside local
development). Start the cloud server and its PostgreSQL database first. Configure
the server's `CORS_ORIGIN` to include the Vite origin, `http://localhost:1420`.

Mailbit saves desktop sessions in macOS Keychain, Windows Credential Manager, or
Linux Secret Service. On Linux, run a Secret Service provider in your desktop
session. Mailbit requires a working credential store to sign in and restore
a desktop session. Google and Microsoft sign-in
open in the system browser and return the session to Mailbit. Configure the
provider credentials and callback URLs on the API server first. Mailbox access
requires separate authorization.

## Releasing

Start a new release only when explicitly asked to prepare one. Routine builds,
installs, commits, and pushes do not trigger this process.

See the [release runbook](RELEASING.md) for repository settings, signing keys,
and release verification.

1. Bump `version` in `src-tauri/tauri.conf.json` and commit the change.
2. Tag that commit as `app-v<version>` (for example, `app-v0.1.1`) and push the
   tag. This starts the signed **Desktop release** workflow.
3. For production, wait for the signed build and updater checks to pass, then
   manually publish the verified draft in the public downloads repository.

For an unsigned macOS test build, go to **Actions → Desktop release → Run
workflow**, select the matching tag, and enable `unsigned_macos`. This mode
requires the downloads repository, release token, and HTTPS API URL, but no
Apple signing credentials or Tauri updater keys. Download the universal DMG
from the separate draft prerelease. It has no updater feed, and Gatekeeper may
block it. If Apple credentials are missing, the automatic signed run triggered
by the tag can fail without blocking the manual unsigned run.
