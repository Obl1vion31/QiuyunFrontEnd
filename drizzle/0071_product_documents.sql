CREATE TABLE "product_draft" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"document" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text
);
--> statement-breakpoint
ALTER TABLE "course_product" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "course_product" ADD COLUMN "source_document" jsonb;--> statement-breakpoint
ALTER TABLE "product_version" ADD COLUMN "body" jsonb;--> statement-breakpoint
ALTER TABLE "product_draft" ADD CONSTRAINT "product_draft_product_id_course_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."course_product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_draft" ADD CONSTRAINT "product_draft_actor_auth_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- 保留已有档案和自定义编号，只调整系统预置选项。
UPDATE product_code_option SET name='冲刺班', revision=revision+1 WHERE scope='format' AND name='冲刺大班' AND code='1VN-SPRINT';
--> statement-breakpoint
UPDATE product_code_option SET name='多对一',revision=revision+1 WHERE scope='format' AND name='多对一班' AND code='NV1';
--> statement-breakpoint
INSERT INTO product_code_option(scope,name,code) VALUES ('format','寒假班','1VN-WINTER'),('format','暑假班','1VN-SUMMER') ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM product_code_option o WHERE scope='format' AND name='普通大班' AND code='1VN-REGULAR'
AND NOT EXISTS (SELECT 1 FROM product_version v WHERE v.snapshot->>'ruleId'=o.id::text);
