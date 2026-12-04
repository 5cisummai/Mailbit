import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { account, user } from "./auth-schema";
import type { boundedSummary, Category, CategoryDefinition } from "../services/categorization";

export const userSettings = pgTable("user_settings", {
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }).primaryKey(),
  appearance: text(),
  primaryColor: text("primary_color"),
  mailListDensity: text("mail_list_density"),
  mailListLabels: boolean("mail_list_labels"),
  mailListSnippets: boolean("mail_list_snippets"),
  mailListAvatars: text("mail_list_avatars"),
  readingTextSize: text("reading_text_size"),
  markRead: text("mark_read"),
  plainTextReading: boolean("plain_text_reading"),
});

export const categorizationMailbox = pgTable("categorization_mailbox", {
  mailboxId: text("mailbox_id").references(() => account.id, { onDelete: "cascade" }).primaryKey(),
  generation: text(),
  version: integer().notNull().default(1),
  revision: text().notNull().default("initial"),
  prompt: text(),
  categories: jsonb().$type<CategoryDefinition[]>(),
});

// Versions are immutable category sets. Version 1 is the built-in view.
export const categorizationView = pgTable("categorization_view", {
  mailboxId: text("mailbox_id").notNull().references(() => categorizationMailbox.mailboxId, { onDelete: "cascade" }),
  version: integer().notNull(),
  name: text(),
  prompt: text(),
  categories: jsonb().$type<CategoryDefinition[]>(),
}, (table) => [primaryKey({ columns: [table.mailboxId, table.version] })]);

export const categorizationOverride = pgTable("categorization_override", {
  mailboxId: text("mailbox_id").notNull().references(() => categorizationMailbox.mailboxId, { onDelete: "cascade" }),
  messageId: text("message_id").notNull(),
  version: integer().notNull().default(1),
  category: text().$type<Category>().notNull(),
}, (table) => [primaryKey({ columns: [table.mailboxId, table.messageId, table.version] })]);

export const categorizationItem = pgTable("categorization_item", {
  mailboxId: text("mailbox_id").notNull().references(() => categorizationMailbox.mailboxId, { onDelete: "cascade" }),
  messageId: text("message_id").notNull(),
  version: integer().notNull(),
  summary: jsonb().$type<ReturnType<typeof boundedSummary>>(),
  category: text().$type<Category>(),
  attempts: integer().default(0).notNull(),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lease: text(),
}, (table) => [primaryKey({ columns: [table.mailboxId, table.messageId, table.version] })]);
