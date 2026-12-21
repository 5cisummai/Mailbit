# cloud-server

Bun + Hono + PostgreSQL + Drizzle Kit + Better Auth server.

## Setup

1. Install dependencies:

   ```bash
   bun install --frozen-lockfile
   ```

2. Configure the environment:

   ```bash
   cp .env.example .env
   ```

   Set `DATABASE_URL` and replace `BETTER_AUTH_SECRET` with a long random value.

3. Start PostgreSQL, apply migrations, and run the dev server.

   ```bash
   bun run dev:setup
   ```

The `dev:setup` script starts the local Postgres container, runs `db:migrate`, then starts
the server. After editing the Drizzle schema, run `bun run db:generate` from
`cloud-server`, review the SQL under `drizzle/`, commit it, then `bun run db:migrate`.
Production applies the same checked-in migrations on Railway pre-deploy over the private
`DATABASE_URL` (not from GitHub Actions).

To run only the server after the database is already ready:

   ```bash
   bun run dev
   ```

The cloud server consumes the internal `packages/capabilities` package through a
relative file dependency. Railway builds need the repository root as their build
context, with install, start, and pre-deploy commands run from `cloud-server`. See
`cloud-server/railway.toml` for the migration command.

For production, use:

   ```bash
   bun run start
   ```

`GET /live` reports whether the process is running. `GET /health` checks
PostgreSQL readiness and returns 503 when the database check fails or times out.
Better Auth is mounted at `/api/auth/*`, and `GET /api/me` demonstrates
session-protected access.

Add domain routes under `src/routes/` and business logic under
`src/services/`. Add domain tables to `src/db/app-schema.ts`; Better Auth's
generated tables are in `src/db/auth-schema.ts`.

## Google and Microsoft sign-in

Add each provider's client ID and secret to `.env` and restart the API.
A provider is enabled when both of its values are set.

| Provider ID | Environment variables | Local sign-in callback | Local mailbox callback |
| --- | --- | --- | --- |
| `google` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `http://localhost:3000/api/auth/callback/google` | `http://localhost:3000/api/auth/desktop/mailbox-callback/google` |
| `microsoft` | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | `http://localhost:3000/api/auth/callback/microsoft` | `http://localhost:3000/api/auth/desktop/mailbox-callback/microsoft` |

Create a Google OAuth client for a Web application. In Microsoft Entra,
register a Web redirect URI and select the account type that includes
both organizational directories and personal Microsoft accounts. Add
`email` as an optional ID token claim for organizational accounts.
For other environments, register the callback URLs using the corresponding
`BETTER_AUTH_URL`.

Sign-in requests identity scopes. Connecting a mailbox from Account settings
requests mailbox read/write and send access (`gmail.modify` + `gmail.send`,
or `Mail.ReadWrite` + `Mail.Send`), contact access, and offline access.
Enable the Gmail API and People API in
the Google Cloud project. New Google apps in testing mode only work for configured test
users; restricted scopes can require Google verification before broader release.
Microsoft organization policies can require administrator consent.
Existing mailbox grants keep working. Use Reconnect in Account settings to
refresh permissions while staying signed in. Preserve the mailbox identity
index when regenerating the auth schema.

### Permission diagnostics

The server writes structured JSON diagnostics for desktop OAuth flows, stored mailbox
capabilities, rejected provider requests, and mailbox actions. `oauth.authorization_started`
shows the requested scopes; `mailbox.capabilities` shows the scopes stored for an
account and the capabilities Mailbit derives from them. Stored scopes are not proof of
the current provider token's permissions. Account references are pseudonymous and change
on each server restart. These diagnostics omit tokens, message content, email addresses, URLs, and
provider error descriptions. Set `MAILBIT_DIAGNOSTICS=false` to turn these diagnostics
off. Restart or redeploy the server for code and environment changes to take effect.

Better Auth encrypts newly stored access and refresh tokens with `BETTER_AUTH_SECRET`.
Keep that secret stable and back it up securely: changing it without a token migration
makes encrypted provider tokens unreadable. Existing plaintext tokens are not migrated
by enabling this option; reauthorization replaces them as provider tokens are issued.

## Desktop connection

