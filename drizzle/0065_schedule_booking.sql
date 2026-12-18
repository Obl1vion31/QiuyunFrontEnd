CREATE TABLE "operations_schedule_booking" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publish_on" date NOT NULL,
	"title" text NOT NULL,
	"subject_id" text NOT NULL,
	"category_id" text NOT NULL,
	"annual_plan_id" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"schedule_id" uuid,
	"cancelled_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history" jsonb NOT NULL,
	CONSTRAINT "operations_schedule_booking_schedule_id_unique" UNIQUE("schedule_id"),
	CONSTRAINT "schedule_booking_lifecycle" CHECK ("operations_schedule_booking"."cancelled_at" is null or "operations_schedule_booking"."schedule_id" is null)
);
--> statement-breakpoint
ALTER TABLE "operations_schedule_booking" ADD CONSTRAINT "operations_schedule_booking_annual_plan_id_operations_annual_plan_id_fk" FOREIGN KEY ("annual_plan_id") REFERENCES "public"."operations_annual_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_schedule_booking" ADD CONSTRAINT "operations_schedule_booking_schedule_id_operations_content_schedule_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."operations_content_schedule"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_schedule_booking" ADD CONSTRAINT "operations_schedule_booking_subject_id_category_id_operations_subject_category_subject_id_category_id_fk" FOREIGN KEY ("subject_id","category_id") REFERENCES "public"."operations_subject_category"("subject_id","category_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_booking_active_idx" ON "operations_schedule_booking" USING btree ("publish_on","subject_id","category_id","title") WHERE "operations_schedule_booking"."cancelled_at" is null;