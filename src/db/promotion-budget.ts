import {and,eq,inArray,lte,sql} from 'drizzle-orm';
import type {OperationsUser} from '../auth/permissions';
import {requireAdmin} from '../auth/permissions';
import type {Database} from './client';
import {operationsPromotionBudget} from './promotion-budget-schema';
import {
  legacyStageBudget, promotionBudgetLimit, promotionBudgetOverrides, promotionBudgetStartsOn,
  requiresWholeBudget, promotionDecisionBudget, publicationBudgetPlan, recordedStageBudget,
  type PromotionBudgetChange, type PromotionSpend, type StageBudget,
} from './promotion-budget-rules';
import {readPromotionContext} from './promotion-pauses';
import {testingCycleOn,testingCycles} from './promotion-cycles.mjs';
import {promotionStateOn} from './promotion-state.mjs';
import {shanghaiDateKey} from './promotion-rules.mjs';
import {WorkflowError,StaleWriteError,type Transaction} from './schedule-workflow';
import {operationsContent,operationsContentSchedule,operationsContentVersion,operationsPromotionCampaign,operationsPromotionDailyMetric} from './schema';

type Reader = Database | Transaction;
type BudgetRecord = typeof operationsPromotionBudget.$inferSelect;
type Context = Awaited<ReturnType<typeof readPromotionContext>>;
type Campaign = Context['campaigns'][number];
type TestSpend = {scheduleId:string;startedOn:string;spentFen:number};

export async function readPromotionBudgetRecords(db: Reader, contentIds: string[]) {
  const ids = [...new Set(contentIds)];
  if (!ids.length) return new Map<string,BudgetRecord>();
  const rows = await db.select().from(operationsPromotionBudget).where(inArray(operationsPromotionBudget.contentId,ids));
  return new Map(rows.map(row => [row.contentId,row]));
}

export function budgetHistory(row: BudgetRecord | undefined): PromotionBudgetChange[] {
  if (!row) return [];
  if (row.history.length) return row.history;
  const {testPlanFen,scaleCapFen,totalCapFen}=row;
  return [{at:row.updatedAt.toISOString(),reason:'',before:promotionBudgetOverrides(),after:{testPlanFen,scaleCapFen,totalCapFen}}];
}

type BudgetVersion={scheduleId:string; version:number};
export type BudgetLine = Omit<StageBudget,'planFen'> & {
  version:number; round:number; planFen:number|null; limitFen:number|null; spentFen:number;
};
type BudgetLedger = {contentId:string; versions:BudgetVersion[]; scaleSpend:Map<string,number>;history:PromotionBudgetChange[];revision:number;spend:PromotionSpend;testRounds:TestSpend[]};

export async function readPromotionBudgets(db: Reader, contentIds: string[], on:string) {
  const ids = [...new Set(contentIds)];
  if (!ids.length) return new Map<string,BudgetLedger>();
  const metrics = operationsPromotionDailyMetric;
  const campaigns = operationsPromotionCampaign;
  const schedules = operationsContentSchedule;
  const versions = operationsContentVersion;
  const startedOn=sql<string>`coalesce(${metrics.sourceStageStartedOn}, ${metrics.metricDate})`;
  const [revisions, configured, grouped]=await Promise.all([
    db.select({contentId:versions.contentId,scheduleId:schedules.id,version:versions.versionNumber})
      .from(schedules).innerJoin(versions,eq(schedules.contentVersionId,versions.id))
      .where(and(inArray(versions.contentId,ids),eq(schedules.isPromoted,true),sql`${schedules.cancelledAt} is null`,sql`${schedules.actualPublishAt} is not null`))
      .orderBy(versions.versionNumber),
    readPromotionBudgetRecords(db,ids),
    db.select({contentId:versions.contentId,scheduleId:schedules.id,stage:metrics.stageTypeSnapshot,startedOn,
      spentFen:sql<number>`sum(${metrics.spend}) * 100`.mapWith(Number),
    }).from(metrics).innerJoin(campaigns,eq(metrics.campaignId,campaigns.id))
      .innerJoin(schedules,eq(campaigns.scheduleId,schedules.id)).innerJoin(versions,eq(schedules.contentVersionId,versions.id))
      .where(and(inArray(versions.contentId,ids),lte(metrics.metricDate,on)))
      .groupBy(versions.contentId,schedules.id,metrics.stageTypeSnapshot,startedOn),
  ]);
  const ledgers=new Map(ids.map(id=>[id,{
    contentId:id,versions:[],scaleSpend:new Map(),history:budgetHistory(configured.get(id)),revision:configured.get(id)?.revision??0,
    spend:{testSpentFen:0,scaleSpentFen:0,totalSpentFen:0},testRounds:[],
  }] as [string,BudgetLedger]));
  for(const version of revisions) ledgers.get(version.contentId)!.versions.push(version);
  for(const {contentId,scheduleId,stage,startedOn,spentFen} of grouped) {
    const ledger=ledgers.get(contentId)!;
    if(stage==='testing') {
      ledger.spend.testSpentFen+=spentFen;
      ledger.testRounds.push({scheduleId,startedOn,spentFen});
    } else if(stage==='scaling') {
      ledger.spend.scaleSpentFen+=spentFen;
      ledger.scaleSpend.set(scheduleId,(ledger.scaleSpend.get(scheduleId)??0)+spentFen);
    }
    ledger.spend.totalSpentFen+=spentFen;
  }
  return ledgers;
}

