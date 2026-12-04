import { Hono } from "hono";
import { sessionMiddleware } from "../../middleware/session";
import type { AppEnv } from "../../types/context";

const mailboxes = new Hono<AppEnv>();

mailboxes.use("*", sessionMiddleware, async (c, next) => {
  c.header("Cache-Control", "no-store");

  if (!c.get("session")) {
    return c.json({ error: { code: "UNAUTHORIZED" } }, 401);
  }

  await next();
});

mailboxes.get("/", (c) => {
  // TODO: List the current user's connected mailboxes and connection statuses.
  return c.json({ error: { code: "NOT_IMPLEMENTED" } }, 501);
});

mailboxes.get("/:mailboxId/messages", (c) => {
  // TODO: Verify mailbox ownership, validate cursor and limit, and return a normalized inbox page.
  return c.json({ error: { code: "NOT_IMPLEMENTED" } }, 501);
});

mailboxes.get("/:mailboxId/messages/:messageId", (c) => {
  // TODO: Verify mailbox ownership and fetch the normalized message body on demand without persisting it.
  return c.json({ error: { code: "NOT_IMPLEMENTED" } }, 501);
});

mailboxes.post("/:mailboxId/messages/batch-get", (c) => {
  // TODO: Verify mailbox ownership, accept up to 20 message IDs, and return a result for each ID.
  return c.json({ error: { code: "NOT_IMPLEMENTED" } }, 501);
});

export default mailboxes;
