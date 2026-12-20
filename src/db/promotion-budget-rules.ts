import {z} from 'zod';

export const promotionBudgetStartsOn = '2026-12-01';

const optionalPositiveYuan = z.string().trim().regex(/^\d{1,7}(?:\.\d{1,2})?$/, '请输入大于 0 的预算金额，最多两位小数')
  .transform(value => Math.round(Number(value) * 100)).refine(fen => fen > 0, '预算须大于 0 元');

export const budgetAmountInput = z.preprocess(value => value === '' ? undefined : value, optionalPositiveYuan.optional());

export const requiresWholeBudget = (operationType: string | null) =>
  operationType === 'promotion_then_continuous';

export type BudgetStage = 'testing' | 'scaling';

export function promotionDecisionBudget(action: string | undefined, currentStatus?: string) {
  if (action === 'restart_testing')
    return {stage:'testing', startsStage:true} as const;
  if (action === 'start_testing' || action === 'test_continue')
    return {stage:'testing', startsStage:action === 'start_testing' && !['testing','test_pending','test_paused'].includes(currentStatus ?? '')} as const;
  if (action === 'start_scaling' || action === 'scaling_continue')
    return {stage:'scaling', startsStage:action === 'start_scaling' && !['scaling','scaling_paused'].includes(currentStatus ?? '')} as const;
  return null;
}

export type BudgetAmounts = { testPlanFen: number | null; scaleCapFen: number | null; totalCapFen: number | null };
export type PromotionSpend = { testSpentFen: number; scaleSpentFen: number; totalSpentFen: number };
export type StageBudget = { scheduleId:string; stage:BudgetStage; startedOn:string; planFen:number };
export type PromotionBudgetChange = {
  at:string; effectiveOn?:string; reason:string; before:BudgetAmounts; after:BudgetAmounts;
  publicationPlanFen?:number; stageBudget?:StageBudget; referenceTotalFen?:number; referencePlanFen?:number;
};
export const promotionBudgetLimit = (planFen:number) => Math.floor(planFen * 120 / 100);
export const budgetDayEnd = (date:string) => new Date(date + 'T23:59:59.999+08:00').toISOString();

export function publicationBudgetPlan(history: readonly PromotionBudgetChange[], publishedOn?:string) {
  const entered = history.findLast(change => change.publicationPlanFen !== undefined)?.publicationPlanFen;
  return entered ?? (publishedOn ? promotionBudgetOverrides(history,budgetDayEnd(publishedOn)).totalCapFen : null);
}

export function recordedStageBudget(history: readonly PromotionBudgetChange[], slot: Omit<StageBudget,'planFen'>, on:string) {
  const {scheduleId,stage,startedOn}=slot;
  return history.findLast(change => {
    const budget=change.stageBudget;
    return budget?.scheduleId===scheduleId && budget.stage===stage && budget.startedOn===startedOn &&
      (change.effectiveOn ?? change.at.slice(0,10))<=on;
  })?.stageBudget?.planFen ?? null;
}

export function referencePromotionBudget(history: readonly PromotionBudgetChange[]) {
  const entry=history.findLast(change => change.referencePlanFen!==undefined || change.referenceTotalFen!==undefined);
  if (!entry) return null;
  const planFen=entry.referencePlanFen??null;
  return {entry,planFen,limitFen:planFen===null?entry.referenceTotalFen!:promotionBudgetLimit(planFen)};
}

export function legacyStageBudget(history: readonly PromotionBudgetChange[], scheduleId:string, startedOn:string, on:string) {
  if (history.some(change => change.stageBudget?.scheduleId === scheduleId && change.stageBudget.startedOn <= startedOn &&
    (change.effectiveOn ?? change.at.slice(0,10))<=on))
    return {testPlanFen:null,totalCapFen:null};
  // 旧帖仍按花费时已有的约定，新登记的任何轮次只读取本轮金额。
  const approved = on < promotionBudgetStartsOn;
  return promotionBudgetOverrides(approved ? history.filter(change=>change.reason.trim()) : history,budgetDayEnd(on),!approved);
}
export const promotionBudgetFields = ['testPlanFen', 'scaleCapFen', 'totalCapFen'] as const;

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