/** 整帖各版本共用一份明细。历史重发可能只有放量记录，不能用初始化状态补造测试。 */
function budgetLines(ledger:BudgetLedger,context:Context,on:string,whole:boolean) {
  const lines:BudgetLine[]=[];
  const {history}=ledger;
  for(const {version,scheduleId} of ledger.versions) {
    const owned=context.campaigns.filter(c=>c.scheduleId===scheduleId&&c.startedOn<=on);
    for(const campaign of owned) {
      const state=promotionStateOn(campaign,context,on);
      const until=state?.endedOn&&state.endedOn<on?state.endedOn:on;
      const metrics=context.metrics.filter(m=>m.campaignId===campaign.id&&m.metricDate<=until);
      const scaled=metrics.find(m=>m.stageTypeSnapshot==='scaling');
      const scaleDay=campaign.initialStage==='scaling'?campaign.startedOn:
        state?.stages.find(s=>s.stageType==='scaling')?.startedOn??scaled?.sourceStageStartedOn??scaled?.metricDate;
      const cycles=testingCycles(campaign,context,until);
      for(const cycle of cycles) {
        const startedOn=cycle.startedOn;
        const untilCycle=cycle.endedOn??until;
        const slot={scheduleId,stage:'testing' as const,startedOn};
        const planFen=recordedStageBudget(history,slot,untilCycle)??
          (cycle.number===1?legacyStageBudget(history,scheduleId,startedOn,untilCycle).testPlanFen:null);
        const facts=ledger.testRounds.filter(r=>r.scheduleId===scheduleId&&r.startedOn>=startedOn&&r.startedOn<=untilCycle);
        if(!facts.length && !history.some(h=>h.stageBudget?.scheduleId===scheduleId&&h.stageBudget.stage==='testing'&&h.stageBudget.startedOn===startedOn) &&
          !(state?.currentStage==='testing'&&!cycle.endedOn) && !(planFen!=null&&!scaleDay))continue;
        lines.push({...slot,version,round:cycle.number,planFen,limitFen:planFen===null?null:promotionBudgetLimit(planFen),
          spentFen:facts.reduce((n,r)=>n+r.spentFen,0)});
      }
      if(whole && scaleDay && scaleDay<=until) {
        const slot={scheduleId,stage:'scaling' as const,startedOn:scaleDay};
        const planFen=recordedStageBudget(history,slot,until);
        const limitFen=planFen!==null?promotionBudgetLimit(planFen):legacyStageBudget(history,scheduleId,scaleDay,until).totalCapFen;
        lines.push({...slot,version,round:0,planFen,limitFen,spentFen:ledger.spend.totalSpentFen});
      }
    }
  }
  const scaling=whole?[]:ledger.versions.filter(v=>ledger.scaleSpend.has(v.scheduleId)).map(v=>({
    version:v.version,spentFen:ledger.scaleSpend.get(v.scheduleId)!,
    only:!lines.some(line=>line.scheduleId===v.scheduleId&&line.stage==='testing'),
  }));
  return {lines,scaling};
}

