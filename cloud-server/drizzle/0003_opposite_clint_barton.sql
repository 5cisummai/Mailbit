CREATE TABLE "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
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
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;