CREATE TABLE "ai_budget" (
	"user_id" text NOT NULL,
	"month" text NOT NULL,
	"used_micros" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_budget_user_id_month_pk" PRIMARY KEY("user_id","month")
);
--> statement-breakpoint
CREATE TABLE "ai_charge" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"month" text NOT NULL,
	"operation" text NOT NULL,
	"amount_micros" integer NOT NULL,
	"generation_id" text,
	"settled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_account" (
	"user_id" text PRIMARY KEY NOT NULL,
	"customer_id" text,
	"checkout_id" text,
	"plan" text DEFAULT 'free' NOT NULL,
	"paid_until" timestamp with time zone,
	CONSTRAINT "billing_account_customer_id_unique" UNIQUE("customer_id")
);
--> statement-breakpoint
CREATE TABLE "categorization_backfill" (
	"mailbox_id" text NOT NULL,
	"version" integer NOT NULL,
	"cursor" text,
	"discovered" integer DEFAULT 0 NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"lease" text,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text,
	CONSTRAINT "categorization_backfill_mailbox_id_version_pk" PRIMARY KEY("mailbox_id","version")
);
--> statement-breakpoint
CREATE TABLE "categorization_item" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"version" integer NOT NULL,
	"payload_id" text,
	"category" text,
	"incoming" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"lease" text,
	CONSTRAINT "categorization_item_mailbox_id_message_id_version_pk" PRIMARY KEY("mailbox_id","message_id","version")
);
--> statement-breakpoint
CREATE TABLE "categorization_mailbox" (
	"mailbox_id" text PRIMARY KEY NOT NULL,
	"generation" text,
	"version" integer DEFAULT 1 NOT NULL,
	"revision" text DEFAULT 'initial' NOT NULL,
	"prompt" text,
	"categories" jsonb
);
--> statement-breakpoint
CREATE TABLE "categorization_override" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"category" text NOT NULL,
	CONSTRAINT "categorization_override_mailbox_id_message_id_version_pk" PRIMARY KEY("mailbox_id","message_id","version")
);
--> statement-breakpoint
CREATE TABLE "categorization_sync" (
	"mailbox_id" text PRIMARY KEY NOT NULL,
	"checkpoint" text,
	"page_cursor" text,
	"initializing" boolean DEFAULT true NOT NULL,
	"subscription_id" text,
	"address" text,
	"expires_at" timestamp with time zone,
	"requested" boolean DEFAULT true NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "categorization_view" (
	"mailbox_id" text NOT NULL,
	"version" integer NOT NULL,
	"name" text,
	"prompt" text,
	"categories" jsonb,
	CONSTRAINT "categorization_view_mailbox_id_version_pk" PRIMARY KEY("mailbox_id","version")
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"cloud_analytics" boolean,
	"cloud_analytics_id" text,
	"appearance" text,
	"primary_color" text,
	"mail_list_density" text,
	"mail_list_labels" boolean,
	"mail_list_snippets" boolean,
	"mail_list_avatars" text,
	"reading_text_size" text,
	"mark_read" text,
	"plain_text_reading" boolean
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"mailbox_email" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_budget" ADD CONSTRAINT "ai_budget_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_charge" ADD CONSTRAINT "ai_charge_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_account" ADD CONSTRAINT "billing_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_backfill" ADD CONSTRAINT "categorization_backfill_mailbox_id_version_categorization_view_mailbox_id_version_fk" FOREIGN KEY ("mailbox_id","version") REFERENCES "public"."categorization_view"("mailbox_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_item" ADD CONSTRAINT "categorization_item_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_mailbox" ADD CONSTRAINT "categorization_mailbox_mailbox_id_account_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_override" ADD CONSTRAINT "categorization_override_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_sync" ADD CONSTRAINT "categorization_sync_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_view" ADD CONSTRAINT "categorization_view_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "account_mailbox_provider_identity_idx" ON "account" USING btree ("provider_id","account_id") WHERE provider_id in ('mailbox-google', 'mailbox-microsoft');--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");