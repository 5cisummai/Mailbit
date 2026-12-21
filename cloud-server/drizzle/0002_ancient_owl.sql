CREATE TABLE "mail_rule" (
	"id" text PRIMARY KEY NOT NULL,
	"mailbox_id" text NOT NULL,
	"config" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_rule_run" (
	"rule_id" text NOT NULL,
	"message_id" text NOT NULL,
	"email" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	CONSTRAINT "mail_rule_run_rule_id_message_id_pk" PRIMARY KEY("rule_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "mail_rule" ADD CONSTRAINT "mail_rule_mailbox_id_account_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_rule_run" ADD CONSTRAINT "mail_rule_run_rule_id_mail_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."mail_rule"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_rule_mailbox_idx" ON "mail_rule" USING btree ("mailbox_id");--> statement-breakpoint
CREATE INDEX "mail_rule_run_queue_idx" ON "mail_rule_run" USING btree ("status","created_at");