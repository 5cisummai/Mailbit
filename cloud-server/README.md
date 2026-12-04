# cloud-server

Bun + Hono + PostgreSQL + Drizzle Kit + Better Auth server.

## Setup

1. Install dependencies:

   ```bash
   bun add hono better-auth drizzle-orm postgres
   bun add --dev @types/bun drizzle-kit typescript
   ```

2. Configure the environment:

   ```bash
   cp .env.example .env
   ```

   Set `DATABASE_URL` and replace `BETTER_AUTH_SECRET` with a long random value.

3. Start PostgreSQL, generate the Drizzle artifacts, push the schema, and run the dev server:

   ```bash
   bun run dev:setup
   ```

The `dev:setup` script runs `docker compose up -d --wait postgres`,
`db:generate-auth`, `db:generate`, `db:push`, and then `dev`. Docker
must be installed and running.

To run only the server after the database is already ready:

   ```bash
   bun run dev
   ```

For production, use:

   ```bash
   bun run start
   ```

The health check is available at `GET /health`. Better Auth is mounted at
`/api/auth/*`, and `GET /api/me` demonstrates session-protected access.

Add domain routes under `src/routes/` and business logic under
`src/services/`. Add domain tables to `src/db/app-schema.ts`; Better Auth's
generated tables are in `src/db/auth-schema.ts`.

## Google and Microsoft sign-in

Add each provider's client ID and secret to `.env` and restart the API.
A provider is enabled when both of its values are set.

| Provider ID | Environment variables | Local callback URL |
| --- | --- | --- |
| `google` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `http://localhost:3000/api/auth/callback/google` |
| `microsoft` | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | `http://localhost:3000/api/auth/callback/microsoft` |

Create a Google OAuth client for a Web application. In Microsoft Entra,
register a Web redirect URI and select the account type that includes
both organizational directories and personal Microsoft accounts. Add
`email` as an optional ID token claim for organizational accounts.
For other environments, register the callback URLs using the corresponding
`BETTER_AUTH_URL`.

Start sign-in with Better Auth's `signIn.social({ provider })` or
`POST /api/auth/sign-in/social`. These sign-ins request identity scopes.
Mailbox access requires separate authorization.

## Desktop connection

The desktop development server runs at `http://localhost:1420`. Set `CORS_ORIGIN`
to that origin (or a comma-separated list of allowed frontend origins) and restart
the API. Tauri's local application origins are also trusted. The desktop uses
Better Auth bearer sessions. Google and Microsoft sign-in open the system browser
and exchange the result for a desktop session through a short-lived, single-use
handoff. The handoff is stored in server memory, so desktop sign-in requests must
reach the same server process for the duration of the flow. Mailbox endpoints
are placeholders and return HTTP 501.
