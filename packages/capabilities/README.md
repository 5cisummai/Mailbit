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
