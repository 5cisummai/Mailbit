# @mailbit/capabilities

Private v0.1 contract for Mailbit's seven script capability areas. Run
`bun install`, `bun run typecheck`, and `bun test` in this directory.

Script authors can opt into the global declaration in their TypeScript project
using `import type {} from "@mailbit/capabilities/global"` in a project types file. Scripts use the
host-provided global directly and need no runtime imports:

```js
mailbit.on("email.received", async ({ email }) => {
  if (email.subject.startsWith("Invoice")) {
    await mailbit.email.setPriority(email.id, "high");
  }
});
```

Hosts import the registry directly:

```ts
import { operations, requiredGrants } from "@mailbit/capabilities";

const name = "email.archive";
const [emailId] = operations[name].args.parse(incomingArgs);
await authorizeCurrentAccount(requiredGrants(name), emailId);
const result = await archiveEmail(emailId);
return operations[name].result.parse(result);
```

The authorization and mail functions above belong to the host. Check current
grants and resource scope on every call and check `payloadGrants` before exposing
handler payloads. Use `validateClassification` to also check that a classification
result appears in the supplied categories. Treat all model results as advisory.

The host owns revision approval, handler registration and execution, isolation
and limits, account and script scoped persistence, scheduling, redelivery and
deduplication, and delivery under the user's notification preferences. Calls
take effect independently, and drafts require the user to send them.


## Email search and read

`mailbit.email.search(query)` runs keyword search in the current mailbox. It
requires `email.search` and `email.read.metadata` and returns up to 20 email
results with ID, thread ID, sender name and address, subject, received time
(`receivedAt`, in UTC, or `null` when unavailable), read and starred states,
and an attachment indicator. Search syntax follows the mailbox provider.

`mailbit.email.read(id)` accepts a message ID from the current mailbox, including
IDs returned by search. It requires `email.read`, `email.read.metadata`, and
`email.read.content`. It returns the same fields plus recipient display values
(`to`) and the full readable message body (`body`). HTML-only body text is
converted to plain text with links. Attachments are indicated separately.
`mailbit.email.get(id)` in the package is the metadata-only capability.
In Agent code, `get` is an alias for `read`.
