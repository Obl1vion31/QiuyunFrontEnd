import type {APIRoute} from 'astro';
import {z} from 'zod';
import {requireAdmin} from '../../auth/permissions';
import {unsafeSubmissionMessage} from '../../db/business-messages';
import {getDb} from '../../db/client';
import {promotionBudgetIdentity,readPromotionBudget,savePromotionBudget} from '../../db/promotion-budget';
import {nullableBudgetAmountInput} from '../../db/promotion-budget-rules';
import {lockPromotionWorkflow} from '../../db/promotion-pauses';
import {WorkflowError} from '../../db/schedule-workflow';
import {workflowErrorResponse} from '../../db/workflow-api';

export const prerender=false;
const input=z.object({scheduleId:z.uuid(),revision:z.number().int().min(0),
  testBudget:nullableBudgetAmountInput,scaleBudget:nullableBudgetAmountInput,totalBudget:nullableBudgetAmountInput,
  reason:z.string().trim().min(1,'请填写额度确认或调整原因。').max(500),
});

export const POST:APIRoute=async ({request,url,locals})=>{
  if (request.headers.get('origin')!==url.origin) return Response.json({message:unsafeSubmissionMessage},{status:403});
  try {
    requireAdmin(locals.user);
    const result=input.safeParse(await request.json().catch(()=>null));
    if (!result.success) return Response.json({message:result.error.issues[0]?.message || '请检查预算金额。'},{status:422});
    const data=result.data;
    const budget=await getDb().transaction(async tx=>{
      await lockPromotionWorkflow(tx);
      const identity=await promotionBudgetIdentity(tx,data.scheduleId);
      if (!identity.promoted || identity.cancelledAt) throw new WorkflowError('只能调整有效推广帖的额度。',422);
      if (data.totalBudget != null && identity.operationType!=='promotion_then_continuous')
        throw new WorkflowError('整帖总预算只适用于推广后持续复盘帖。',422);
      await savePromotionBudget(tx,identity.contentId,
        {testPlanFen:data.testBudget,scaleCapFen:data.scaleBudget,totalCapFen:data.totalBudget},
        locals.user!,{expectedRevision:data.revision,reason:data.reason});
      return readPromotionBudget(tx,identity.contentId);
    });
    return Response.json({budget});
  } catch(error) { return workflowErrorResponse(error); }
};
