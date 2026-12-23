ALTER TABLE "course_product" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "course_product" ADD COLUMN "visibility" text DEFAULT '未上线' NOT NULL;