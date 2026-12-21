import { z } from "zod";

const id = z.string();
const timestamp = z.iso.datetime({ offset: true });
const nothing = z.undefined();
const created = z.strictObject({ id });
const category = z.strictObject({ id, name: z.string() });
const emailLink = z.strictObject({ type: z.literal("email"), id });
const status = z.enum(["open", "completed"]);
const taskFields = {
  title: z.string(),
  source: emailLink.optional(),
  dueAt: timestamp.optional(),
};

export const emailSnapshot = z.strictObject({
  id,
  threadId: id,
  from: z.strictObject({ address: z.string() }),
  subject: z.string(),
});
const emailDetails = emailSnapshot.extend({
  isRead: z.boolean(),
  isArchived: z.boolean(),
});

const emailSearchResult = emailSnapshot.extend({
  from: emailSnapshot.shape.from.extend({ name: z.string() }),
  receivedAt: timestamp.nullable(),
  isRead: z.boolean(),
  isStarred: z.boolean(),
  hasAttachments: z.boolean(),
});
const emailContent = emailSearchResult.extend({
  to: z.array(z.string()),
  body: z.string(),
});

export const emailEventPayload = z.strictObject({ email: emailSnapshot });
export const commandPayload = z.strictObject({
  selection: z.strictObject({ emails: z.array(emailSnapshot) }),
});
export const scheduledPayload = z.strictObject({ jobId: id, data: z.json() });

export const metadataGrant = "email.read.metadata";
export const contentGrant = "email.read.content";
export const payloadGrants = {
  "email.received": [metadataGrant],
  "email.sent": [metadataGrant],
  command: [metadataGrant],
  scheduled: [],
} as const;

function operation<A extends z.ZodType, R extends z.ZodType>(
  args: A,
  result: R,
  extraGrants: readonly (typeof metadataGrant | typeof contentGrant)[] = [],
) {
  return { args, result, extraGrants } as const;
}

export const operations = {
  "email.search": operation(z.tuple([z.string().trim().min(2).max(250).regex(/^[^\x00-\x1f\x7f]+$/)]), z.array(emailSearchResult).max(20), [metadataGrant]),
  "email.read": operation(z.tuple([id]), emailContent, [metadataGrant, contentGrant]),
  "email.get": operation(z.tuple([id]), emailDetails, [metadataGrant]),
  "email.categorize": operation(z.tuple([id, z.string()]), nothing),
  "email.setPriority": operation(z.tuple([id, z.enum(["normal", "high"])]), nothing),
  "email.markRead": operation(z.tuple([id]), nothing),
  "email.archive": operation(z.tuple([id]), nothing),
  "email.createDraft": operation(z.tuple([z.strictObject({
    to: z.array(z.email()),
    subject: z.string(),
    body: z.string(),
    replyTo: id.optional(),
  })]), created),
  "category.list": operation(z.tuple([]), z.array(category)),
  "category.create": operation(z.tuple([category.pick({ name: true })]), category),
  "task.create": operation(z.tuple([z.strictObject(taskFields)]), created),
  "task.list": operation(z.tuple([z.strictObject({ status })]), z.array(
    z.strictObject({ id, status, ...taskFields }),
  )),
  "task.complete": operation(z.tuple([id]), nothing),
  "scheduler.schedule": operation(z.tuple([z.strictObject({
    at: timestamp, handler: z.string(), data: z.json(),
  })]), created),
  "scheduler.cancel": operation(z.tuple([id]), z.boolean()),
  "ai.matches": operation(z.tuple([z.strictObject({
    emailId: id, instruction: z.string(),
  })]), z.boolean(), [contentGrant]),
  "ai.classify": operation(z.tuple([z.strictObject({
    emailId: id, categories: z.array(z.string()),
  })]), z.string().nullable(), [contentGrant]),
  "storage.get": operation(z.tuple([z.string()]), z.json().optional()),
  "storage.set": operation(z.tuple([z.string(), z.json()]), nothing),
  "storage.delete": operation(z.tuple([z.string()]), nothing),
  "notify.send": operation(z.tuple([z.strictObject({
    title: z.string(), body: z.string(), link: emailLink.optional(),
  })]), created),
} as const;

export type OperationName = keyof typeof operations;
export type Grant = OperationName | typeof metadataGrant | typeof contentGrant;
export type OperationArgs<N extends OperationName> = z.infer<(typeof operations)[N]["args"]>;
export type OperationResult<N extends OperationName> = z.infer<(typeof operations)[N]["result"]>;
export type JsonValue = z.infer<ReturnType<typeof z.json>>;
export type EmailSnapshot = z.infer<typeof emailSnapshot>;
export type EmailEvent = "email.received" | "email.sent";

export function requiredGrants(name: OperationName): readonly Grant[] {
  return [name, ...operations[name].extraGrants];
}

// Classification is the one result whose validity depends on the call arguments.
export function validateClassification(
  { categories }: OperationArgs<"ai.classify">[0],
  result: unknown,
): OperationResult<"ai.classify"> {
  const value = operations["ai.classify"].result.parse(result);
  if (value !== null && !categories.includes(value)) {
    throw new RangeError("Classification must match a supplied category");
  }
  return value;
}

type Namespace<N extends string> = {
  [K in OperationName as K extends `${N}.${infer Method}` ? Method : never]:
    (...args: OperationArgs<K>) => Promise<OperationResult<K>>;
};

type Handler<T> = (payload: T) => void | Promise<void>;

export type Mailbit = {
  [K in OperationName as K extends `${infer N}.${string}` ? N : never]:
    K extends `${infer N}.${string}` ? Namespace<N> : never;
} & {
  on(event: EmailEvent, handler: Handler<z.infer<typeof emailEventPayload>>): void;
  command(name: string, handler: Handler<z.infer<typeof commandPayload>>): void;
  handler(name: string, handler: Handler<z.infer<typeof scheduledPayload>>): void;
};
