import {eq,inArray,sql} from 'drizzle-orm';
import type {OperationsUser} from '../auth/permissions';
import {requireAdmin} from '../auth/permissions';
import type {Database} from './client';
import {operationsPromotionBudget} from './promotion-budget-schema';
import {calculatePromotionBudget,promotionDecisionBudget,promotionBudgetOverrides,promotionBudgetStartsOn,promotionBudgetType,resolvePromotionBudget,type BudgetAmounts,type PromotionBudgetChange} from './promotion-budget-rules';
import {WorkflowError,StaleWriteError,type Transaction} from './schedule-workflow';
import {operationsContent,operationsContentSchedule,operationsContentVersion,operationsPromotionCampaign,operationsPromotionDailyMetric} from './schema';

type Reader = Database | Transaction;
const editableBudgetFields = ['testPlanFen', 'totalCapFen'] as const;
type EditableBudgetAmounts = Pick<BudgetAmounts, typeof editableBudgetFields[number]>;

export async function readPromotionBudgetRecords(db: Reader, contentIds: string[]) {
  const ids = [...new Set(contentIds)];
  if (!ids.length) return new Map<string,typeof operationsPromotionBudget.$inferSelect>();
  const rows = await db.select().from(operationsPromotionBudget).where(inArray(operationsPromotionBudget.contentId,ids));
  return new Map(rows.map(row => [row.contentId,row]));
}

export async function readPromotionBudgets(db: Reader, contentIds: string[], businessDate?: string) {
  const ids = [...new Set(contentIds)];
  if (!ids.length) return new Map<string,PromotionBudget>();
  const metrics = operationsPromotionDailyMetric;
  const versions = operationsContentVersion;
  const [configured,sums,posts] = await Promise.all([
    readPromotionBudgetRecords(db,ids),
    db.select({contentId:versions.contentId,
      testSpentFen:sql<number>`coalesce(sum(${metrics.spend}) filter (where ${metrics.stageTypeSnapshot} = 'testing'), 0) * 100`.mapWith(Number),
      scaleSpentFen:sql<number>`coalesce(sum(${metrics.spend}) filter (where ${metrics.stageTypeSnapshot} = 'scaling'), 0) * 100`.mapWith(Number),
      totalSpentFen:sql<number>`coalesce(sum(${metrics.spend}), 0) * 100`.mapWith(Number),
    }).from(metrics)
      .innerJoin(operationsPromotionCampaign,eq(metrics.campaignId,operationsPromotionCampaign.id))
      .innerJoin(operationsContentSchedule,eq(operationsPromotionCampaign.scheduleId,operationsContentSchedule.id))
      .innerJoin(versions,eq(operationsContentSchedule.contentVersionId,versions.id))
      .where(inArray(versions.contentId,ids)).groupBy(versions.contentId),
    db.select({id:operationsContent.id,operationType:operationsContent.operationType,
      promoted:sql<boolean>`coalesce(bool_or(${operationsContentSchedule.isPromoted}),false)`,
    }).from(operationsContent)
      .leftJoin(versions,eq(versions.contentId,operationsContent.id))
      .leftJoin(operationsContentSchedule,eq(operationsContentSchedule.contentVersionId,versions.id))
      .where(inArray(operationsContent.id,ids)).groupBy(operationsContent.id,operationsContent.operationType),
  ]);
  const spendByContent = new Map(sums.map(row => [row.contentId,row]));
  const postsById = new Map(posts.map(row => [row.id,row]));
  return new Map(ids.map(id => {
    const row = configured.get(id);
    const spend = spendByContent.get(id);
    const post = postsById.get(id);
    const type = promotionBudgetType(post?.operationType,Boolean(post?.promoted || spend));
    const history = budgetHistory(row);
    const reference = history.findLast(change => change.referenceTotalFen !== undefined);
    const asOf = businessDate ? new Date(businessDate + 'T23:59:59.999+08:00').toISOString() : undefined;
    const totals = calculatePromotionBudget(resolvePromotionBudget(type,history,asOf),{
      testSpentFen:spend?.testSpentFen ?? 0,
      scaleSpentFen:spend?.scaleSpentFen ?? 0,
      totalSpentFen:spend?.totalSpentFen ?? 0,
    });
    return [id,{...totals,revision:row?.revision ?? 0,referenceTotalFen:reference?.referenceTotalFen ?? null}] as const;
  }));
}

export type PromotionBudget = ReturnType<typeof calculatePromotionBudget> & {revision:number;referenceTotalFen:number|null};

export async function readPromotionBudget(db: Reader, contentId: string, businessDate?: string) {
  return (await readPromotionBudgets(db,[contentId],businessDate)).get(contentId)!;
}

export async function promotionBudgetIdentity(db:Reader,scheduleId:string) {
  const [row] = await db.select({
    contentId:operationsContent.id,operationType:operationsContent.operationType,
    promoted:operationsContentSchedule.isPromoted,cancelledAt:operationsContentSchedule.cancelledAt,
    publishedAt:operationsContentSchedule.actualPublishAt,status:operationsContentSchedule.promotionStatus,
  }).from(operationsContentSchedule)
    .innerJoin(operationsContentVersion,eq(operationsContentSchedule.contentVersionId,operationsContentVersion.id))
    .innerJoin(operationsContent,eq(operationsContentVersion.contentId,operationsContent.id))
    .where(eq(operationsContentSchedule.id,scheduleId)).limit(1);
  if (!row) throw new WorkflowError('没有找到这条排期。',404);
  return row;
}

