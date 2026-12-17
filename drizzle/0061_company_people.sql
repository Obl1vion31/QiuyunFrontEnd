CREATE TABLE "organization_person" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"jobs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"grade" text,
	"notes" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"legacy_sales" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "organization_person_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "organization_grade_check" CHECK ("organization_person"."grade" IN ('基础教师','特级教师'))
);
--> statement-breakpoint
ALTER TABLE "organization_position" DROP CONSTRAINT "organization_position_key_check";--> statement-breakpoint
ALTER TABLE "organization_person" ADD CONSTRAINT "organization_person_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_position" ADD CONSTRAINT "organization_position_key_check" CHECK ("organization_position"."key" IN ('supervisor','media','design','touchpoint','salesAdmin','firstSales','secondSales','deliveryAdmin','mathLead','researchLead','research','teacher','assistant','classAdvisor'));
--> statement-breakpoint
INSERT INTO organization_person (user_id, name, jobs, legacy_sales)
SELECT u.id, u.name, COALESCE(jsonb_agg(a.position_key ORDER BY a.position_key) FILTER (WHERE a.position_key IS NOT NULL), '[]'::jsonb), u.role = 'admin'
FROM auth_user u LEFT JOIN organization_assignment a ON a.user_id = u.id
GROUP BY u.id;
--> statement-breakpoint
UPDATE organization_position SET collaboration = replace(collaboration,'向主管反馈','向前端管理员反馈'),
 responsibilities = replace(responsibilities,'组织帖子调整。','负责即时帖的核实、排期和发布。') WHERE key='media';
--> statement-breakpoint
INSERT INTO organization_position (key, responsibilities, deliverables, collaboration) VALUES
('salesAdmin','统筹销售部的客户接待、分配和成交跟进，维护本部门工作台。','销售安排、交接标准和复盘结论。','与前端核对获客来源，与中端协调报名交接和续费。'),
('firstSales','接待微信咨询，发放资料，完成基础答疑并识别课程需求。','需求记录、来源及有效交接。','承接用户触点运营的客户，有课程需求时转交二级销售。'),
('secondSales','推荐课程、制定报价、跟进成交，处理新增产品复购和特殊报价。','成交方案、实付信息和交付约定。','接收一级销售的需求，成交后交给班主任核对。'),
('deliveryAdmin','统筹中端的教学、教研和教务协作，维护本部门工作台。','交付安排、资源协调和异常处理结果。','协调数学组长、教研组长和班主任，与销售部确认交付。'),
('mathLead','制定教学与产品方向，决定模考安排和讲义迭代策略，管理教师、绩效和经营分析。','教学策略、师资计划和经营分析。','向教研组长明确目标，与班主任核对实际交付。'),
('researchLead','组织命题、讲义研发和产品迭代，负责内容审校与质量把关。','定稿试题、讲义和验收记录。','落实数学组长的产品方向，组织教研成员协作。'),
('research','参与出题、审题、讲义编写与修订。','试题、解析、讲义和修订意见。','按教研组长安排交付并复核。'),
('teacher','按课程安排授课，反馈学生学习情况。','授课记录和教学反馈。','配合数学组长和班主任，使用师生教学系统。'),
('assistant','协助备课、答疑和教学服务。','教学辅助材料和问题记录。','配合教师、班主任跟进学生问题。'),
('classAdvisor','核实报名、缴费和收款，跟进课时、学生服务和原产品续费。','收款登记、课时与续费记录。','承接二级销售交接，新增产品或需重新报价时转回二级销售。');
