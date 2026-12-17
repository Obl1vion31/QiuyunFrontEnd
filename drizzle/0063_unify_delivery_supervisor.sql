-- 只移除 0062 写入且未使用的重复岗位，任职或人工改动需单独核对。
DO $$
BEGIN
  IF EXISTS (SELECT FROM organization_person WHERE jobs ? 'deliveryLead') THEN
    RAISE EXCEPTION '重复岗位已有任职，请单独核对，不能自动提升权限';
  END IF;
  DELETE FROM organization_position WHERE key = 'deliveryLead'
    AND responsibilities = '统筹教学和教务执行，协调开班进度、资源冲突和课程交付异常。' AND collaboration = '接受中端主管安排，协调数学组长和教务落实教学与开班计划。'
    AND deliverables = '中端交付计划及异常协调结果。' AND "references" = '[]'::jsonb;
END $$;
--> statement-breakpoint
UPDATE organization_position SET responsibilities = '统筹中端目标、教学和教务执行，协调开班进度、资源冲突及课程交付异常。'
WHERE key = 'deliveryAdmin' AND responsibilities = '制定中端目标和资源安排，负责重大事项决策与跨部门协调。';
--> statement-breakpoint
UPDATE organization_position SET collaboration = '直接安排数学组长和教务的工作，确认教学及开班计划，协调跨部门资源。'
WHERE key = 'deliveryAdmin' AND collaboration = '向中端组长明确交付要求，协调跨部门资源。';
--> statement-breakpoint
UPDATE organization_position SET collaboration = '向终端主管反馈教学进度，向教研组长分配研发目标，安排教师授课。'
WHERE key = 'mathLead' AND collaboration = '向中端组长反馈教学进度，向教研组长分配研发目标，安排教师授课。';
--> statement-breakpoint
UPDATE organization_position SET collaboration = '接受终端主管的工作安排，与数学组长确认授课师资及课程时间，安排助教和班主任落实开班工作。'
WHERE key = 'academicAffairs' AND collaboration = '接受中端组长的工作安排，与数学组长确认授课师资及课程时间，安排助教和班主任落实开班工作。';
--> statement-breakpoint
ALTER TABLE "organization_position" DROP CONSTRAINT "organization_position_key_check";--> statement-breakpoint
ALTER TABLE "organization_position" ADD CONSTRAINT "organization_position_key_check" CHECK ("organization_position"."key" IN ('supervisor','media','design','touchpoint','salesAdmin','firstSales','secondSales','deliveryAdmin','academicAffairs','mathLead','researchLead','research','teacher','assistant','classAdvisor'));