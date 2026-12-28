CREATE TABLE IF NOT EXISTS "hours_log_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"school_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"contractor_name" text NOT NULL,
	"contract_date" date NOT NULL,
	"hour_minutes" integer DEFAULT 60 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "hours_log_settings_school_id_unique" UNIQUE("school_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hours_log_settings" ADD CONSTRAINT "hours_log_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hours_log_settings" ADD CONSTRAINT "hours_log_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
