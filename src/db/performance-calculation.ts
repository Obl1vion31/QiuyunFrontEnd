import {presetPromotionBudget} from './promotion-budget-rules';
import type {PerformanceDecision, PerformanceResult, PerformanceRow, PerformanceRules} from './performance-types';

export const baseFen = 400000;
export const promotionFen = 200000;
export const nonPromotionFen = 100000;
export const delayFen = 20000;
export const yuan = (fen: number) => fen / 100;
export const fen = (amount: number | string) => Math.round(Number(amount) * 100);
export const promotionRates = [0.6, 0.8, 1, 1.2, 1.5] as const;
export const nonPromotionRates = [0.9, 1, 1.05, 1.1] as const;
export const legacyPerformanceRules: PerformanceRules = {
  version: 1, priorFixedAmount: 7000, priorAgreementLabel: '现有每月固定 7,000 元的劳务约定',
  baseAmount: yuan(baseFen), promotionBase: yuan(promotionFen), nonPromotionBase: yuan(nonPromotionFen),
  perDelay: yuan(delayFen), promotionRates, nonPromotionRates,
};
const pureBudget = presetPromotionBudget('promotion_only');
const continuousBudget = presetPromotionBudget('promotion_then_continuous');
export const performanceRules: PerformanceRules = {
  ...legacyPerformanceRules, version: 3, requiresBudgetEntry: true,
  promotionBudgets: {
    pureTesting: yuan(pureBudget.testPlanFen!),
    continuousTesting: yuan(continuousBudget.testPlanFen!),
    continuousTotal: yuan(continuousBudget.totalCapFen!),
  },
};

interface Observation {
  id: string;
  scheduleId: string;
  contentId: string;
  title: string;
  date: string;
  group: string;
  cohort: string;
  window: string;
  from?: string;
  recordedAt: string;
  open?: number;
}

export interface PromotionObservation extends Observation {
  kind: 'promotion';
  stage: 'testing' | 'scaling';
  leads: number | null;
  spendFen: number | null;
  emptyRun?: boolean;
}

export interface NonPromotionObservation extends Observation {
  kind: 'non_promotion';
  click: number | null;
  reading: number | null;
  handout: boolean;
}

export type PerformanceObservation = PromotionObservation | NonPromotionObservation;
export type PerformanceBaseline = PerformanceObservation;

function closeTo(value: number, boundary: number) {
  return Math.abs(value - boundary) < 1e-9;
}

export function promotionGrade(actual: number, baseline: number) {
  const ratio = actual / baseline;
  if (ratio > 1.3 || closeTo(ratio, 1.3)) return 0.6;
  if (ratio > 1.1 && !closeTo(ratio, 1.1)) return 0.8;
  if (ratio < 0.7 || closeTo(ratio, 0.7)) return 1.5;
  if (ratio < 0.8 || closeTo(ratio, 0.8)) return 1.2;
  return 1;
}

export function nonPromotionGrade(improvement: number) {
  if (improvement < -0.1 && !closeTo(improvement, -0.1)) return 0.9;
  if (improvement > 0.2 || closeTo(improvement, 0.2)) return 1.1;
  if (improvement > 0.1 || closeTo(improvement, 0.1)) return 1.05;
  return 1;
}

