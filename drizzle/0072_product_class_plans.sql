ALTER TABLE "product_code_option" ADD COLUMN "has_classes" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "product_code_option" SET "has_classes" = true, "revision" = "revision" + 1
WHERE "scope" = 'format' AND "name" IN ('寒假班', '暑假班', '冲刺班');