The desktop development server runs at `http://localhost:1420`. Set `CORS_ORIGIN`
to that origin (or a comma-separated list of allowed frontend origins) and restart
the API. Tauri's local application origins are also trusted. The desktop uses
Better Auth bearer sessions. Google and Microsoft sign-in open the system browser
and exchange the result for a desktop session through a short-lived, single-use
handoff. The handoff is stored in server memory, so desktop sign-in requests must
reach the same server process for the duration of the flow. The inbox lists and reads
messages for the signed-in provider. The desktop UI currently exposes inbox reading. The API also supports connecting
accounts and requesting additional permissions, changing messages, and sending mail.

### Server tests

Run the database-backed server suite with:

```bash
bun run test:integration
```

This starts a disposable PostgreSQL container, applies checked-in
migrations, runs the suite, and removes the container on exit.
Docker and installed Bun dependencies are required. Tests use a fixed
`mailbit_test` database name inside that disposable container. A Bun test
preload refuses execution without the integration runner marker and that exact
database name, so `bun test` cannot silently connect to a `.env` developer or
production database. Keep database-backed tests under the preload guard.

### Request limits

The MVP rate limiter and categorization payload store use process memory, so run a single API
instance. When placing the API behind a reverse proxy, set
`RATE_LIMIT_TRUSTED_PROXIES` to the exact immediate peer IP addresses and have
the proxy overwrite `X-Real-IP` with the client's address. Requests from any
other peer are keyed by the peer address and cannot choose their own rate-limit
identity.

### Billing and AI allowances

Free includes $2 of AI usage per month. Plus costs $10/month and includes $5,
and Pro costs $30/month and includes $10. Allowances are per Mailbit user,
reset at midnight UTC on the first of each month, and do not roll over.
Upgrades increase the current month's allowance without resetting usage.
Subscriptions renew separately on the Stripe billing date.

1. Apply migrations (`bun run db:migrate`). In Stripe test mode, create recurring monthly USD Prices
   for Plus ($10) and Pro ($30), enable the Customer Portal, and set
   `STRIPE_SECRET_KEY`, `STRIPE_PLUS_PRICE_ID`, `STRIPE_PRO_PRICE_ID`, and
   `BILLING_RETURN_URL` (a fixed HTTPS page).
2. Register `POST /webhooks/stripe` and set `STRIPE_WEBHOOK_SECRET`. Subscribe to
   `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`,
   `customer.subscription.updated`, and `customer.subscription.deleted`.
   Configure portal downgrades and cancellations for the end of the paid period.
3.    Configure `AI_CLASSIFICATION_MAX_MICROS` and `AI_PROPOSAL_MAX_MICROS` on the
   API using conservative per-request upper bounds for the enabled
   models and routing policy. One dollar equals 1,000,000 microdollars. AI
   requests require these bounds. Recheck them before changing model pricing,
   routing, or input and output limits.

The desktop API accepts Mailbit bearer sessions. `GET /v1/billing` returns the
plan, current usage, limit, and reset date. `POST /v1/billing/checkout` takes
`{"plan":"plus"}` or `{"plan":"pro"}`, and `POST /v1/billing/portal` returns the
customer's portal URL. A browser redirect never grants a paid plan. In new
authenticated server handlers use `await requirePlan(userId, "plus")` or
`await requirePlan(userId, "pro")` from the billing service to enforce plan access.

The AI interceptor reserves the configured maximum before calling the Gateway
and settles with the reported cost. Unverified calls keep their reservation
for reconciliation in `ai_charge` and return an error. Monitor unresolved or
over-bound charges before raising quota or switching models.

### Mailbox API

#### Categorization

