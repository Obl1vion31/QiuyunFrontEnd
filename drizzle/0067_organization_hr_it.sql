ALTER TABLE "organization_position" DROP CONSTRAINT "organization_position_key_check";--> statement-breakpoint
ALTER TABLE "organization_position" ADD CONSTRAINT "organization_position_key_check" CHECK ("organization_position"."key" IN ('supervisor','media','design','touchpoint','salesAdmin','firstSales','secondSales','deliveryAdmin','academicAffairs','mathLead','researchLead','research','teacher','assistant','classAdvisor','hrDirector','recruiter','itDirector','itDeveloper','itOperations'));
--> statement-breakpoint
INSERT INTO organization_position (key, responsibilities, deliverables, collaboration) VALUES
('hrDirector', '统筹人员规划，确定招聘需求和用人标准，负责录用审批。', '', '与用人部门核对岗位需求，向招聘专员明确筛选标准和招聘安排。'),
('recruiter', '发布招聘信息、筛选简历、安排面试，跟进录用通知和入职。', '', '向人事总监反馈招聘进度，与用人部门协调面试并汇总评价。'),
('itDirector', '统筹技术需求，确定开发优先级，协调资源并验收交付成果。', '', '与需求方确认目标和验收标准，向开发和运维安排任务，协调上线与故障处理。'),
('itDeveloper', '根据确认的需求建设网站、开发和修改功能，完成测试并交付。', '', '向 IT 总监反馈进度和风险，向运维说明上线步骤、影响范围和恢复办法。'),
('itOperations', '维护网站和服务器，检查运行状态，处理故障，执行数据备份与恢复。', '', '与开发核对发布安排，向 IT 总监反馈故障影响、处理进展和恢复结果。');
