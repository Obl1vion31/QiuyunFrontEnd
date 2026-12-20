export const interviewCourse = '牛剑数学面试课';
export const legacyInterviewCourse = '面试课';

// 只在学科、帖子分类和咨询方向上使用。标题、正文和已封存的原件保持原样。
export function courseName(name: string): string;
export function courseName(name: string | null): string | null;
export function courseName(name: string | undefined): string | undefined;
export function courseName(name: string | null | undefined): string | null | undefined;
export function courseName(name: string | null | undefined) {
  return name === legacyInterviewCourse ? interviewCourse : name;
}

export function namedCourse<T extends { name: string }>(item: T): T {
  return item.name === legacyInterviewCourse ? { ...item, name: interviewCourse } : item;
}
