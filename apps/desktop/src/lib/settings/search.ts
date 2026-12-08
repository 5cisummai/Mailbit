import { shortcutReference } from "../shortcuts";

export const settingsSections = [
  { id: "appearance", title: "Appearance" },
  { id: "mail-list", title: "Mail list" },
  { id: "reading", title: "Reading" },
  { id: "privacy", title: "Privacy" },
  { id: "smart-features", title: "AI features" },
  { id: "shortcuts", title: "Keyboard shortcuts" },
  { id: "account", title: "Account" },
  { id: "billing", title: "Billing" },
  { id: "about", title: "About" },
] as const;

export type SettingsSectionId = (typeof settingsSections)[number]["id"];

type SettingsSearchEntry = {
  id: string;
  section: SettingsSectionId;
  title: string;
  keywords: string;
};

// Keep this index aligned with the controls and information actually shown in Settings.
export const settingsSearchEntries: SettingsSearchEntry[] = [
  ...settingsSections.map(({ id, title }) => ({
    id: `section-${id}`,
    section: id,
    title,
    keywords: "section",
  })),
  { id: "theme", section: "appearance", title: "Theme", keywords: "appearance light dark system" },
  { id: "primary-color", section: "appearance", title: "Primary color", keywords: "accent buttons focus highlights" },
  { id: "mail-view", section: "mail-list", title: "View", keywords: "split full width message list layout" },
  { id: "mail-density", section: "mail-list", title: "Density", keywords: "comfortable balanced compact message list" },
  { id: "mail-labels", section: "mail-list", title: "Show labels", keywords: "label badges classification message list" },
  { id: "mail-snippets", section: "mail-list", title: "Show snippets", keywords: "preview subject message list" },
  { id: "mail-avatars", section: "mail-list", title: "Show sender avatars", keywords: "photos message list" },
  { id: "text-size", section: "reading", title: "Message text size", keywords: "font content" },
  { id: "plain-text", section: "reading", title: "Read as plain text", keywords: "formatting remote images" },
  { id: "mark-read", section: "reading", title: "Mark as read", keywords: "opening message manual" },
  { id: "remote-images", section: "privacy", title: "Remote images in messages", keywords: "block proxy tracking" },
  { id: "sender-photos", section: "privacy", title: "Sender photos", keywords: "google microsoft contacts directory avatars" },
  { id: "agent", section: "smart-features", title: "Agent", keywords: "ai assistant chat disable enable mailbox tasks" },
  { id: "categorization", section: "smart-features", title: "Smart categorization", keywords: "ai classifier categories mailbox enable stop" },
  { id: "profile-time-zone", section: "account", title: "Time zone", keywords: "profile inbox dates today auto device" },
  { id: "mailboxes", section: "account", title: "Mailboxes", keywords: "provider permissions access accounts" },
  { id: "session", section: "account", title: "Session", keywords: "sign out device" },
  { id: "account-export", section: "account", title: "Export account data", keywords: "download copy JSON" },
  { id: "account-delete", section: "account", title: "Delete account", keywords: "remove profile data" },
  { id: "ai-usage", section: "billing", title: "AI usage", keywords: "allowance limit quota reset" },
  { id: "plans", section: "billing", title: "Plans", keywords: "free plus pro upgrade subscription payment" },
  { id: "app-version", section: "about", title: "Mailbit version", keywords: "app version build release" },
  { id: "platform", section: "about", title: "Platform", keywords: "operating system os device" },
  { id: "diagnostics", section: "about", title: "Diagnostics", keywords: "copy troubleshooting support app version platform" },
  ...shortcutReference.map((shortcut) => ({
    id: `shortcut-${shortcut.id}`,
    section: "shortcuts" as const,
    title: shortcut.title,
    keywords: `${shortcut.keys} ${shortcut.context} ${shortcut.description}`,
  })),
];

export function searchSettings(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  return settingsSearchEntries.filter((entry) => {
    const section = settingsSections.find(({ id }) => id === entry.section);
    const text = `${entry.title} ${section?.title ?? ""} ${entry.keywords}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
