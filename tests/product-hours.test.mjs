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
