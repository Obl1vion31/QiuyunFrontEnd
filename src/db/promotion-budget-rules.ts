import {z} from 'zod';

export const promotionBudgetStartsOn = '2026-12-01';

const optionalPositiveYuan = z.string().trim().regex(/^\d{1,7}(?:\.\d{1,2})?$/, '请输入大于 0 的预算金额，最多两位小数')
  .transform(value => Math.round(Number(value) * 100)).refine(fen => fen > 0, '预算须大于 0 元');

export const budgetAmountInput = z.preprocess(value => value === '' ? undefined : value, optionalPositiveYuan.optional());
export const nullableBudgetAmountInput = z.preprocess(value => value === '' ? null : value, optionalPositiveYuan.nullable().optional());

export type BudgetAmounts = { testPlanFen: number | null; scaleCapFen: number | null; totalCapFen: number | null };
export type PromotionSpend = { testSpentFen: number; scaleSpentFen: number; totalSpentFen: number };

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
