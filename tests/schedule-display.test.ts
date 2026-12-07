import assert from 'node:assert/strict';
import test from 'node:test';
import {compareScheduleDisplay, scheduleDisplayAt, scheduleDisplayDateTime, scheduleDisplayMonth} from '../src/scripts/schedule-display';
import {completionStatus} from '../src/db/schedule-rules.mjs';

test('实发跨月归位，原应发与延期判断保持', () => {
  const row = {
    plannedPublishAt: new Date('2026-11-30T10:00:00+08:00'),
    actualPublishAt: new Date('2026-12-02T15:30:00+08:00'),
  };
  assert.equal(scheduleDisplayAt(row), row.actualPublishAt);
  assert.equal(scheduleDisplayMonth(row), '2026-12');
  assert.equal(scheduleDisplayDateTime(row), '2026-12-02 15:30');
  assert.equal(row.plannedPublishAt.toISOString(), '2026-11-30T02:00:00.000Z');
  assert.equal(completionStatus(row.plannedPublishAt, row.actualPublishAt), 'delayed');
});

test('未发继续按应发，已登记的未来实发也沿用登记事实', () => {
  const pending = {plannedPublishAt: '2026-12-08T10:00', actualPublishAt: ''};
  assert.equal(scheduleDisplayAt(pending), pending.plannedPublishAt);
  assert.equal(scheduleDisplayMonth(pending), '2026-12');
  assert.equal(scheduleDisplayAt({...pending, actualPublishAt: null}), pending.plannedPublishAt);
  const future = {...pending, actualPublishAt: '2027-01-02T08:00'};
  assert.equal(scheduleDisplayMonth(future), '2027-01');
});

test('同日卡片和跨日台账共用实发优先顺序，不按旧应发穿插', () => {
  const rows = [
    {id: 'later-published', plannedPublishAt: '2026-11-20T10:00', actualPublishAt: '2026-12-02T16:00'},
    {id: 'pending', plannedPublishAt: '2026-12-02T11:00', actualPublishAt: ''},
    {id: 'earlier-published', plannedPublishAt: '2026-11-30T18:00', actualPublishAt: '2026-12-02T09:00'},
    {id: 'previous-day', plannedPublishAt: '2026-12-02T14:00', actualPublishAt: '2026-12-01T23:00'},
  ];
  const sorted = [...rows].sort(compareScheduleDisplay);
  assert.deepEqual(sorted.map(row => row.id), ['previous-day', 'earlier-published', 'pending', 'later-published']);
  assert.equal(rows[0].id, 'later-published');
  assert.equal(rows[0].plannedPublishAt, '2026-11-20T10:00');
});

test('显示月份按北京时间，客户端拆分控件值不受浏览器本地时区影响', () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(scheduleDisplayMonth({plannedPublishAt: '2026-11-30T15:00:00Z', actualPublishAt: '2026-11-30T17:10:00Z'}), '2026-12');
    assert.equal(scheduleDisplayDateTime({plannedPublishAt: '2026-11-30T10:00', actualPublishAt: '2026-12-01T00:10'}), '2026-12-01 00:10');
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('更正实发后重新归位，不把显示时间写回应发', () => {
  const row = {plannedPublishAt: '2026-11-30T10:00', actualPublishAt: '2026-12-02T09:00'};
  assert.equal(scheduleDisplayMonth(row), '2026-12');
  row.actualPublishAt = '2026-11-30T18:00';
  assert.equal(scheduleDisplayMonth(row), '2026-11');
  assert.equal(scheduleDisplayDateTime(row), '2026-11-30 18:00');
  assert.equal(row.plannedPublishAt, '2026-11-30T10:00');
});
