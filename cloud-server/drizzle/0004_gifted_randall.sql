CREATE TABLE "categorization_override" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"category" text NOT NULL,
	CONSTRAINT "categorization_override_mailbox_id_message_id_pk" PRIMARY KEY("mailbox_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "categorization_override" ADD CONSTRAINT "categorization_override_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;