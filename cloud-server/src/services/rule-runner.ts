import { z } from "zod";
import { emailSnapshot } from "@mailbit/capabilities";
import { invokeCapability } from "./capabilities";

const text = z.string().trim().min(1).max(250);

const condition = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("senderIs"), value: z.email() }),
  z.strictObject({
    kind: z.literal("senderDomainIs"),
    value: z.string().max(253).regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i),
  }),
  z.strictObject({ kind: z.literal("subjectContains"), value: text }),
]);

const action = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("email.categorize"), category: text }),
  z.strictObject({ kind: z.literal("email.markRead") }),
  z.strictObject({ kind: z.literal("email.archive") }),
]);

export const ruleConfig = z.strictObject({
  version: z.literal(1),
  trigger: z.literal("email.received"),
  conditions: z.array(condition).min(1).max(10),
  actions: z.array(action).min(1).max(3),
}).refine(
  ({ actions }) => new Set(actions.map(({ kind }) => kind)).size === actions.length,
  { path: ["actions"], message: "Each action may appear only once." },
).refine(
  ({ actions }) => actions.slice(0, -1).every(({ kind }) => kind !== "email.archive"),
  { path: ["actions"], message: "Archive must be the last action because moving a message can change its ID." },
);

export type RuleConfig = z.infer<typeof ruleConfig>;

type CapabilityContext = Parameters<typeof invokeCapability>[0];

// Construct this from an approved server-side revision, never from a client request.
type ApprovedRule = Pick<CapabilityContext, "userId" | "mailboxId" | "hasGrant"> & {
  config: unknown;
  isActive: () => Promise<boolean>;
};

type IncomingEmailEvent = {
  type: "email.received";
  userId: string;
  mailboxId: string;
  email: z.infer<typeof emailSnapshot>;
};

type ActionKind = RuleConfig["actions"][number]["kind"];
type RunResult =
  | { status: "skipped"; reason: "scope" | "conditions"; completed: [] }
  | { status: "stopped"; reason: "inactive" | "metadata-grant"; completed: ActionKind[] }
  | { status: "failed"; action: ActionKind; completed: ActionKind[] }
  | { status: "completed"; completed: ActionKind[] };

export async function runIncomingEmailRule(rule: ApprovedRule, event: IncomingEmailEvent): Promise<RunResult> {
  if (rule.userId !== event.userId || rule.mailboxId !== event.mailboxId) {
    return { status: "skipped", reason: "scope", completed: [] };
  }

  const config = ruleConfig.parse(rule.config);
  if (await rule.hasGrant("email.read.metadata") !== true) {
    return { status: "stopped", reason: "metadata-grant", completed: [] };
  }
  const email = emailSnapshot.parse(event.email);
  const sender = email.from.address.toLowerCase();
  const domain = sender.slice(sender.lastIndexOf("@") + 1);
  const subject = email.subject.toLowerCase();
  const matches = config.conditions.every(({ kind, value }) => {
    const expected = value.toLowerCase();
    switch (kind) {
      case "senderIs": return sender === expected;
      case "senderDomainIs": return sender.includes("@") && domain === expected;
      case "subjectContains": return subject.includes(expected);
    }
  });
  if (!matches) return { status: "skipped", reason: "conditions", completed: [] };

  const completed: ActionKind[] = [];
  for (const step of config.actions) {
    try {
      if (await rule.isActive() !== true) return { status: "stopped", reason: "inactive", completed };
      if (await rule.hasGrant("email.read.metadata") !== true) {
        return { status: "stopped", reason: "metadata-grant", completed };
      }
      const args = step.kind === "email.categorize" ? [email.id, step.category] : [email.id];
      await invokeCapability(rule, step.kind, args);
      completed.push(step.kind);
    } catch {
      return { status: "failed", action: step.kind, completed };
    }
  }
  return { status: "completed", completed };
}
