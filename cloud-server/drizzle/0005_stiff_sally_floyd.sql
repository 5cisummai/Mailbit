ALTER TABLE "categorization_override" DROP CONSTRAINT "categorization_override_mailbox_id_message_id_pk";--> statement-breakpoint
ALTER TABLE "categorization_mailbox" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "categorization_mailbox" ADD COLUMN "prompt" text;--> statement-breakpoint
ALTER TABLE "categorization_mailbox" ADD COLUMN "categories" jsonb;--> statement-breakpoint
ALTER TABLE "categorization_override" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "categorization_override" ADD CONSTRAINT "categorization_override_mailbox_id_message_id_version_pk" PRIMARY KEY("mailbox_id","message_id","version");