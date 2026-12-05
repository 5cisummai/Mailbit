CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "mail_embedding_chunk" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"position" integer NOT NULL,
	"embedding" halfvec(512) NOT NULL,
	CONSTRAINT "mail_embedding_chunk_mailbox_id_message_id_position_pk" PRIMARY KEY("mailbox_id","message_id","position")
);
--> statement-breakpoint
CREATE TABLE "mail_embedding_job" (
	"mailbox_id" text NOT NULL,
	"message_id" text NOT NULL,
	"generation" text NOT NULL,
	"incoming" boolean NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"finished" boolean DEFAULT false NOT NULL,
	"lease" text,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_embedding_job_mailbox_id_message_id_pk" PRIMARY KEY("mailbox_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "semantic_search_generation" text;--> statement-breakpoint
ALTER TABLE "mail_embedding_chunk" ADD CONSTRAINT "mail_embedding_chunk_mailbox_id_message_id_mail_embedding_job_mailbox_id_message_id_fk" FOREIGN KEY ("mailbox_id","message_id") REFERENCES "public"."mail_embedding_job"("mailbox_id","message_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_embedding_job" ADD CONSTRAINT "mail_embedding_job_mailbox_id_account_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_embedding_job_pending_idx" ON "mail_embedding_job" USING btree ("finished","incoming","available_at");