export function budgetHistory(row: typeof operationsPromotionBudget.$inferSelect | undefined): PromotionBudgetChange[] {
  if (!row) return [];
  if (row.history.length) return row.history;
  const {testPlanFen,scaleCapFen,totalCapFen}=row;
  return [{at:row.updatedAt.toISOString(),reason:'',before:promotionBudgetOverrides(),after:{testPlanFen,scaleCapFen,totalCapFen}}];
}

/** 与推广工作流的事务锁一起使用，批准后的额度变更保留完整旧值和原因。 */
export async function savePromotionBudget(db: Transaction, contentId: string, amounts:Partial<EditableBudgetAmounts>, actor:OperationsUser,
  options:{expectedRevision?:number; reason?:string; now?:Date; effectiveOn?:string; referenceTotalFen?:number} = {}) {
  const {referenceTotalFen} = options;
  if (referenceTotalFen === undefined && !editableBudgetFields.some(field => amounts[field] !== undefined)) return;
  const [row] = await db.select().from(operationsPromotionBudget).where(eq(operationsPromotionBudget.contentId,contentId)).for('update');
  if (options.expectedRevision !== undefined && options.expectedRevision !== (row?.revision ?? 0))
    throw new StaleWriteError('预算已被更新，请重新打开并核对最新金额。');

  const previous = promotionBudgetOverrides(budgetHistory(row));
  const changes = editableBudgetFields.filter(field => amounts[field] !== undefined && amounts[field] !== previous[field]);
  if (!changes.length && referenceTotalFen === undefined) return;
  const reason = options.reason?.trim() || '';
  if (referenceTotalFen !== undefined) {
    requireAdmin(actor);
    if (!reason || previous.totalCapFen !== null || changes.length)
      throw new WorkflowError('仅可给缺少整帖上限的旧投放补记原约定，请写明依据。',422);
  }
  const adjusts = changes.some(field => previous[field] !== null);
  if (adjusts) {
    requireAdmin(actor);
    if (!reason) throw new WorkflowError('请填写预算调整原因。',422);
    if (options.expectedRevision === undefined) throw new WorkflowError('请在投放预算中核对原金额后调整。',422);
  }
  const after = {...previous};
  for (const field of changes) after[field] = amounts[field]!;
  const now = options.now ?? new Date();
  const updated = {
    ...after,revision:(row?.revision ?? 0) + 1,updatedAt:now,
    history:[...row?.history ?? [],{actorId:actor.id,at:now.toISOString(),...(!adjusts&&options.effectiveOn?{effectiveOn:options.effectiveOn}:{}),
      ...(referenceTotalFen !== undefined ? {referenceTotalFen} : {}),reason,before:previous,after}],
  };
  await db.insert(operationsPromotionBudget).values({contentId,...updated})
    .onConflictDoUpdate({target:operationsPromotionBudget.contentId,set:updated});
}

export async function assertPromotionBudgetCanStart(db:Reader, contentId:string, stage:'testing'|'scaling', businessDate:string, requireTestPlan=true, requireTotal=true) {
  if (businessDate < promotionBudgetStartsOn) return;
  const budget = await readPromotionBudget(db,contentId,businessDate);
  if (requireTestPlan && stage === 'testing' && budget.testPlanFen === null)
    throw new WorkflowError('请先在推广安排中填写实际测试预算。',422);
  if (requireTotal && budget.totalCapFen === null)
    throw new WorkflowError('请先填写整帖上限。也可在「推广帖复盘」的帖子详情中补填。',422);
  const remaining = stage === 'testing' ? budget.testRemainingFen : budget.totalRemainingFen;
  if (remaining !== null && remaining <= 0)
    throw new WorkflowError('已达到投放预算上限，请先在聚光停投。继续投放前请由管理员确认新的额度。',422);
}

export async function assertPromotionDecisionBudget(db:Reader, scheduleId:string, action:string, effectiveOn:string, currentStatus?:string) {
  const decision = promotionDecisionBudget(action,currentStatus);
  if (effectiveOn < promotionBudgetStartsOn || !decision?.startsStage) return;
  const {contentId} = await promotionBudgetIdentity(db,scheduleId);
  await assertPromotionBudgetCanStart(db,contentId,decision.stage,effectiveOn,decision.requireTestPlan);
}

/** 新登记的预算随次日安排一起保存，继续执行已开始的阶段只检查余额。 */
export async function savePromotionDecisionBudget(db:Transaction, input:{
  contentId:string; action:string; currentStatus?:string; effectiveOn:string;
  testBudget?:number;totalBudget?:number;
}, actor:OperationsUser, now:Date) {
  const {contentId,action,currentStatus,effectiveOn,testBudget,totalBudget} = input;
  const decision = promotionDecisionBudget(action,currentStatus);
  if (effectiveOn < promotionBudgetStartsOn || !decision) return;
  if (decision.startsStage)
    await savePromotionBudget(db,contentId,{testPlanFen:decision.stage === 'testing' ? testBudget : undefined,totalCapFen:totalBudget},actor,{now,effectiveOn});
  await assertPromotionBudgetCanStart(db,contentId,decision.stage,effectiveOn,decision.requireTestPlan,decision.startsStage);
}
