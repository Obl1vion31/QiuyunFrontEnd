import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePerformance, nonPromotionGrade, promotionGrade, sourceObservation, type NonPromotionObservation, type PromotionObservation} from '../src/db/performance-calculation';
import {delayIntervals, performanceMonth} from '../src/db/performance-source';
import type {PerformanceRow} from '../src/db/performance-types';

const month = '2026-11';
function row(id: string, kind: PerformanceRow['kind'], amount: number, rate: number | null = null): PerformanceRow {
  return {id, scheduleId: id, kind, title: '隔离样本', date: month + '-02', group: '', metric: '',
    observed: null, benchmark: null, proposedRate: rate, finalRate: rate, amount, status: 'ready', note: '', sources: []};
}

test('按篇计 200 元，排期重复只计一次，试算金额以分为单位且不低于零', () => {
  assert.equal(calculatePerformance([]).total, 7000);
  const delay = row('one', 'delay', 200);
  assert.equal(calculatePerformance([delay, delay]).total, 6800);
  assert.equal(calculatePerformance(Array.from({length: 20}, (_, n) => row(String(n), 'delay', 200))).total, 3000);
  assert.equal(calculatePerformance(Array.from({length: 36}, (_, n) => row(String(n), 'delay', 200))).total, 0);
  assert.equal(calculatePerformance([delay, row('budget', 'budget', 25.38)]).total, 6774.62);
  assert.equal(calculatePerformance([], true).total, 0);
});

test('推广和非推广全部档位边界', () => {
  assert.equal(promotionGrade(520, 400), 0.6);
  assert.equal(promotionGrade(519.99, 400), 0.8);
  assert.equal(promotionGrade(440, 400), 1);
  assert.equal(promotionGrade(320.01, 400), 1);
  assert.equal(promotionGrade(320, 400), 1.2);
  assert.equal(promotionGrade(240, 300), 1.2);
  assert.equal(promotionGrade(280, 400), 1.5);
  assert.equal(nonPromotionGrade(-0.1001), 0.9);
  assert.equal(nonPromotionGrade(-0.1), 1);
  assert.equal(nonPromotionGrade(0.1), 1.05);
  assert.equal(nonPromotionGrade(0.2), 1.1);
});

const promoted: PromotionObservation = {
  kind: 'promotion', stage: 'testing', id: 'posting', contentId: 'work', scheduleId: 'post',
  title: '推广样本', date: '2026-11-03', group: '学科 · 讲义', cohort: 'subject:handout:',
  window: 'testing:14', recordedAt: '2026-11-04T01:00:00Z', leads: 4, spendFen: 128000,
};

test('历史按同阶段及天数筛选，调档留存样本，剔除后全类无样本按 1.0', () => {
  const peer = {...promoted, id: 'peer', contentId: 'prior', date: '2026-10-12', leads: 1, spendFen: 40000};
  const wrongLength = {...peer, id: 'short', window: 'testing:7', spendFen: 20000};
  const otherCategory = {...peer, id: 'other', cohort: 'subject:example:', group: '学科 · 案例', spendFen: 50000};
  const history = [peer, wrongLength, otherCategory];
  const graded = sourceObservation(promoted, history, {note: '留资目标原记录', leadTarget: 4});
  assert.equal(graded.benchmark, 400);
  assert.equal(graded.finalRate, 1.2);
  const adjusted = sourceObservation(promoted, history, {note: '复核后采用达标档', leadTarget: 4, rate: 1});
  assert.deepEqual(adjusted.change, {before: 1.2, after: 1});
  const reclassified = sourceObservation(promoted, history, {note: '分类对照', leadTarget: 4, group: otherCategory.group});
  assert.equal(reclassified.benchmark, 500);
  assert.equal(reclassified.finalRate, 1.5);
  const excluded = sourceObservation(promoted, history, {note: '历史用途不同', excludedSourceIds: ['peer']});
  assert.equal(excluded.status, 'excluded');
  assert.equal(excluded.sources[0].excluded, true);
  assert.equal(calculatePerformance([excluded]).promotionRate, 1);
  assert.equal(calculatePerformance([excluded, graded]).promotionRate, 1.2);
});

test('有效留资目标限制加档，及时停投的空跑不参与平均', () => {
  const peer = {...promoted, id: 'peer', contentId: 'prior', leads: 1, spendFen: 40000};
  assert.equal(sourceObservation(promoted, [peer], {note: '目标未达', leadTarget: 5, rate: 1.5}).finalRate, 1);
  const empty = {...promoted, emptyRun: true, leads: 0};
  const result = sourceObservation(empty, [peer], {note: '按时停投证据', emptyRun: true});
  assert.equal(result.status, 'excluded');
  assert.equal(result.finalRate, null);
});

test('普通非推广使用双指标，讲义查看阅读率', () => {
  const observed: NonPromotionObservation = {
    ...promoted, kind: 'non_promotion', click: 12, reading: 24, handout: false,
    window: 'standard:7',
  };
  const peer = {...observed, id: 'earlier', contentId: 'old', click: 10, reading: 20};
  assert.equal(sourceObservation(observed, [peer]).finalRate, 1.1);
  assert.equal(sourceObservation({...observed, click: null}, [peer]).status, 'pending');
  assert.equal(sourceObservation({...observed, handout: true, click: null}, [peer]).finalRate, 1.1);
  const uneven = sourceObservation({...observed, click: 15, reading: 20}, [peer]);
  assert.equal(uneven.observed, 18);
  assert.equal(uneven.benchmark, 16);
  assert.equal(uneven.finalRate, 1.05);
});

test('上海时区满两小时才进入延期，改期保留首次成立月份', () => {
  const date = (key: string) => new Date(key + '+08:00');
  const post = {
    plannedPublishAt: date('2026-12-03T11:00:00'), planEffectiveAt: date('2026-12-01T12:00:00'),
    cancelledAt: null, actualPublishAt: date('2026-12-04T13:00:00'), planRevision: 1,
  };
  const history = [{
    revision: 0, effectiveAt: null, plannedPublishAt: date('2026-11-30T21:59:00'), endedAt: date('2026-12-01T12:00:00'),
  }];
  const now = date('2026-12-05T00:00:00');
  const intervals = delayIntervals(post, history, now);
  assert.equal(intervals.length, 2);
  assert.equal(performanceMonth(intervals[0].first), '2026-11');
  assert.equal(performanceMonth(intervals[1].first), '2026-12');
  const earlyChange = {...history[0], endedAt: date('2026-11-30T23:58:00')};
  assert.equal(performanceMonth(delayIntervals(post, [earlyChange], now)[0].first), '2026-12');
  const exact = {...post, actualPublishAt: date('2026-12-03T13:00:00')};
  assert.equal(delayIntervals(exact, [], now).length, 1);
  const tooEarly = {...post, actualPublishAt: date('2026-12-03T12:59:59')};
  assert.equal(delayIntervals(tooEarly, [], now).length, 0);
});