export function promotionBudgetForSchedule(ledger:BudgetLedger,scheduleId:string,campaign:Campaign|undefined,context:Context,on:string,operationType:string|null,publishedOn?:string) {
  const {history,revision,spend}=ledger;
  const state=campaign&&promotionStateOn(campaign,context,on);
  const reportOn=state?.endedOn && state.endedOn<on?state.endedOn:on;
  const testCycle=campaign&&campaign.initialStage==='testing'?testingCycleOn(campaign,context,reportOn):undefined;
  const scaledFact=campaign&&context.metrics.find(row=>row.campaignId===campaign.id&&row.stageTypeSnapshot==='scaling'&&row.metricDate<=reportOn);
  const scalingOn=campaign?.initialStage==='scaling'?campaign.startedOn:
    state?.stages.find(stage=>stage.stageType==='scaling')?.startedOn??scaledFact?.sourceStageStartedOn??scaledFact?.metricDate;
  const testPlanFen=testCycle ? recordedStageBudget(history,{scheduleId,stage:'testing',startedOn:testCycle.startedOn},reportOn) ??
    (testCycle.number===1?legacyStageBudget(history,scheduleId,testCycle.startedOn,reportOn).testPlanFen:null) : null;
  const checkWhole=requiresWholeBudget(operationType) && !!scalingOn;
  const totalPlanFen=checkWhole?recordedStageBudget(history,{scheduleId,stage:'scaling',startedOn:scalingOn},reportOn):null;
  const totalCapFen=totalPlanFen!==null?promotionBudgetLimit(totalPlanFen):
    checkWhole?legacyStageBudget(history,scheduleId,scalingOn,reportOn).totalCapFen:null;
  const testCapFen=testPlanFen===null?null:promotionBudgetLimit(testPlanFen);
  const roundSpentFen=testCycle?ledger.testRounds.filter(round=>round.scheduleId===scheduleId && round.startedOn>=testCycle.startedOn && round.startedOn<=reportOn)
    .reduce((total,round)=>total+round.spentFen,0):0;
  const entries:Record<string,number>={};
  for(const change of history) {
    const budget=change.stageBudget;
    if(budget?.scheduleId===scheduleId) entries[budget.stage+':'+budget.startedOn]=budget.planFen;
  }
  const detail=budgetLines(ledger,context,on,requiresWholeBudget(operationType));
  return {...spend,revision,entries,wholeBudgetRequired:requiresWholeBudget(operationType),currentStage:state?.currentStage??null,testStartedOn:testCycle?.startedOn??null,scalingOn,
    publicationPlanFen:publicationBudgetPlan(history,publishedOn),
    testPlanFen,testCapFen,roundSpentFen,testRemainingFen:testCapFen===null?null:testCapFen-roundSpentFen,
    totalPlanFen,totalCapFen,totalRemainingFen:totalCapFen===null?null:totalCapFen-spend.totalSpentFen,
    contentId:ledger.contentId,...detail,
  };
}
export type PromotionBudget = ReturnType<typeof promotionBudgetForSchedule>;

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

export async function readPromotionBudget(db: Reader,scheduleId:string,on=shanghaiDateKey(new Date()),identity?:Awaited<ReturnType<typeof promotionBudgetIdentity>>) {
  const {contentId,publishedAt,operationType}=identity??await promotionBudgetIdentity(db,scheduleId);
  const [ledgers,context]=await Promise.all([readPromotionBudgets(db,[contentId],on),readPromotionContext(db)]);
  const campaign=context.campaigns.filter(row=>row.scheduleId===scheduleId && row.startedOn<=on)
    .sort((a,b)=>a.startedOn.localeCompare(b.startedOn)).at(-1);
  return promotionBudgetForSchedule(ledgers.get(contentId)!,scheduleId,campaign,context,on,operationType,publishedAt?shanghaiDateKey(publishedAt):undefined);
}

