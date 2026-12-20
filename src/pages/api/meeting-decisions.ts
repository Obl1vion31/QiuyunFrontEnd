import {unsafeSubmissionMessage,requestUsedMessage} from '../../db/business-messages';
import {validationMessage} from '../../db/validation-messages';
import {StaleWriteError} from '../../db/schedule-workflow';
import type {APIRoute} from 'astro';
import {z} from 'zod';
import {getDb} from '../../db/client';
import {lockPromotionWorkflow,readPromotionContext,requireTestReview} from '../../db/promotion-pauses';
import {promotionStateOn,promotionReplayOptions} from '../../db/promotion-state.mjs';
import {meetingNextDecision} from '../../db/meeting-decision-rules.mjs';
import {savePromotionDecisionBudget} from '../../db/promotion-budget';
import {budgetAmountInput,promotionBudgetStartsOn,promotionDecisionBudget} from '../../db/promotion-budget-rules';
import {shanghaiDateKey,replayPromotionHistory} from '../../db/promotion-rules.mjs';
import {WorkflowError} from '../../db/schedule-workflow';
import {workflowErrorResponse} from '../../db/workflow-api';
import {operationsPromotionTimelineAudit as audits,operationsPromotionDailyMetric as metrics,operationsPromotionCampaign as campaigns,operationsPromotionStage as stages,operationsContentSchedule as schedules} from '../../db/schema';
import {eq,and} from 'drizzle-orm';
export const prerender=false;
const schema=z.object({
 id:z.string().min(1).max(160),targetStatus:z.string(),expectedTargetStatus:z.string(),expectedVersionNumber:z.number().int().min(0),
 reason:z.string().trim().min(1,'请填写修改理由').max(500),requestKey:z.uuid(),
 // scaleBudget 仅用于核对旧请求留下的审计指纹。
 testBudget:budgetAmountInput,totalBudget:budgetAmountInput,scaleBudget:budgetAmountInput,
});
export const POST:APIRoute=async({request,url,locals})=>{
 if(request.headers.get('origin')!==url.origin)return new Response(unsafeSubmissionMessage,{status:403});
 let payload;try{payload=await request.json();}catch{return Response.json({message:'请求格式无效'},{status:400});}
 const parsed=schema.safeParse(payload);if(!parsed.success)return Response.json({message:validationMessage(parsed.error.issues[0])},{status:422});
 const {testBudget,totalBudget,scaleBudget,targetStatus,expectedTargetStatus}=parsed.data;
 try{await getDb().transaction(async tx=>{
  await lockPromotionWorkflow(tx);
  const [repeat]=await tx.select().from(audits).where(eq(audits.requestKey,parsed.data.requestKey));
  if(repeat){
   const {meetingDecision,budgetRequest}=repeat.after as {
    meetingDecision?:{id:string;action?:string;targetStatus:string};
    budgetRequest?:{testBudget?:number;totalBudget?:number;scaleBudget?:number};
   };
   const repeatedTarget=meetingDecision?.action==='restart_testing'?'restart_testing':meetingDecision?.targetStatus;
   if(repeat.changedById!==locals.user!.id||repeat.reason!==parsed.data.reason||repeatedTarget!==targetStatus||
      meetingDecision?.id!==parsed.data.id||budgetRequest?.testBudget!==testBudget||budgetRequest?.totalBudget!==totalBudget||budgetRequest?.scaleBudget!==scaleBudget)
    throw new WorkflowError(requestUsedMessage);
   return;
  }
  const context=await readPromotionContext(tx),decision=context.meetingDecisions.find(d=>d.id===parsed.data.id);
  if(!decision)throw new StaleWriteError('例会决定已变化，请刷新后核对。');
  if((decision.action==='restart_testing'?'restart_testing':decision.targetStatus)!==parsed.data.expectedTargetStatus||decision.versionNumber!==parsed.data.expectedVersionNumber)throw new StaleWriteError('例会安排已被更新，请刷新后核对。');
  const now=new Date(),today=shanghaiDateKey(now);
  if(decision.effectiveOn<today||context.metrics.some(m=>m.campaignId===decision.campaignId&&m.metricDate>=decision.effectiveOn))throw new WorkflowError('该安排已有历史事实，请通过历史更正入口核对，不能覆盖指标。',422);
  const campaign=context.campaigns.find(c=>c.id===decision.campaignId)!;
  const day=new Date(decision.effectiveOn+'T00:00:00Z');day.setUTCDate(day.getUTCDate()-1);
  const state=promotionStateOn(campaign,context,day.toISOString().slice(0,10));
  const currentStatus=state?.currentStatus;
  const next=currentStatus&&meetingNextDecision(currentStatus,targetStatus);
  if(!next)throw new WorkflowError('请选择当前阶段允许的下一步。',422);
  if(next==='start_scaling' && targetStatus!==expectedTargetStatus)
    requireTestReview(campaign,context,decision.effectiveOn);
  if(decision.effectiveOn>=promotionBudgetStartsOn && promotionDecisionBudget(next,currentStatus) &&
     (targetStatus!==expectedTargetStatus || testBudget!==undefined || totalBudget!==undefined)){
   await savePromotionDecisionBudget(tx,{scheduleId:decision.scheduleId,action:next,currentStatus,effectiveOn:decision.effectiveOn,testBudget,totalBudget},locals.user!,now);
  }
  const [priorMetric]=await tx.select().from(metrics).where(and(eq(metrics.campaignId,decision.campaignId),eq(metrics.metricDate,day.toISOString().slice(0,10))));
  if(priorMetric)await tx.update(metrics).set({reviewDecision:next,updatedAt:new Date()}).where(eq(metrics.id,priorMetric.id));
  await tx.insert(audits).values({scheduleId:decision.scheduleId,requestKey:parsed.data.requestKey,businessDate:decision.effectiveOn,action:'meeting_decision_correction',reason:parsed.data.reason,before:{meetingDecision:decision,previousDayPlan:priorMetric?{id:priorMetric.id,reviewDecision:priorMetric.reviewDecision}:null},after:{meetingDecision:{...decision,targetStatus:targetStatus==='restart_testing'?'testing':targetStatus,action:targetStatus==='restart_testing'?'restart_testing':undefined},budgetRequest:{testBudget,totalBudget,scaleBudget},previousDayPlan:priorMetric?{id:priorMetric.id,reviewDecision:next}:null},changedById:locals.user!.id,changedByLabel:locals.operationsUser||'unknown'});
  // 次日安排是状态事件，更正后同步派生状态；原始指标保留。
  const fresh=await readPromotionContext(tx);
  const replayed=replayPromotionHistory(campaign.startedOn,fresh.metrics.filter(m=>m.campaignId===campaign.id),{...promotionReplayOptions(campaign,fresh),asOf:today});
  if(!replayed)throw new WorkflowError('更正与已有事实冲突，请核对后重试。');
  await tx.delete(stages).where(eq(stages.campaignId,campaign.id));
  for(const stage of replayed.stages)await tx.insert(stages).values({campaignId:campaign.id,...stage});
  await tx.update(campaigns).set({currentStatus:replayed.currentStatus,currentStage:replayed.currentStage,endedOn:replayed.endedOn,updatedAt:new Date()}).where(eq(campaigns.id,campaign.id));
  await tx.update(schedules).set({promotionStatus:replayed.currentStatus,updatedAt:new Date()}).where(eq(schedules.id,campaign.scheduleId));
 });return Response.json({ok:true});}catch(e){return workflowErrorResponse(e);}
};
