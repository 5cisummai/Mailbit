import { boolean, customType, index, integer, jsonb, pgTable, primaryKey, foreignKey, text, timestamp } from "drizzle-orm/pg-core";
import { account, user } from "./auth-schema";
import type { Category, CategoryDefinition } from "../services/categorization";

export const billingAccount = pgTable("billing_account", {
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }).primaryKey(),
  customerId: text("customer_id").unique(),
  checkoutId: text("checkout_id"),
  plan: text().notNull().default("free"),
  paidUntil: timestamp("paid_until", { withTimezone: true }),
});

export const aiBudget = pgTable("ai_budget", {
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }).notNull(),
  month: text().notNull(),
  usedMicros: integer("used_micros").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.userId, table.month] })]);

export const aiCharge = pgTable("ai_charge", {
  id: text().primaryKey(),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }).notNull(),
  month: text().notNull(),
  operation: text().notNull(),
  amountMicros: integer("amount_micros").notNull(),
  generationId: text("generation_id"),
  settled: boolean().notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userSettings = pgTable("user_settings", {
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }).primaryKey(),
  semanticSearchGeneration: text("semantic_search_generation"),
  cloudAnalytics: boolean("cloud_analytics"),
  cloudAnalyticsId: text("cloud_analytics_id"),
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

export const categorizationBackfill = pgTable("categorization_backfill", {
  mailboxId: text("mailbox_id").notNull(),
  version: integer().notNull(),
  cursor: text(),
  discovered: integer().notNull().default(0),
  done: boolean().notNull().default(false),
  lease: text(),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
  error: text(),
}, (table) => [
  primaryKey({ columns: [table.mailboxId, table.version] }),
  foreignKey({ columns: [table.mailboxId, table.version], foreignColumns: [categorizationView.mailboxId, categorizationView.version] }).onDelete("cascade"),
]);

export const categorizationSync = pgTable("categorization_sync", {
  mailboxId: text("mailbox_id").primaryKey().references(() => categorizationMailbox.mailboxId, { onDelete: "cascade" }),
  checkpoint: text(),
  pageCursor: text("page_cursor"),
  initializing: boolean().notNull().default(true),
  subscriptionId: text("subscription_id"),
  address: text(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  requested: boolean().notNull().default(true),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
  lease: text(),
  error: text(),
});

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
  payloadId: text("payload_id"),
  category: text().$type<Category>(),
  incoming: boolean().notNull().default(false),
  attempts: integer().default(0).notNull(),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lease: text(),
}, (table) => [primaryKey({ columns: [table.mailboxId, table.messageId, table.version] })]);

const halfVector = customType<{ data: number[]; driverData: string }>({
  dataType: () => "halfvec(512)",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value),
});

export const mailEmbeddingJob = pgTable("mail_embedding_job", {
  mailboxId: text("mailbox_id").notNull().references(() => account.id, { onDelete: "cascade" }),
  messageId: text("message_id").notNull(),
  generation: text().notNull(),
  incoming: boolean().notNull(),
  attempts: integer().notNull().default(0),
  finished: boolean().notNull().default(false),
  lease: text(),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.mailboxId, table.messageId] }),
  index("mail_embedding_job_pending_idx").on(table.finished, table.incoming, table.availableAt),
]);

export const mailEmbeddingChunk = pgTable("mail_embedding_chunk", {
  mailboxId: text("mailbox_id").notNull(),
  messageId: text("message_id").notNull(),
  position: integer().notNull(),
  embedding: halfVector().notNull(),
}, (table) => [
  primaryKey({ columns: [table.mailboxId, table.messageId, table.position] }),
  foreignKey({
    columns: [table.mailboxId, table.messageId],
    foreignColumns: [mailEmbeddingJob.mailboxId, mailEmbeddingJob.messageId],
  }).onDelete("cascade"),
]);

export const mailRule = pgTable("mail_rule", {
  id: text().primaryKey(),
  mailboxId: text("mailbox_id").notNull().references(() => account.id, { onDelete: "cascade" }),
  config: jsonb().notNull(),
  enabled: boolean().notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("mail_rule_mailbox_idx").on(table.mailboxId)]);

export const mailRuleRun = pgTable("mail_rule_run", {
  ruleId: text("rule_id").notNull().references(() => mailRule.id, { onDelete: "cascade" }),
  messageId: text("message_id").notNull(),
  email: jsonb().notNull(),
  status: text().notNull().default("pending"),
  result: jsonb(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.ruleId, table.messageId] }),
  index("mail_rule_run_queue_idx").on(table.status, table.createdAt),
]);

export const agentConversation = pgTable("agent_conversation", {
  id: text().primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  mailboxId: text("mailbox_id").references(() => account.id, { onDelete: "set null" }),
  title: text().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("agent_conversation_user_updated_idx").on(table.userId, table.updatedAt)]);

export type AgentActivity = {
  id: string;
  action: "code" | "search" | "read" | "reasoning";
  status: "running" | "done" | "error";
  count?: number;
  durationMs?: number;
  summary?: string;
  code?: string;
  query?: string;
  preview?: { subject: string; sender: string; receivedAt?: string; snippet?: string }[];
  error?: string;
};

export const agentTurn = pgTable("agent_turn", {
  id: text().primaryKey(),
  conversationId: text("conversation_id").notNull().references(() => agentConversation.id, { onDelete: "cascade" }),
  prompt: text().notNull(),
  reply: text(),
  status: text().$type<"pending" | "completed" | "failed">().notNull().default("pending"),
  activity: jsonb().$type<AgentActivity[]>().notNull().default([]),
  notes: jsonb().$type<string[]>().notNull().default([]),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("agent_turn_conversation_created_idx").on(table.conversationId, table.createdAt)]);
