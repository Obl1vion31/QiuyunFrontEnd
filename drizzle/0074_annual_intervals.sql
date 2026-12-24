ALTER TABLE "operations_annual_plan" ADD COLUMN "promotion_kind" text;--> statement-breakpoint
ALTER TABLE "operations_annual_plan" ADD COLUMN "product_targets" jsonb;--> statement-breakpoint
ALTER TABLE "operations_annual_plan_block" ADD COLUMN "timing" jsonb;--> statement-breakpoint
-- 仅停用 2027 年原样复制且尚未用于占位的推广行。保留原时间、链接与版本，可重新启用。
WITH disabled AS (
 UPDATE operations_annual_plan p
 SET is_active=false,current_version_number=1,updated_at=now()
 FROM operations_annual_plan_version v
 WHERE v.plan_id=p.id AND v.version_number=0 AND v.change_summary='复制自 2026 年'
 AND p.year=2027 AND p.is_active AND p.current_version_number=0
 AND p.subject_id IN ('step','tmua','interview')
 AND p.category_id IN ('small-class-or-tutoring','large-class','intensive-course','mock-exam','interview-course','promotional-handout')
 AND NOT EXISTS (SELECT 1 FROM operations_schedule_booking b WHERE b.annual_plan_id=p.id)
 RETURNING p.id,v.snapshot
)
INSERT INTO operations_annual_plan_version(plan_id,version_number,snapshot,change_summary,diff_summary,changed_by_label)
SELECT id,1,jsonb_set(snapshot,'{row,isActive}','false'::jsonb),'停用从上一年复制的推广规划','["停用规划行"]'::jsonb,'系统迁移' FROM disabled;
