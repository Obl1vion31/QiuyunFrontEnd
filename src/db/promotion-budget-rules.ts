import {z} from 'zod';
import type {OperationType} from './operation-types';

export const promotionBudgetStartsOn = '2026-12-01';

const optionalPositiveYuan = z.string().trim().regex(/^\d{1,7}(?:\.\d{1,2})?$/, '请输入大于 0 的预算金额，最多两位小数')
  .transform(value => Math.round(Number(value) * 100)).refine(fen => fen > 0, '预算须大于 0 元');

export const budgetAmountInput = z.preprocess(value => value === '' ? undefined : value, optionalPositiveYuan.optional());
export const nullableBudgetAmountInput = z.preprocess(value => value === '' ? null : value, optionalPositiveYuan.nullable().optional());

export function promotionDecisionBudget(action: string | undefined, currentStatus?: string) {
  if (action === 'start_testing' || action === 'restart_testing' || action === 'test_continue' && currentStatus === 'test_paused')
    return {stage:'testing', canSetBudget:true, requireTestPlan:true} as const;
  if (action === 'start_scaling' || action === 'scaling_continue' && currentStatus === 'scaling_paused')
    return {stage:'scaling', canSetBudget:true, requireTestPlan:false} as const;
  if (action === 'test_continue' && currentStatus === 'testing')
    return {stage:'testing', canSetBudget:false, requireTestPlan:false} as const;
  if (action === 'scaling_continue' && currentStatus === 'scaling')
    return {stage:'scaling', canSetBudget:false, requireTestPlan:false} as const;
  return null;
}

export type BudgetAmounts = { testPlanFen: number | null; scaleCapFen: number | null; totalCapFen: number | null };
export type PromotionSpend = { testSpentFen: number; scaleSpentFen: number; totalSpentFen: number };
export type PromotionBudgetChange = { at: string; effectiveOn?: string; reason: string; before: BudgetAmounts; after: BudgetAmounts };
export const promotionBudgetFields = ['testPlanFen', 'scaleCapFen', 'totalCapFen'] as const;

export function promotionBudgetType(operationType: OperationType | null | undefined, historicallyPromoted: boolean) {
  return operationType ?? (historicallyPromoted ? 'promotion_only' : null);
}

/** 按业务生效日期还原实际登记金额，保留历史上没有调额理由的初次登记。 */
export function promotionBudgetOverrides(history: readonly PromotionBudgetChange[] = [], asOf?: string, useBaseline = true): BudgetAmounts {
  const values: BudgetAmounts = useBaseline && history.length ? {...history[0].before} : {testPlanFen:null,scaleCapFen:null,totalCapFen:null};
  for (const change of history) {
    const appliesAt = change.effectiveOn ? new Date(change.effectiveOn + 'T00:00:00+08:00').toISOString() : change.at;
    if (asOf !== undefined && appliesAt > asOf) continue;
    for (const field of promotionBudgetFields) {
      if (change.before[field] !== change.after[field]) values[field] = change.after[field];
    }
  }
  return values;
}

export function resolvePromotionBudget(operationType: OperationType | null | undefined, history?: readonly PromotionBudgetChange[], asOf?: string): BudgetAmounts {
  if (operationType !== 'promotion_only' && operationType !== 'promotion_then_continuous') return promotionBudgetOverrides();
  const amounts = promotionBudgetOverrides(history,asOf);
  return operationType === 'promotion_only' ? {...amounts,totalCapFen:null} : amounts;
}

const least = (first: number | null, second: number | null) =>
  first === null ? second : second === null ? first : Math.min(first, second);

export function calculatePromotionBudget(amounts: BudgetAmounts, spend: PromotionSpend) {
  const totalRemainingFen = amounts.totalCapFen === null ? null : amounts.totalCapFen - spend.totalSpentFen;
  const testCapFen = amounts.testPlanFen === null ? null : Math.floor(amounts.testPlanFen * 120 / 100);
  return {
    ...amounts,
    ...spend,
    testCapFen,
    testRemainingFen: least(testCapFen === null ? null : testCapFen - spend.testSpentFen, totalRemainingFen),
    scaleRemainingFen: least(amounts.scaleCapFen === null ? null : amounts.scaleCapFen - spend.scaleSpentFen, totalRemainingFen),
    totalRemainingFen,
  };
}
