-- 编辑职责时仍会校验并保留原交付说明，只补齐新岗位的空值。
UPDATE organization_position AS p
SET deliverables = v.deliverables
FROM (VALUES
  ('hrDirector', '招聘需求、用人标准和录用审批结果。'),
  ('recruiter', '候选人筛选结果、面试安排和入职跟进记录。'),
  ('itDirector', '技术需求优先级、任务安排和验收结果。'),
  ('itDeveloper', '已实现的网站功能、测试结果和上线说明。'),
  ('itOperations', '运行检查、故障处理和备份恢复记录。')
) AS v(key, deliverables)
WHERE p.key = v.key AND p.deliverables = '';
