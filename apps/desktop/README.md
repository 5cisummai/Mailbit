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
