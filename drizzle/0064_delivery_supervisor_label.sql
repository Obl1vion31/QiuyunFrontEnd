-- 只更正 0063 写入的两条默认协作说明，人工调整和历史快照原样保留。
UPDATE organization_position
SET collaboration = replace(collaboration, '终端主管', '中端主管')
WHERE (key = 'mathLead' AND collaboration = '向终端主管反馈教学进度，向教研组长分配研发目标，安排教师授课。')
   OR (key = 'academicAffairs' AND collaboration = '接受终端主管的工作安排，与数学组长确认授课师资及课程时间，安排助教和班主任落实开班工作。');
