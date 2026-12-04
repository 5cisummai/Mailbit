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
ALTER TABLE "categorization_item" ADD COLUMN "incoming" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "categorization_backfill" ADD CONSTRAINT "categorization_backfill_mailbox_id_version_categorization_view_mailbox_id_version_fk" FOREIGN KEY ("mailbox_id","version") REFERENCES "public"."categorization_view"("mailbox_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_sync" ADD CONSTRAINT "categorization_sync_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;