Apply migrations before starting the API. Use an AI Gateway project
with Gateway-managed provider credentials (no BYOK). Run
`bun src/probe-categorization.ts` to compare Jev and d1.2 and test the proposal
model on synthetic emails.
The probe and in-process worker use the AI SDK's built-in Gateway authentication.
For local OIDC, the SDK can use a Vercel CLI-linked project to resolve and
refresh development credentials. No manual token export is needed.
Categorization defaults to `typesafe-ai/jev`; `CATEGORIZATION_MODEL` can override it
with another model that meets both privacy requirements.
Proposals use `CATEGORIZATION_PROPOSAL_MODEL` (default `openai/gpt-4.1-mini`).
Gateway lists OpenAI as supporting both policies, but actual availability depends
on the model, account and region; verify with the probe. ZDR requires an eligible
Gateway account. Never use BYOK without independently ensuring both guarantees:
Gateway does not enforce the no-training filter on BYOK.
The API process runs the categorization worker loops in-process. Optional
standalone runs still work with `bun src/categorization-worker.ts`.
Both ZDR and no prompt training are required
for every decision and proposal; there is no fallback to a less restrictive request.

`POST /v1/mailboxes/:mailboxId/categorization` enables categorization and schedules
a worker backfill of up to 200 recent inbox messages for each saved view. `GET` on the same path returns progress.
The response includes `taxonomy: { version, prompt, categories }`; the default
taxonomy contains primary, updates, promotions, newsletters, and the reserved
system category `uncategorized`.
`DELETE` stops categorization, removes incomplete summaries and leases, and
retains completed categories. A later `POST` can enable it again. A model
request already in flight cannot be recalled, but its result will not be saved
after the stop.
Message lists and message details include `category` for completed
classifications. Status includes discovery progress and any reconnect or retry
state for background intake. Completed classifications and manual overrides are
stored per view in Mailbit. Categorization never writes provider labels.

Queued excerpts live in process memory for at most two hours from fetch time.
They are discarded on expiry, completion, stop, or process restart, and are never
written to Postgres. Postgres stores job metadata and category results, and AI
Filter proposals still process inbox samples in memory. Keep a single API
replica so the in-process store stays coherent with the worker loops.

If your local database still has the old summary column, stop the API
before pushing the current schema. The push drops that column. Existing saved
categories and overrides remain available. Stop and re-enable categorization
to discard old unfinished jobs and start a new backfill. Existing backups and
recovery logs may still contain old summaries.

To roll out incoming sync, set `CATEGORIZATION_INCOMING_SYNC=true` on the API
with the same database and Better Auth configuration.
Set `CATEGORIZATION_WEBHOOK_ORIGIN` to the public HTTPS API origin
and `CATEGORIZATION_WEBHOOK_SECRET` to a stable random secret of at least 32
characters for Microsoft Graph client-state validation. Graph validates
`POST /webhooks/categorization/outlook` when the worker creates a subscription.

