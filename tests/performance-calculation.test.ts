import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePerformance, nonPromotionGrade, promotionGrade, sourceObservation, type NonPromotionObservation, type PromotionObservation} from '../src/db/performance-calculation';
import {performanceDelayClock} from '../src/db/performance-delay';
import {performanceGradeRanges, performanceRangeGrade} from '../src/db/performance-grade-rules';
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

test('分档图用同一套规则生成实际数值区间与边界', () => {
  const promotion = performanceGradeRanges('promotion', 500);
  const neutral = {rate: 1, min: 400, max: 550, minInclusive: false, maxInclusive: true};
  assert.deepEqual(promotion.find(range => range.rate === 1), neutral);
  assert.deepEqual(promotion.map(range => range.max), [350, 400, 550, 650, null]);
  assert.equal(performanceRangeGrade('promotion', 450, 500), 1);
  for (const [cost, expected] of [[350, 1.5], [400, 1.2], [550, 1], [650, 0.6]]) {
    assert.equal(performanceRangeGrade('promotion', cost, 500), expected);
  }
  assert.deepEqual(performanceGradeRanges('non_promotion', 40).map(range => range.max), [36, 44, 48, null]);
  assert.deepEqual(performanceGradeRanges('promotion', 0), []);
  assert.equal(performanceRangeGrade('non_promotion', 36, 40), 1);
  assert.equal(performanceRangeGrade('non_promotion', 44, 40), 1.05);
  assert.equal(performanceRangeGrade('non_promotion', 48, 40), 1.1);
  assert.equal(promotionGrade(400.0000001, 500), 1.2);
  assert.equal(nonPromotionGrade(0.0999999999), 1.05);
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
  assert.equal(excluded.exclusionReason, 'history_excluded');
  assert.equal(excluded.sources[0].excluded, true);
  const ungraded = sourceObservation(promoted, []);
  assert.equal(ungraded.exclusionReason, 'no_baseline');
  assert.deepEqual(ungraded.promotionFacts, {spend: 1280, leads: 4});
  assert.equal(ungraded.promotionCanSetLeadTarget, undefined);
  assert.equal(sourceObservation(promoted, [], {note: '人工复核后排除本篇', excluded: true}).exclusionReason, 'manual');
  assert.equal(calculatePerformance([excluded]).promotionRate, 1);
  assert.equal(calculatePerformance([excluded, graded]).promotionRate, 1.2);
});

test('有效留资目标限制加档，及时停投的空跑不参与平均', () => {
  const peer = {...promoted, id: 'peer', contentId: 'prior', leads: 1, spendFen: 40000};
  assert.equal(sourceObservation(promoted, [peer], {note: '目标未达', leadTarget: 5, rate: 1.5}).finalRate, 1);
  const noTarget = sourceObservation(promoted, [peer]);
  assert.equal(noTarget.finalRate, 1);
  assert.equal(noTarget.promotionCanSetLeadTarget, true);
  const empty = {...promoted, emptyRun: true, leads: 0};
  const result = sourceObservation(empty, [peer], {note: '按时停投证据', emptyRun: true});
  assert.equal(result.status, 'excluded');
  assert.equal(result.finalRate, null);
});

test('普通非推广使用双指标，讲义查看阅读率', () => {
  const observed: NonPromotionObservation = {
    ...promoted, kind: 'non_promotion', click: 12, exposureCount: 100, readCount: 12, reading: 24, handout: false,
    window: 'standard:7',
  };
  const peer = {...observed, id: 'earlier', contentId: 'old', click: 10, readCount: 10, reading: 20};
  assert.equal(sourceObservation(observed, [peer]).finalRate, 1.1);
  assert.equal(sourceObservation({...observed, reading: null}, [peer]).status, 'pending');
  assert.equal(sourceObservation({...observed, handout: true, click: null}, [peer]).finalRate, 1.1);
  const uneven = sourceObservation({...observed, readCount: 15, reading: 20}, [peer]);
  assert.equal(uneven.observed, 18);
  assert.equal(uneven.benchmark, 16);
  assert.equal(uneven.finalRate, 1.05);
});

test('非推广历史以总量汇总比例，率值旧记录排除，试运行自动采用月初内的同节点', () => {
  const current: NonPromotionObservation = {
    ...promoted, kind: 'non_promotion', date: '2026-11-10', checkpoint: 'day_7', window: 'standard:7',
    exposureCount: 800, readCount: 160, click: 1, reading: 58, handout: false,
  };
  const base = {...current, date: '2026-10-23', recordedAt: '2026-10-26T00:00:00Z', window: 'standard:6'};
  const small = {...base, id: 'small', contentId: 'old1', exposureCount: 100, readCount: 10, reading: 40};
  const large = {...base, id: 'large', contentId: 'old2', exposureCount: 900, readCount: 180, reading: 60};
  const discarded = {...base, id: 'discarded', contentId: 'old3', exposureCount: null, readCount: null, reading: 98};
  const late = {...small, id: 'late', contentId: 'old4', recordedAt: '2026-11-01T01:00:00Z'};
  const wrongNode = {...large, id: 'other', contentId: 'old5', checkpoint: 'day_15' as const, window: 'standard:15'};
  const trial = {pool: [small, large, discarded, late, wrongNode], freezeBefore: '2026-10-31T16:00:00Z'};
  const click = sourceObservation(current, [], {note: '', metric: 'click'}, trial);
  assert.equal(click.observed, 20);
  assert.equal(click.benchmark, 19);
  assert.equal(click.sources.find(source => source.id === discarded.id)?.unavailable, 'missing_counts');
  assert.equal(click.sources.find(source => source.id === discarded.id)?.value, null);
  assert.match(click.note, /数据不全/);
  assert.equal(click.sources.find(source => source.id === late.id)?.unavailable, 'after_cutoff');
  assert.deepEqual(click.sources.filter(source => !source.unavailable).map(source => source.id), ['small', 'large']);
  const reading = sourceObservation(current, [], {note: '', metric: 'reading'}, trial);
  assert.equal(reading.benchmark, (10 * 40 + 180 * 60) / 190);
  assert.equal(sourceObservation(current, [], undefined, {...trial, pool: [discarded]}).exclusionReason, 'missing_history_counts');
  assert.equal(sourceObservation(discarded, [small]).exclusionReason, 'missing_counts');
  assert.equal(sourceObservation(current, [small, large]).benchmark, null);
  assert.equal(sourceObservation(current, [], {note: '旧版已人工核对', trialSourceIds: [late.id]}, trial).benchmark, 28);
});

test('生效排期加两小时，实际超过后按连续时间分档', () => {
  const date = (key: string) => new Date(key + '+08:00');
  const effective = date('2026-11-29T20:00:00');
  for (const [at,days] of [
    ['2026-11-29T22:00:00',0],['2026-11-29T22:01:00',1],
    ['2026-11-30T22:00:00',1],['2026-11-30T22:01:00',2],
    ['2026-12-03T10:00:00',4],
  ] as const) {
    assert.equal(performanceDelayClock(effective,date(at)).days,days);
  }
  assert.equal(performanceDelayClock(effective,date('2026-12-03T10:00:00')).lateMinutes,84*60);
});
