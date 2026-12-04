ALTER TABLE "categorization_mailbox" ADD COLUMN "generation" text;
--> statement-breakpoint
UPDATE "categorization_mailbox" SET "generation" = 'legacy-enabled';