type BudgetEdit = {stageBudget:StageBudget};
/** 新预算写进同一份历史，旧的金额和来源继续可读。调用方已持有推广写入锁。 */
export async function savePromotionBudget(db: Transaction,contentId:string,edit:BudgetEdit,actor:OperationsUser,
  {expectedRevision,reason='',now=new Date(),effectiveOn}: {expectedRevision?:number;reason?:string;now?:Date;effectiveOn?:string}={}) {
  const [row]=await db.select().from(operationsPromotionBudget).where(eq(operationsPromotionBudget.contentId,contentId)).for('update');
  if(expectedRevision!==undefined && expectedRevision!==(row?.revision??0))
    throw new StaleWriteError('预算已被更新，请重新打开并核对最新金额。');

  const history=budgetHistory(row);
  const previous=promotionBudgetOverrides(history);
  const {stageBudget}=edit;
  const asOf=effectiveOn??shanghaiDateKey(now);
  const priorStage=recordedStageBudget(history,stageBudget,asOf);
  const latest=history.findLast(h=>h.stageBudget?.scheduleId===stageBudget.scheduleId&&
    h.stageBudget.startedOn===stageBudget.startedOn&&h.stageBudget.stage===stageBudget.stage);
  if(stageBudget.planFen===priorStage&&latest?.stageBudget?.planFen===priorStage)return;
  if(priorStage!=null||latest) {
    requireAdmin(actor);
    if(!reason.trim() || expectedRevision===undefined) throw new WorkflowError('请核对原预算并填写更正依据。',422);
  }
  const updated={
    ...previous,revision:(row?.revision??0)+1,updatedAt:now,
    history:[...(row?.history?.length ? row.history : history),{
      actorId:actor.id,at:now.toISOString(),reason:reason.trim(),before:previous,after:previous,...edit,...(effectiveOn?{effectiveOn}:{}),
    }],
  };
  await db.insert(operationsPromotionBudget).values({contentId,...updated})
    .onConflictDoUpdate({target:operationsPromotionBudget.contentId,set:updated});
}

export async function savePromotionDecisionBudget(db:Transaction,input:{
  scheduleId:string;action:string;currentStatus?:string;effectiveOn:string;testBudget?:number;totalBudget?:number;
},actor:OperationsUser,now:Date) {
  const {scheduleId,action,currentStatus,effectiveOn,testBudget,totalBudget}=input;
  const decision=promotionDecisionBudget(action,currentStatus);
  if(effectiveOn<promotionBudgetStartsOn || !decision) return;
  const identity=await promotionBudgetIdentity(db,scheduleId);
  if (decision.stage === 'scaling' && !requiresWholeBudget(identity.operationType)) {
    if (totalBudget !== undefined) throw new WorkflowError('纯推广只填写测试预算。',422);
    return;
  }
  const budget=await readPromotionBudget(db,scheduleId,effectiveOn,identity);
  const {stage,startsStage}=decision;
  const testing=stage==='testing';
  let remaining=testing?budget.testRemainingFen:budget.totalRemainingFen;
  if(startsStage) {
    const savedPlan=budget.entries[stage+':'+effectiveOn];
    const planFen=(testing?testBudget:totalBudget)??savedPlan;
    if(planFen===undefined) throw new WorkflowError(testing?'请填写本轮测试预算。':'请填写整帖总预算，包含测试和放量花费。',422);
    const used=testing?(budget.testStartedOn===effectiveOn?budget.roundSpentFen:0):budget.totalSpentFen;
    remaining=promotionBudgetLimit(planFen)-used;
    if(planFen!==savedPlan)
      await savePromotionBudget(db,identity.contentId,{stageBudget:{scheduleId,stage,startedOn:effectiveOn,planFen}},actor,{now,effectiveOn});
  }
  if(remaining!==null && remaining<=0)
    throw new WorkflowError('已达到本阶段的投放上限，请先在聚光停投。',422);
}
