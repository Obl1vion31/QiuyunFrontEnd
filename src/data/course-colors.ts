import { courseName, interviewCourse } from './course-names';

// 已确认的课程按名称取色，目录排序和数据库生成的 ID 不参与跨页匹配。
// 其他学科沿用总周期规划原有的顺序配色。
const courseTones = new Map([
  ['TMUA', 1],
  ['STEP', 2],
  [interviewCourse, 3],
]);

export function courseTone(name: string, fallback: number) {
  return courseTones.get(courseName(name.trim().toUpperCase())) ?? fallback;
}
