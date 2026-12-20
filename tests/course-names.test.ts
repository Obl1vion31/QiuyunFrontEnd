import test from 'node:test';
import assert from 'node:assert/strict';
import { courseName, namedCourse, interviewCourse } from '../src/data/course-names';
import { courseTone } from '../src/data/course-colors';
import { directionsOf, subjects } from '../src/sales-trial/model';
import { groupMeetingNonPromotions } from '../src/db/meeting-card-rules';
import { subjects as courses, postCategories } from '../src/db/taxonomy';

test('分类改名保留身份、原文和规划颜色', () => {
  const row = { id: 'interview', name: '面试课', title: '面试课的真题' };
  assert.deepEqual(namedCourse(row), { ...row, name: '牛剑数学面试课' });
  assert.equal(row.name, '面试课');
  assert.equal(courseName(row.title), row.title);
  assert.equal(courses.find(r => r.id === row.id)?.name, interviewCourse);
  assert.equal(postCategories.find(r => r.id === 'interview-course')?.name, interviewCourse);
  for (const label of [row.name, interviewCourse]) assert.equal(courseTone(label, 4), 3);
});

test('合并新旧分类显示，保留历史顺序和封存记录', () => {
  const old = { subjectName: '面试课', categoryId: 'interview-course', categoryName: '面试课' };
  const recent = { ...old, categoryName: interviewCourse, subjectName: interviewCourse };
  const result = groupMeetingNonPromotions([{ ...old, categoryId: 'exam', categoryName: '真题' },old,recent], ['["interview-course","面试课"]']);
  assert.deepEqual(result.map(g => g.label), [interviewCourse, '真题']);
  assert.deepEqual(result[0].subjects, [interviewCourse]);
  assert.equal(result[0].rows.length, 2);
  assert.equal(old.categoryName, '面试课');
});

test('销售咨询方向兼容单选和多选旧记录，手填意向不变', () => {
  const old = { subject: '面试课', interest: '面试课的真题' };
  assert.equal(subjects.filter(s => s === interviewCourse).length, 1);
  assert.deepEqual(directionsOf(old), [{ ...old, need: undefined, subject: interviewCourse }]);
  assert.deepEqual(directionsOf({ ...old, directions: [old] }), [{ ...old, subject: interviewCourse }]);
  assert.equal(old.subject, '面试课');
});
