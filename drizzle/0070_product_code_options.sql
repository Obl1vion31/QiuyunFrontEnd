CREATE TABLE "product_code_option" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "product_code_option_scope_name_unique" UNIQUE("scope","name"),
	CONSTRAINT "product_code_option_scope_code_unique" UNIQUE("scope","code"),
	CONSTRAINT "product_code_scope" CHECK ("product_code_option"."scope" in ('series', 'format'))
);
--> statement-breakpoint
-- 保留原编号表和已存档案。相同班型合并为一个选项，有冲突时由唯一约束阻止迁移。
INSERT INTO product_code_option (scope,name,code)
VALUES ('series','STEP','STEP'), ('series','TMUA','TMUA'), ('series','ESAT','ESAT'),
       ('series','牛剑数学面试课','INTERVIEW');
--> statement-breakpoint
INSERT INTO product_code_option (id,scope,name,code)
SELECT DISTINCT ON (format,code) id,'format',format,code
FROM product_rule ORDER BY format,code,(series='STEP') DESC,series;
