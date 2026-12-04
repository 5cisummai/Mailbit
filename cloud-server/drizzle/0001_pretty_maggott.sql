CREATE TABLE "categorization_item" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"version" integer NOT NULL,
	"summary" jsonb,
	"category" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"lease" text,
	CONSTRAINT "categorization_item_mailbox_id_message_id_version_pk" PRIMARY KEY("mailbox_id","message_id","version")
);
--> statement-breakpoint
CREATE TABLE "categorization_mailbox" (
	"mailbox_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categorization_item" ADD CONSTRAINT "categorization_item_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorization_mailbox" ADD CONSTRAINT "categorization_mailbox_mailbox_id_account_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;