import { fromDate } from "@internationalized/date";
import { categoryDefinitions, type CategoryDefinition } from "../../settings/categorization";

export const sampleLabels = {
  Design: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  Projects: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  Personal: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  Finance: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  Updates: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
} as const;

export type MessageLabel = keyof typeof sampleLabels;

export function messageCategoryLabel(category?: string, categories: CategoryDefinition[] = categoryDefinitions) {
  return categories.find((item) => item.id === category && item.id !== "uncategorized")?.name;
}

export type Message = {
  id: string;
  mailboxId?: string;
  sender: string;
  senderEmail?: string | null;
  to?: string[];
  cc?: string[];
  replyTo?: string[];
  subject: string;
  preview: string;
  html?: string;
  receivedAt: Date;
  unread: boolean;
  starred?: boolean;
  labelIds?: string[];
  label?: MessageLabel;
  category?: string;
  body?: string;
  hasAttachments?: boolean;
  attachments?: string[];
};

export type MailLabel = { id: string; name: string };
export type MessageAction =
  | "read"
  | "unread"
  | "archive"
  | "trash"
  | "star"
  | "unstar"
  | "snooze"
  | "add-label"
  | "remove-label";

export type MessageEntry = { message: Message; index: number };
export type MessageGroup = { name: string; entries: MessageEntry[] };

export function groupEntriesByCategory(entries: MessageEntry[], categories: CategoryDefinition[] = categoryDefinitions): MessageGroup[] {
  const groups = categories.filter((category) => category.id !== "uncategorized").map((category) => ({
    id: category.id, name: category.name, entries: [] as MessageEntry[],
  }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  const unlabelled: MessageEntry[] = [];
  for (const entry of entries) {
    const group = entry.message.category ? byId.get(entry.message.category) : undefined;
    (group?.entries ?? unlabelled).push(entry);
  }
  return [...groups, { id: "uncategorized", name: "No label", entries: unlabelled }]
    .filter((group) => group.entries.length > 0)
    .map(({ name, entries }) => ({ name, entries }));
}

export function hasAttachments(message: Message) {
  return Boolean(message.hasAttachments || message.attachments?.length);
}

export function senderInitials(sender: string) {
  const parts = sender
    .replace(/[<>]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  const letters = parts.map((part) => [...part].find((char) => /\p{L}|\p{N}/u.test(char)) ?? "").join("");
  return letters.toUpperCase() || "?";
}

/** Person shown in the message list: recipients for drafts, otherwise the sender. */
export function listCorrespondent(message: Pick<Message, "sender" | "senderEmail" | "to">, folderId?: string) {
  if (folderId === "drafts") {
    const recipients = message.to?.map((value) => value.trim()).filter(Boolean) ?? [];
    return {
      label: recipients.length ? recipients.join(", ") : "(No recipient)",
      email: null as string | null,
    };
  }
  return { label: message.sender, email: message.senderEmail ?? null };
}

export const timeGroups = ["Today", "This week", "Last week", "Earlier this month", "Last month", "Earlier"];

export function createTimeGrouper(now: Date, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const current = fromDate(now, timeZone);
  // Use UTC for calendar arithmetic after extracting the date in the selected zone.
  const today = new Date(Date.UTC(current.year, current.month - 1, current.day));
  const thisWeek = new Date(today);
  thisWeek.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  const lastWeek = new Date(thisWeek);
  lastWeek.setUTCDate(thisWeek.getUTCDate() - 7);
  const thisMonth = Date.UTC(current.year, current.month - 1, 1);
  const lastMonth = Date.UTC(current.year, current.month - 2, 1);

  return (receivedAt: Date) => {
    const date = fromDate(receivedAt, timeZone);
    const day = Date.UTC(date.year, date.month - 1, date.day);
    if (day >= today.getTime()) return "Today";
    if (day >= thisWeek.getTime()) return "This week";
    if (day >= lastWeek.getTime()) return "Last week";
    if (day >= thisMonth) return "Earlier this month";
    if (day >= lastMonth) return "Last month";
    return "Earlier";
  };
}

export function formatReceived(receivedAt: Date, timeZone?: string) {
  const group = createTimeGrouper(new Date(), timeZone)(receivedAt);
  return new Intl.DateTimeFormat(undefined, group === "Today"
    ? { timeZone, hour: "numeric", minute: "2-digit" }
    : { timeZone, month: "short", day: "numeric" }
  ).format(receivedAt);
}
