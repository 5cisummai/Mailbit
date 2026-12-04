import type { Component } from "svelte";
import { Archive, CircleAlert, FileText, Inbox, Mail, Send, Star, Trash2 } from "@lucide/svelte";

export type MailFolderId = "inbox" | "sent" | "drafts" | "spam" | "trash" | "archive" | "all" | "starred";

export type MailFolder = {
  id: MailFolderId;
  label: string;
  path: string;
  icon: Component;
  emptyStatus: string;
  listLabel: string;
};

export const mailFolders = {
  inbox: {
    id: "inbox",
    label: "Inbox",
    path: "/inbox",
    icon: Inbox,
    emptyStatus: "Your inbox is empty.",
    listLabel: "Inbox messages",
  },
  starred: {
    id: "starred",
    label: "Starred",
    path: "/starred",
    icon: Star,
    emptyStatus: "No starred messages.",
    listLabel: "Starred messages",
  },
  archive: {
    id: "archive",
    label: "Archive",
    path: "/archive",
    icon: Archive,
    emptyStatus: "Archive is empty.",
    listLabel: "Archived messages",
  },
  sent: {
    id: "sent",
    label: "Sent",
    path: "/sent",
    icon: Send,
    emptyStatus: "No sent messages.",
    listLabel: "Sent messages",
  },
  drafts: {
    id: "drafts",
    label: "Drafts",
    path: "/drafts",
    icon: FileText,
    emptyStatus: "No drafts.",
    listLabel: "Draft messages",
  },
  all: {
    id: "all",
    label: "All emails",
    path: "/all",
    icon: Mail,
    emptyStatus: "No emails yet.",
    listLabel: "All emails",
  },
  spam: {
    id: "spam",
    label: "Spam",
    path: "/spam",
    icon: CircleAlert,
    emptyStatus: "No spam messages.",
    listLabel: "Spam messages",
  },
  trash: {
    id: "trash",
    label: "Trash",
    path: "/trash",
    icon: Trash2,
    emptyStatus: "Trash is empty.",
    listLabel: "Trash messages",
  },
} as const satisfies Record<MailFolderId, MailFolder>;

export const mailFolderRoutes: Record<string, string> = Object.fromEntries(
  Object.values(mailFolders).map((folder) => [folder.label, folder.path]),
);

export function isMailFolderId(value: string): value is MailFolderId {
  return Object.hasOwn(mailFolders, value);
}
