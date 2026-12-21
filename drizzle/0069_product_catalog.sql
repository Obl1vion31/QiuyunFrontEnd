CREATE TABLE "course_product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"code" text NOT NULL,
	"revision" integer DEFAULT 10 NOT NULL,
	CONSTRAINT "course_product_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "product_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"series" text NOT NULL,
	"format" text NOT NULL,
	"code" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "product_rule_series_format_unique" UNIQUE("series","format"),
	CONSTRAINT "product_rule_series_code_unique" UNIQUE("series","code")
);
--> statement-breakpoint
CREATE TABLE "product_version" (
	"product_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text,
	"summary" text NOT NULL,
	CONSTRAINT "product_version_product_id_revision_pk" PRIMARY KEY("product_id","revision")
);
--> statement-breakpoint
CREATE TABLE "product_year" (
	"year" integer PRIMARY KEY NOT NULL,
	CONSTRAINT "product_year_range" CHECK ("product_year"."year" between 1000 and 9999)
);
--> statement-breakpoint
ALTER TABLE "course_product" ADD CONSTRAINT "course_product_year_product_year_year_fk" FOREIGN KEY ("year") REFERENCES "public"."product_year"("year") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_version" ADD CONSTRAINT "product_version_product_id_course_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."course_product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_version" ADD CONSTRAINT "product_version_actor_auth_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- 只初始化编号选项和确认的 2027 年首门产品。
INSERT INTO product_rule(series,format,code)
SELECT series,format,code FROM (VALUES ('STEP'),('TMUA'),('ESAT')) s(series)
CROSS JOIN (VALUES ('一对一','1V1'),('普通大班','1VN-REGULAR'),('冲刺大班','1VN-SPRINT'),('小班','1VN-SMALL')) f(format,code)
UNION ALL SELECT '牛剑数学面试课','多对一班','NV1';
--> statement-breakpoint
INSERT INTO product_year VALUES (2027);
--> statement-breakpoint
WITH seed AS (
  INSERT INTO course_product(year,code) VALUES (2027,'P-MATH-STEP-1V1-2027') RETURNING id,revision
)
INSERT INTO product_version(product_id, revision, snapshot, summary)
SELECT seed.id, seed.revision, jsonb_build_object(
  'ruleId',r.id,'series',r.series,'format',r.format,'stem','P-MATH-STEP-1V1',
  'manual',false,'status','草稿','alias','','owners','[]'::jsonb
), '首次建档' FROM seed, product_rule r WHERE r.series='STEP' AND r.code='1V1';
