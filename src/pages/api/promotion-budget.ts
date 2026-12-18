import type {APIRoute} from 'astro';
import {z} from 'zod';
import {AccessDenied,requireAdmin} from '../../auth/permissions';
import {unsafeSubmissionMessage} from '../../db/business-messages';
import {getDb} from '../../db/client';
import {promotionBudgetIdentity,readPromotionBudget,savePromotionBudget} from '../../db/promotion-budget';
import {budgetAmountInput,nullableBudgetAmountInput} from '../../db/promotion-budget-rules';
import {lockPromotionWorkflow} from '../../db/promotion-pauses';
import {WorkflowError} from '../../db/schedule-workflow';
import {workflowErrorResponse} from '../../db/workflow-api';

export const prerender=false;
const input=z.object({scheduleId:z.uuid(),revision:z.number().int().min(0),
  action:z.enum(['set_missing','adjust','reference']).default('adjust'),
  testBudget:nullableBudgetAmountInput,totalBudget:nullableBudgetAmountInput,referenceTotal:budgetAmountInput,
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
    if (data.action!=='set_missing') requireAdmin(actor);
    if (data.action!=='set_missing'&&!data.reason) throw new WorkflowError('请填写预算依据。',422);
    const budget=await getDb().transaction(async tx=>{
      await lockPromotionWorkflow(tx);
      const identity=await promotionBudgetIdentity(tx,data.scheduleId);
      if (!identity.promoted || !identity.publishedAt || identity.cancelledAt) throw new WorkflowError('只能设置已发布推广帖的额度。',422);
      const ended=['test_discarded','formal_discarded','ended'].includes(identity.status);
      if (data.action==='reference') {
        if (!ended || data.referenceTotal===undefined) throw new WorkflowError('请为已结束的旧投放填写原约定上限。',422);
        await savePromotionBudget(tx,identity.contentId,{},actor,{expectedRevision:data.revision,reason:data.reason,referenceTotalFen:data.referenceTotal});
      } else if (data.action==='set_missing') {
        if (ended || !(data.testBudget || data.totalBudget)) throw new WorkflowError('请填写尚未登记的预算。',422);
        await savePromotionBudget(tx,identity.contentId,
          {testPlanFen:data.testBudget??undefined,totalCapFen:data.totalBudget??undefined},actor,{expectedRevision:data.revision});
      } else {
        await savePromotionBudget(tx,identity.contentId,
          {testPlanFen:data.testBudget,totalCapFen:data.totalBudget},actor,{expectedRevision:data.revision,reason:data.reason});
      }
      return readPromotionBudget(tx,identity.contentId);
    });
    return Response.json({budget});
  } catch(error) { return workflowErrorResponse(error); }
};
