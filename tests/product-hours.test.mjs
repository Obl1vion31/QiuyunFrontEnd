import assert from 'node:assert/strict';
import test from 'node:test';
import { appendRun, effective, updateLinks } from '../src/components/products/batch.js';
import { emptyBody } from '../src/components/products/model.js';
import { hourChecks, publicationHoursIssue, validateBody } from '../src/components/products/validate.js';

function product(hours) {
  const doc = { info: {}, ...emptyBody() };
  Object.assign(doc.overview, { mode: '固定时长', fixed: hours });
  return doc;
}

test('未添加的课时组、课前安排均不参与核对，百分之一小时能准确合计', () => {
  const doc = product('0.3');
  Object.assign(doc.study, { preclass: true, trial: '试课 30 分钟' });
  assert.deepEqual(hourChecks(doc), []);
  doc.study.stages = [
    { id: 's1', cols: ['第一轮', '0.1'] },
    { id: 's2', cols: ['第二轮', '0.2'] },
  ];
  assert.equal(publicationHoursIssue(doc), '');
  assert.deepEqual(
    hourChecks(doc).map((v) => v.value),
    ['0.3 小时'],
  );
  doc.courses.units = [{ id: 'u', cols: ['正课', '0.3'], stageId: '' }];
  assert.equal(publicationHoursIssue(doc), '');
  doc.overview.fixed = '';
  assert.doesNotThrow(() => validateBody(doc));
  assert.match(publicationHoursIssue(doc), /预计总时长/);
});

test('区间总时长不核对合计，固定总时长允许先保存原区间、空白和零值', () => {
  const doc = product('60');
  doc.courses.units = [{ id: 'u', cols: ['作业讲评', ''], stageId: '' }];
  for (const hours of ['10–12', '10 至 12', '', '0']) {
    doc.courses.units[0].cols[1] = hours;
    doc.overview.mode = '区间';
    assert.deepEqual(hourChecks(doc), []);
    assert.equal(publicationHoursIssue(doc), '');
    doc.overview.mode = '固定时长';
    assert.doesNotThrow(() => validateBody(doc));
    assert.match(publicationHoursIssue(doc), /作业讲评/);
  }
});

test('逐班核对合班时长，取消合班后重新检查各班原来的课时', () => {
  let doc = product('3');
  doc.courses.units = [{ id: 'u', cols: ['正课', '2–5'], stageId: '' }];
  doc = appendRun(doc, { id: 'a', code: 'A', name: '甲班', num: '001' });
  doc = appendRun(doc, { id: 'b', code: 'B', name: '乙班', num: '002' }, 'a');
  doc.overview.byRun.a.mode = '区间';
  doc.courses = updateLinks(doc, [{ ids: ['a', 'b'], members: { a: 'u', b: 'u' }, hours: '3' }]);
  assert.equal(publicationHoursIssue(doc), '');
  assert.deepEqual(hourChecks(effective(doc, 'a')), []);
  doc.courses.links[0].hours = '2–3';
  assert.match(publicationHoursIssue(doc), /乙班.*正课.*固定时长/);
  doc.courses.links[0].hours = '3';
  doc.courses.links = [];
  assert.match(publicationHoursIssue(doc), /乙班.*正课.*固定时长/);
});

import { course, support, tally, pruneStages, sourceItems } from '../src/components/products/composition.js';

function withItems() {
  const doc = product('100');
  doc.overview.handouts = [
    { id: 'group', isGroup: true, cols: ['讲义', ''] },
    { id: 'material', cols: ['练习', 'group'] },
  ];
  doc.study.stages = [
    { id: 'a', cols: ['一', ''], books: ['material'] },
    { id: 'b', cols: ['二', ''], books: ['material'] },
  ];
  doc.courses.units = [
    course('正课', { a: '48', b: '0' }),
    course('作业讲评', { a: '24', b: '0' }),
    course('模考讲评', { a: '0', b: '28' }),
    support('模考', { a: '6', b: '8' }),
  ];
  return doc;
}
test('按阶段核对授课时长，同一份课件只列一次，赠送模考不影响课时', () => {
  const doc = withItems();
  const t = tally(doc);
  assert.deepEqual(t.stages, [
    [7200, 7200],
    [2800, 2800],
  ]);
  assert.deepEqual(t.hSum, [10000, 10000]);
  assert.deepEqual(t.marks[3].books, ['material']);
  const item = doc.courses.units[3];
  item.parts.b = '';
  assert.equal(publicationHoursIssue(doc), '');
  item.parts.b = '1.5';
  assert.throws(() => validateBody(doc));
});
test('删除最后一个适用阶段保留数量，其他项目保留仍存在的分配', () => {
  const doc = withItems();
  const item = Object.assign(doc.courses.units[0], { scope: 'some', picks: ['a'], parts: { a: '48' } });
  for (const r of doc.courses.units) pruneStages(r, new Set(['b']));
  assert.equal(item.scope, 'none');
  assert.equal(item.cols[1], '48');
  assert.deepEqual(doc.courses.units[3].parts, { b: '8' });
});
test('固定时长禁止用区间发布，区间课程保留两端时长', () => {
  const doc = withItems();
  doc.courses.units[0].parts.a = '40–48';
  assert.doesNotThrow(() => validateBody(doc));
  assert.ok(publicationHoursIssue(doc));
  doc.overview.mode = '区间';
  assert.deepEqual(tally(doc).stages[0], [6400, 7200]);
  assert.equal(publicationHoursIssue(doc), '');
});
test('只引用本产品自有项目，已引用的配套服务不再嵌套', () => {
  const doc = withItems();
  const items = sourceItems(doc, { run: '', pid: 'x', rev: 1 });
  assert.equal(items[3].quantity, '14');
  doc.courses.units[3].src = items[3].src;
  assert.equal(sourceItems(doc, { run: '', pid: 'y', rev: 1 }).length, 3);
});
