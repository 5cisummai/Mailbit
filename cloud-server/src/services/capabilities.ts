import {
  operations, requiredGrants, type Grant, type OperationArgs, type OperationName, type OperationResult,
} from "@mailbit/capabilities";
import { categorizeMessageByName, categorySnapshot } from "./categorization-jobs";
import {
  createDraft, mailActionToken, MailError, mutateMessage, ownedMailbox, parseDraftContent,
  messageSearchResult, readMessageContent, readMessageSnapshot, searchMessages, type Mailbox,
} from "./mail";

type Context = {
  userId: string;
  mailboxId: string;
  headers?: Headers;
  hasGrant: (grant: Grant) => boolean | Promise<boolean>;
};

type Handler<N extends OperationName> =
  (mailbox: Mailbox, headers: Headers | undefined, ...args: OperationArgs<N>) => Promise<OperationResult<N>>;

class CapabilityUnavailable extends Error {
  readonly code = "CAPABILITY_UNAVAILABLE";
}

async function unavailable(): Promise<never> {
  throw new CapabilityUnavailable("This capability is not available yet.");
}

const handlers: { [N in OperationName]: Handler<N> } = {
  "email.search": async (mailbox, headers, query) => {
    const token = await mailActionToken(mailbox, headers, "read");
    return (await searchMessages(mailbox, token, query)).map(messageSearchResult);
  },
  "email.read": readMessageContent,
  "email.get": readMessageSnapshot,
  "email.categorize": (mailbox, _headers, id, name) => categorizeMessageByName(mailbox.id, id, name),
  "email.markRead": async (mailbox, headers, id) => {
    await mutateMessage(mailbox, headers, id, "read");
  },
  "email.archive": async (mailbox, headers, id) => {
    await mutateMessage(mailbox, headers, id, "archive");
  },
  "email.createDraft": async (mailbox, headers, input) => {
    // TODO: Create provider reply drafts when replyTo is supplied.
    if (input.replyTo !== undefined) return unavailable();
    const { id } = await createDraft(mailbox, headers, parseDraftContent(input, true));
    return { id };
  },
  "category.list": async (mailbox) => {
    const { taxonomy } = await categorySnapshot(mailbox.id, []);
    return taxonomy.categories.map(({ id, name }) => ({ id, name }));
  },
  // TODO: Add priority independent of provider stars and flags.
  "email.setPriority": unavailable,
  // TODO: Create a named category without replacing the current taxonomy.
  "category.create": unavailable,
  // TODO: Store a task with an optional email reference and due date.
  "task.create": unavailable,
  // TODO: List mailbox-scoped tasks by status.
  "task.list": unavailable,
  // TODO: Complete an existing mailbox-scoped task.
  "task.complete": unavailable,
  // TODO: Persist a scheduled callback for the approved script revision.
  "scheduler.schedule": unavailable,
  // TODO: Cancel a pending callback owned by the script.
  "scheduler.cancel": unavailable,
  // TODO: Run a content-granted, metered semantic match.
  "ai.matches": unavailable,
  // TODO: Run a content-granted, metered classification over supplied categories.
  "ai.classify": unavailable,
  // TODO: Read a JSON value from script and account scoped storage.
  "storage.get": unavailable,
  // TODO: Replace a JSON value in script and account scoped storage.
  "storage.set": unavailable,
  // TODO: Remove a key from script and account scoped storage.
  "storage.delete": unavailable,
  // TODO: Deliver notifications using the user's preferences.
  "notify.send": unavailable,
};

export async function invokeCapability<N extends OperationName>(
  context: Context, name: N, input: unknown,
): Promise<OperationResult<N>> {
  if (!Object.hasOwn(operations, name)) throw new MailError(400, "Unknown capability.");
  const operation = operations[name];
  const args = operation.args.parse(input) as OperationArgs<N>;
  for (const grant of requiredGrants(name)) {
    if (await context.hasGrant(grant) !== true) throw new MailError(403, "Capability grant required.");
  }
  const mailbox = await ownedMailbox(context.userId, context.mailboxId);
  const result = await handlers[name](mailbox, context.headers, ...args);
  return operation.result.parse(result) as OperationResult<N>;
}
