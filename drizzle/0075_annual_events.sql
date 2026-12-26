CREATE TABLE "operations_exam_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" text NOT NULL,
	"cycle" integer NOT NULL,
	"title" text NOT NULL,
	"starts" date,
	"ends" date,
	"estimated" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "exam_event_cycle" CHECK ("operations_exam_event"."cycle" between 2000 and 9999),
	CONSTRAINT "exam_event_dates" CHECK (("operations_exam_event"."starts" is null and "operations_exam_event"."ends" is null) or ("operations_exam_event"."starts" is not null and "operations_exam_event"."ends" is not null and "operations_exam_event"."ends" >= "operations_exam_event"."starts"))
);
--> statement-breakpoint
CREATE TABLE "operations_exam_link" (
	"event_id" uuid NOT NULL,
	"block_id" uuid NOT NULL,
	CONSTRAINT "operations_exam_link_event_id_block_id_pk" PRIMARY KEY("event_id","block_id")
);
--> statement-breakpoint
ALTER TABLE "operations_exam_event" ADD CONSTRAINT "operations_exam_event_subject_id_operations_subject_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."operations_subject"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_exam_link" ADD CONSTRAINT "operations_exam_link_event_id_operations_exam_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."operations_exam_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_exam_link" ADD CONSTRAINT "operations_exam_link_block_id_operations_annual_plan_block_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."operations_annual_plan_block"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_link_block_idx" ON "operations_exam_link" USING btree ("block_id");
--> statement-breakpoint
-- 官方已公布日程，原文未注明首次公布日期。帖子由运营人员自行关联。
INSERT INTO operations_exam_event (subject_id,cycle,title,starts,ends,source)
SELECT s.id,2027,v.title,v.day::date,v.day::date,'https://www.ocr.org.uk/students/step-mathematics/key-dates-and-fees/'
FROM operations_subject s CROSS JOIN (VALUES
  ('考试安排公布',NULL::text),('开放报名','2027-03-01'),('截止报名','2027-05-04'),
  ('STEP 2 考试','2027-06-14'),('STEP 3 考试','2027-06-21'),('正式出分','2027-08-12')
) AS v(title,day) WHERE s.id='step';
