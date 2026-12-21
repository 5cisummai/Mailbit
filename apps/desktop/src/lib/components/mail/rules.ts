export type ConditionKind = "senderIs" | "senderDomainIs" | "subjectContains";
export type ActionKind = "email.categorize" | "email.markRead" | "email.archive";

export type RuleCondition =
  | { kind: "senderIs"; value: string }
  | { kind: "senderDomainIs"; value: string }
  | { kind: "subjectContains"; value: string };

export type RuleAction =
  | { kind: "email.categorize"; category: string }
  | { kind: "email.markRead" }
  | { kind: "email.archive" };

export type RuleConfig = {
  version: 1;
  trigger: "email.received";
  conditions: RuleCondition[];
  actions: RuleAction[];
};

export type MailRule = {
  id: string;
  mailboxId: string;
  config: RuleConfig;
  enabled: boolean;
  createdAt: string;
};

export type RuleRun = {
  messageId: string;
  status: string;
  result: unknown;
  createdAt: string;
  startedAt: string | null;
};

export const CONDITION_OPTIONS: { value: ConditionKind; label: string; placeholder: string }[] = [
  { value: "senderIs", label: "Sender is", placeholder: "person@example.com" },
  { value: "senderDomainIs", label: "Sender domain is", placeholder: "example.com" },
  { value: "subjectContains", label: "Subject contains", placeholder: "invoice" },
];

export const ACTION_OPTIONS: { value: ActionKind; label: string }[] = [
  { value: "email.categorize", label: "Categorize" },
  { value: "email.markRead", label: "Mark as read" },
  { value: "email.archive", label: "Archive" },
];

export const MAX_CONDITIONS = 5;
export const MAX_ACTIONS = 3;

export function conditionLabel(kind: ConditionKind) {
  return CONDITION_OPTIONS.find((option) => option.value === kind)?.label ?? kind;
}

export function actionLabel(kind: ActionKind) {
  return ACTION_OPTIONS.find((option) => option.value === kind)?.label ?? kind;
}

export function summarizeCondition(condition: RuleCondition) {
  switch (condition.kind) {
    case "senderIs":
      return `Sender is ${condition.value}`;
    case "senderDomainIs":
      return `Sender domain is ${condition.value}`;
    case "subjectContains":
      return `Subject contains “${condition.value}”`;
    default: {
      const _exhaustive: never = condition;
      return _exhaustive;
    }
  }
}

export function summarizeAction(action: RuleAction) {
  switch (action.kind) {
    case "email.categorize":
      return `Categorize as ${action.category}`;
    case "email.markRead":
      return "Mark as read";
    case "email.archive":
      return "Archive";
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export function summarizeRule(config: RuleConfig) {
  const when = config.conditions.map(summarizeCondition).join(" and ");
  const then = config.actions.map(summarizeAction).join(", then ");
  return `When ${when}, then ${then}`;
}

export function formatRuleDate(value: string, timeZone?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function availableActionKinds(selected: ActionKind[], currentIndex?: number): ActionKind[] {
  const used = new Set(selected.filter((_, index) => index !== currentIndex));
  return ACTION_OPTIONS.map(({ value }) => value).filter((kind) => !used.has(kind));
}

/** Keep archive last when present; drop duplicate kinds. */
export function normalizeActions<T extends { kind: ActionKind }>(actions: T[]): T[] {
  const seen = new Set<ActionKind>();
  const unique: T[] = [];
  let archive: T | undefined;
  for (const action of actions) {
    if (seen.has(action.kind)) continue;
    seen.add(action.kind);
    if (action.kind === "email.archive") archive = action;
    else unique.push(action);
  }
  if (archive) unique.push(archive);
  return unique.slice(0, MAX_ACTIONS);
}
