CREATE TABLE "categorization_view" (
	"mailbox_id" text NOT NULL,
	"version" integer NOT NULL,
	"prompt" text,
	"categories" jsonb,
	CONSTRAINT "categorization_view_mailbox_id_version_pk" PRIMARY KEY("mailbox_id","version")
);
--> statement-breakpoint
ALTER TABLE "categorization_view" ADD CONSTRAINT "categorization_view_mailbox_id_categorization_mailbox_mailbox_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."categorization_mailbox"("mailbox_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "categorization_view" ("mailbox_id", "version")
SELECT "mailbox_id", 1 FROM "categorization_mailbox";
--> statement-breakpoint
INSERT INTO "categorization_view" ("mailbox_id", "version", "prompt", "categories")
SELECT "mailbox_id", "version", "prompt", "categories" FROM "categorization_mailbox" WHERE "version" > 1;
