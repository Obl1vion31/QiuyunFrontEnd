import type {APIRoute} from 'astro';
import {z} from 'zod';
import {AccessDenied,requireAdmin} from '../../auth/permissions';
import {unsafeSubmissionMessage} from '../../db/business-messages';
import {getDb} from '../../db/client';
import {promotionBudgetIdentity,readPromotionBudget,savePromotionBudget} from '../../db/promotion-budget';
import {budgetAmountInput} from '../../db/promotion-budget-rules';
import {lockPromotionWorkflow} from '../../db/promotion-pauses';
import {shanghaiDateKey} from '../../db/promotion-rules.mjs';
import {WorkflowError} from '../../db/schedule-workflow';
import {workflowErrorResponse} from '../../db/workflow-api';

export const prerender=false;
const input=z.object({scheduleId:z.uuid(),revision:z.number().int().min(0),
  action:z.enum(['set_missing','adjust','correct','reference']).default('adjust'),
  testBudget:budgetAmountInput,totalBudget:budgetAmountInput,referenceTotal:budgetAmountInput,
  changes:z.array(z.object({scheduleId:z.uuid(),stage:z.enum(['testing','scaling']),startedOn:z.iso.date(),amount:budgetAmountInput})).min(1).max(100).optional(),
  reason:z.string().trim().max(500).optional(),
});

export const POST:APIRoute=async ({request,url,locals})=>{
  if (request.headers.get('origin')!==url.origin) return Response.json({message:unsafeSubmissionMessage},{status:403});
  try {
    const actor=locals.user;
    if (!actor) throw new AccessDenied();
    const result=input.safeParse(await request.json().catch(()=>null));
    if (!result.success) return Response.json({message:result.error.issues[0]?.message || '请检查预算金额。'},{status:422});
    const data=result.data;
    if(data.action!=='set_missing') requireAdmin(actor);
    if(data.action!=='set_missing'&&!data.reason) throw new WorkflowError('请填写预算依据。',422);
    const budget=await getDb().transaction(async tx=>{
      await lockPromotionWorkflow(tx);
      const identity=await promotionBudgetIdentity(tx,data.scheduleId);
      if(!identity.promoted||!identity.publishedAt||identity.cancelledAt) throw new WorkflowError('只能设置已发布推广帖的预算。',422);
      const now=new Date(),today=shanghaiDateKey(now);
      const current=await readPromotionBudget(tx,data.scheduleId,today,identity);
      if(current.revision!==data.revision)throw new WorkflowError('预算已被更新，请重新打开并核对最新金额。',409);
      const options={expectedRevision:data.revision,reason:data.reason,now};
      if(data.action==='correct'||data.action==='reference') {
        // 旧标签页提交的整帖约定也写成正常的放量阶段预算。
        const changes=data.action==='reference'&&current.scalingOn&&!current.currentStage&&current.totalCapFen===null?
          [{scheduleId:data.scheduleId,stage:'scaling' as const,startedOn:current.scalingOn,amount:data.referenceTotal}]:
          data.action==='correct'?data.changes:undefined;
        if(!changes?.length)throw new WorkflowError('请核对要更正的预算。',422);
        const seen=new Set<number>();
        let revision=data.revision;
        for(const change of changes) {
          const {amount:planFen,...slot}=change;
          const index=current.lines.findIndex(line=>line.scheduleId===slot.scheduleId&&line.stage===slot.stage&&line.startedOn===slot.startedOn);
          if(index<0||seen.has(index)||planFen===undefined) throw new WorkflowError('请核对预算所属的帖子和轮次。',422);
          seen.add(index);
          if(current.lines[index].planFen===planFen)continue;
          await savePromotionBudget(tx,identity.contentId,{stageBudget:{...slot,planFen}},actor,
            {...options,expectedRevision:revision++,effectiveOn:slot.startedOn});
        }
        if(revision===data.revision)throw new WorkflowError('请先修改预算金额。',422);
      } else {
        if(!current.wholeBudgetRequired&&(current.currentStage==='scaling'||data.totalBudget!==undefined))
          throw new WorkflowError('纯推广只填写测试预算。',422);
        const stage=current.currentStage;
        const testing=stage==='testing';
        const startedOn=testing?current.testStartedOn:current.scalingOn;
        const existing=testing?current.testPlanFen:current.totalCapFen;
        const planFen=testing?data.testBudget:data.totalBudget;
        if((stage!=='testing'&&stage!=='scaling')||!startedOn||planFen===undefined|| (testing?data.totalBudget:data.testBudget)!==undefined)
          throw new WorkflowError('请填写当前阶段的预算。',422);
        if(data.action==='set_missing'&&existing!==null) throw new WorkflowError('当前预算已登记，请刷新后核对。',409);
        await savePromotionBudget(tx,identity.contentId,{stageBudget:{scheduleId:data.scheduleId,stage,startedOn,planFen}},actor,
          {...options,effectiveOn:data.action==='set_missing'?startedOn:today});
      }
      return readPromotionBudget(tx,data.scheduleId,today,identity);
    });
    return Response.json({budget});
  } catch(error) { return workflowErrorResponse(error); }
};