For Gmail, configure a Pub/Sub topic in the Google OAuth project's Cloud project
and grant `gmail-api-push@system.gserviceaccount.com` Pub/Sub Publisher on it.
Set `CATEGORIZATION_GMAIL_TOPIC` to its full topic resource name. Create an
authenticated push subscription to `POST /webhooks/categorization/gmail` on the
HTTPS API. Set `CATEGORIZATION_GMAIL_PUSH_AUDIENCE` to the audience configured on
that subscription and `CATEGORIZATION_GMAIL_PUSH_SERVICE_ACCOUNT` to its push
identity's email. See the
[Gmail push guide](https://developers.google.com/workspace/gmail/api/guides/push)
and [Graph webhook guide](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks).

The worker renews subscriptions, syncs on verified notifications, and checks
for missed changes every 15 minutes. A lost provider cursor schedules a
bounded recovery backfill. Stopping categorization cancels local sync and
backfill work. Provider subscriptions stop being renewed and expire naturally.
Leave `CATEGORIZATION_INBOX_FALLBACK=true` until a new message in both Gmail and
Outlook is categorized while Mailbit is closed. Then set it to `false` on the API
to turn off enqueueing on inbox reads.

`POST /v1/mailboxes/:mailboxId/categorization/propose` accepts JSON
`{"prompt":"..."}` and returns `{prompt,categories:[{id,name,description}]}`.
The server sends up to 30 recent inbox summaries (sender, subject and preview,
bounded to 256, 300 and 600 characters) and the prompt to the private model;
message IDs and bodies are excluded. The response is a draft and does not change
the taxonomy. Prompts must be nonempty and at most 2,000 characters.

`POST /v1/mailboxes/:mailboxId/categorization/apply` accepts
`{prompt,categories,version}`. Supply the currently observed version; concurrent
updates return 409. A stop or enable during the provider fetch also causes 409;
fetch the current status before retrying. Apply saves the new view and schedules
up to 200 recent inbox messages for that view in the same transaction. Categories
must contain 2–8 unique IDs and names, with lowercase ASCII IDs starting with a
letter, at most 40 characters, using letters, digits, hyphens or underscores.
Names and descriptions are required and limited to 80 and 300 characters
respectively. `uncategorized` is reserved and added by the server. Apply
increments the version even for identical
definitions; previous manual overrides and completed results remain stored under
their original view and are returned when that view is selected. In-flight
results for a stopped generation or deleted view are discarded.

Message list, detail, and batch-get responses include a top-level `taxonomy`
with the same version and category definitions used for their message categories.
When categorization storage is unavailable, `taxonomy` is null and no categories
are included. Use this response taxonomy to label categories, not a separately
fetched settings response that could have changed concurrently.

`PUT /v1/mailboxes/:mailboxId/messages/:messageId/category` requires a Mailbit
session and an owned mailbox. Send `application/json` with the category and
the version of the taxonomy displayed to the user, for example
`{"category":"uncategorized","version":1}`. Allowed values are IDs in the active
taxonomy, including `uncategorized`. A successful response is `200` with
`{"category":"uncategorized","version":1}`. A stale version returns 409 and
does not save; refresh the taxonomy and ask the user to choose again. The message ID is
validated but is not checked with the provider; no provider permission or
network request is required for the correction. The last saved manual choice
wins within the active taxonomy, including after stopping or restarting the worker.
It cancels queued work; an in-flight model request cannot be
recalled, but its result cannot replace the choice. Manual categories count as
completed in the categorization status. Mailbit does not modify the source
mailbox.

Remote images use the authenticated `POST /v1/remote-images/sign` endpoint.
See the [remote image proxy configuration](../remote-proxy/README.md) for
the Cloudflare Worker origin, shared signing secret, and CORS origins.

### User settings API

The settings table is owned by the Mailbit user and is deleted with that user.
Use a Mailbit session for `GET /v1/settings` and `PATCH /v1/settings`.
Both return `{ "settings": { ... } }` with `Cache-Control: no-store`. A new
user receives an empty settings object; absent keys mean no synced choice has
been saved, not an instruction to overwrite a device's existing preference.

PATCH requires `application/json` and a nonempty object of allowed settings.
Unknown keys and invalid values reject the entire request. Only provided keys
change; concurrent writes to different keys are preserved, while the last
database write wins for the same key. Supported keys and values are:

- `appearance`: `system`, `light`, `dark`
- `primaryColor`: `default`, `violet`, `blue`, `teal`, `green`, `orange`, `rose`
- `mailListDensity`: `comfortable`, `balanced`, `compact`
- `mailListLabels`, `mailListSnippets`, `plainTextReading`: booleans
- `mailListAvatars`: `always`, `photos`, `never`
- `readingTextSize`: `small`, `normal`, `large`
- `markRead`: `opening`, `manual`

For example, `PATCH /v1/settings` with `{"appearance":"dark"}` updates only
appearance. Layout and privacy settings, mailbox data, and credentials are not
accepted. The desktop client caches portable choices per authenticated user,
retains pending edits while offline, and retries after connectivity returns.
Unowned legacy local preferences are not automatically uploaded or attributed
to a newly signed-in user; device-local layout and privacy choices remain local.
Settings coverage is included in `bun run test:integration`.

### Mailbox endpoints

Use a Mailbit bearer session. `GET /v1/mailboxes` lists the current user's Google
and Microsoft accounts; `GET /v1/mailboxes/:mailboxId` returns one owned account
or 404. Each contains `id`, `provider`, `email`, `connected`, `status`, `canRead`,
`canModify`, and `canSend`. The email comes from the provider and persists for
newly connected mailboxes. Responses are not cacheable and never include
provider credentials. A provider read check distinguishes `connected`,
`needs_reconnect`, and `unavailable`. Capability flags reflect the granted scopes.
Message list and detail routes are under
`/v1/mailboxes/:mailboxId/messages`.

There is no mailbox disconnect endpoint. Safe disconnect requires provider
revocation/unlink behavior and safeguards for accounts used to sign in.

Start a mailbox connection with an authenticated `POST /api/auth/desktop/create`
and `{"provider":"google","intent":"mailbox"}` (or `"microsoft"`). Include
`mailboxId` to reconnect a specific existing mailbox. Open the returned URL and
poll `POST /api/auth/desktop/poll/:id` with the same bearer session and the
returned secret. Status is `pending`, `complete`, `canceled`, or `failed`.
Completion returns the mailbox ID. Cancel an in-flight attempt with
`POST /api/auth/desktop/cancel/:id` and the same credentials.

Each grant is tied to the verified provider account ID, so distinct addresses
can belong to one Mailbit user. Reconnect requires the original provider account
and updates its grant in place. A newly connected mailbox does not become a
Mailbit sign-in method.

- `PATCH /v1/mailboxes/:mailboxId/messages/:messageId` accepts `{ "action": "read" }`.
  Supported actions are `read`, `unread`, `archive`, and `trash`.
- `POST /v1/mailboxes/:mailboxId/messages/send` accepts `to` (an array of email
  addresses), `subject`, and `body` (plain text). A 202 response means the
  provider accepted the request.

### Product analytics

Apply the schema update before enabling cloud analytics. Existing accounts begin
with analytics off. Set `MAILBIT_POSTHOG_PROJECT_TOKEN` to the US PostHog project
capture token in the API and categorization worker environments to enable
delivery for opted-in accounts. The desktop build reads the same variable at
compile time. Leave it unset in local and CI builds unless a dedicated PostHog
test project is configured.

Before configuring production builds, verify the outgoing payload and PostHog
deletion using synthetic consented accounts in a separate test project. Keep
administrative credentials outside app builds and capture runtimes.

## Semantic mail search

The database needs pgvector 0.7 or later before running migrations. Local
Compose and the integration runner use the pgvector PostgreSQL 18 image.
Provision the extension on the deployment database before deploying the schema
change.

To make the opt-in setting available, set `MAIL_SEMANTIC_SEARCH=true` and
configure `AI_EMBEDDING_MAX_MICROS` with the maximum expected cost of one
embedding request, including up to 12 message chunks. The existing AI Gateway
account must support zero-data-retention routing for OpenAI embeddings. Enable
Semantic mail search in Privacy settings to start indexing.

The worker indexes incoming messages discovered by the existing mailbox sync
when it is enabled. It also indexes Inbox pages loaded in the app and messages
discovered by categorization backfill. Gmail and Outlook search covers mail
that has not been indexed. Disabling semantic search deletes the user's queued
jobs and stored vectors.

## Incoming mail rules

Enable incoming sync with the existing provider watch and webhook configuration
(`CATEGORIZATION_INCOMING_SYNC=true`). Rules work with AI categorization disabled.
The first watch establishes a cursor. Rules process new messages discovered by
subsequent syncs.

Use the authenticated mailbox API to create a rule with
`POST /v1/mailboxes/:mailboxId/rules`:

```json
{
  "version": 1,
  "trigger": "email.received",
  "conditions": [{ "kind": "senderDomainIs", "value": "usc.edu" }],
  "actions": [{ "kind": "email.markRead" }, { "kind": "email.archive" }]
}
```

All conditions must match. Conditions support exact sender, exact sender domain,
and case-insensitive subject substring. Actions support categorizing by name in
the current taxonomy, marking as read, and archiving. If used, archive must come
last because it can change a provider message ID. Creating a rule approves the
listed actions for that mailbox. Rules are immutable; disable a rule and create
a replacement to change it. There is a limit of 20 enabled rules per mailbox.

List rules at `GET /v1/mailboxes/:mailboxId/rules`, view the latest 50 outcomes at
`GET /v1/mailboxes/:mailboxId/rules/:ruleId/runs`, and disable a rule with
`DELETE /v1/mailboxes/:mailboxId/rules/:ruleId`. Disabling prevents future actions
after the worker observes it. A provider request already in flight can finish.

The worker claims queued runs once and stops at the first unsuccessful action.
It records interrupted runs without replaying them because a provider may
already have accepted a write. Rule config is data, with no JavaScript execution.