function average(values: readonly number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function sourceObservation(row: PerformanceObservation, pool: PerformanceBaseline[], decision?: PerformanceDecision): PerformanceRow {
  const result: PerformanceRow = {
    id: row.id, scheduleId: row.scheduleId, title: row.title, kind: row.kind, date: row.date,
    group: decision?.group || row.group, metric: '', observed: null, benchmark: null, proposedRate: null,
    finalRate: null, amount: 0, status: 'pending', note: '', sources: [], decision,
  };
  const subject = row.cohort.split(':')[0];
  const layer = pool.filter(item => item.kind === row.kind && item.contentId !== row.contentId &&
    item.window === row.window && item.cohort.split(':')[0] === subject);
  const selected = decision?.group && decision.group !== row.group;
  const same = layer.filter(item => selected ? item.group === decision.group : item.cohort === row.cohort);
  result.comparisonGroups = [...new Set([row.group, ...layer.map(item => item.group)])].sort();
  const excluded = (id: string) => decision?.excludedSourceIds?.includes(id) === true;
  if (row.kind === 'promotion') {
    result.metric = '实际留资成本（元/人）';
    if (row.leads !== null && row.spendFen !== null) {
      result.observed = row.leads > 0 ? yuan(row.spendFen) / row.leads : null;
      result.note = '实际消耗 ' + yuan(row.spendFen).toFixed(2) + ' 元 · 留资 ' + row.leads + ' 人' +
        (row.open === undefined ? '' : ' · 开口 ' + row.open + ' 人');
    }
    const candidates = same.filter((item): item is PromotionObservation => item.kind === 'promotion' &&
      item.leads !== null && item.leads > 0 && item.spendFen !== null && item.spendFen > 0 && !item.emptyRun);
    const peers = candidates.filter(item => !excluded(item.id));
    const spend = peers.reduce((sum, item) => sum + item.spendFen!, 0);
    const leads = peers.reduce((sum, item) => sum + item.leads!, 0);
    result.benchmark = leads ? yuan(spend) / leads : null;
    result.sources = candidates.map(item => ({id: item.id, label: item.title + ' · ' + item.date, value: yuan(item.spendFen!) / item.leads!, excluded: excluded(item.id)}));
    result.emptyRunEligible = row.emptyRun === true;
    if (result.emptyRunEligible && decision?.emptyRun === true) {
      result.status = 'excluded';
      result.note = '已核对及时停投的空跑';
      return result;
    }
    if (row.leads === null || row.spendFen === null) {
      result.note = '观察未完成，或日度投放数据仍有缺项。';
      result.missing = true;
    } else if (result.benchmark === null) {
      result.status = 'excluded';
      result.note += ' · 没有可比历史';
    } else if (row.leads === 0) {
      result.proposedRate = row.spendFen > 0 ? 0.6 : null;
      if (result.proposedRate === null) result.status = 'excluded';
    } else if (result.observed !== null) {
      result.proposedRate = promotionGrade(result.observed, result.benchmark);
      if (result.proposedRate > 1 && (!decision?.leadTarget || row.leads < decision.leadTarget)) {
        result.proposedRate = 1;
        result.note += ' · 未满足已约定的有效留资目标';
      }
    }
  } else {
    const metric = decision?.metric && decision.metric !== 'default' ? decision.metric : row.handout ? 'reading' : 'both';
    result.metric = metric === 'click' ? '点击率（%）' : metric === 'reading' ? '3 秒阅读率（%）' : '点击率 40%＋3 秒阅读率 60%（%）';
    const candidates = same.filter((item): item is NonPromotionObservation => item.kind === 'non_promotion' &&
      (metric === 'reading' || item.click !== null) && (metric === 'click' || item.reading !== null));
    const peers = candidates.filter(item => !excluded(item.id));
    const click = average(peers.flatMap(item => item.click === null ? [] : [item.click]));
    const reading = average(peers.flatMap(item => item.reading === null ? [] : [item.reading]));
    const metricValue = (a: number | null, b: number | null) => metric === 'click' ? a : metric === 'reading' ? b :
      a !== null && b !== null ? 0.4 * a + 0.6 * b : null;
    result.observed = metricValue(row.click, row.reading);
    result.benchmark = metricValue(click, reading);
    result.sources = candidates.map(item => ({id: item.id, label: item.title + ' · ' + item.date, value: metricValue(item.click, item.reading), excluded: excluded(item.id)}));
    if (result.observed === null) {
      result.note = '复盘节点尚未录入所需指标。';
      result.missing = true;
    } else if ((metric !== 'reading' && !click) || (metric !== 'click' && !reading)) {
      result.status = 'excluded';
      result.note = '没有可用于比较的历史指标';
    } else {
      result.proposedRate = nonPromotionGrade(result.observed / result.benchmark! - 1);
    }
  }
  if (decision?.excluded === true) {
    result.status = 'excluded';
    result.note = decision.note;
  } else if (result.proposedRate !== null) {
    result.finalRate = decision?.rate ?? result.proposedRate;
    if (row.kind === 'promotion' && result.finalRate > 1 && (!decision?.leadTarget || (row.leads ?? 0) < decision.leadTarget)) {
      result.finalRate = 1;
    }
    result.status = 'ready';
    if (result.sources.filter(item => !item.excluded).length === 1) result.warning = '仅有一篇历史对照';
    if (row.kind === 'promotion' && row.leads !== null && row.leads > 0 && row.leads <= 2) {
      result.warning = [result.warning, '有效留资仅一至两人'].filter(Boolean).join(' · ');
    }
    const limits = row.kind === 'promotion' ? promotionRates : nonPromotionRates;
    if (result.finalRate === limits[0] || result.finalRate === limits.at(-1)) {
      result.warning = [result.warning, '位于最高或最低档'].filter(Boolean).join(' · ');
    }
  }
  if (decision?.rate !== undefined && result.proposedRate !== null) {
    result.change = {before: result.proposedRate, after: result.finalRate};
  }
  return result;
}

/** 按分计算扣减，系数原精度参与计算。月总金额只在分位取整。 */
export function calculatePerformance(rows: PerformanceRow[], zeroDelivery = false): PerformanceResult {
  const rates = (kind: 'promotion' | 'non_promotion') => rows.filter(row => row.kind === kind && row.status === 'ready')
    .flatMap(row => row.finalRate === null ? [] : [row.finalRate]);
  const promotionRate = average(rates('promotion')) ?? 1;
  const nonPromotionRate = average(rates('non_promotion')) ?? 1;
  const promotionAmount = Math.round(promotionFen * promotionRate);
  const nonPromotionAmount = Math.round(nonPromotionFen * nonPromotionRate);
  const delayCount = new Set(rows.filter(row => row.kind === 'delay' && row.status === 'ready' && row.amount > 0)
    .map(row => row.scheduleId)).size;
  const overspend = rows.filter(row => row.kind === 'budget' && row.status === 'ready')
    .reduce((sum, row) => sum + fen(row.amount), 0);
  const beforeDeductions = baseFen + promotionAmount + nonPromotionAmount;
  const total = zeroDelivery ? 0 : Math.max(0, beforeDeductions - delayCount * delayFen - overspend);
  return {
    beforeDeductions: yuan(beforeDeductions), promotionRate, nonPromotionRate,
    promotionAmount: yuan(promotionAmount), nonPromotionAmount: yuan(nonPromotionAmount),
    delayCount, delayAmount: yuan(delayCount * delayFen), overspendAmount: yuan(overspend),
    total: yuan(total), zeroDelivery,
  };
}
