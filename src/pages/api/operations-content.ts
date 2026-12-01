import {unsafeSubmissionMessage} from '../../db/business-messages';
import {saveScheduleDependency} from '../../db/schedule-dependency';
import {saveContentRole} from '../../db/content-role-workflow';
import {monthlyScheduleInput,claimMonthlySchedule} from '../../db/monthly-plans';
import {workflowErrorResponse} from '../../db/workflow-api';
import {saveOperationSetup} from '../../db/operation-setup';
import {readTaxonomy} from '../../db/taxonomy-store';
import {isPromotionType} from '../../db/operation-types';
import type { APIRoute } from 'astro';
import { getDb } from '../../db/client';
import {
  operationsContent,
  operationsContentSchedule,
  operationsContentVersion,
} from '../../db/schema';
import {
  createPostSchemas,
  issuesByField,
  newPostInputFromForm,
} from '../../db/validation';

export const prerender = false;

export const POST: APIRoute = async ({ request, redirect, url, locals }) => {
  const origin = request.headers.get('origin');
  if (!origin || origin !== url.origin) return new Response(unsafeSubmissionMessage, { status: 403 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ message: '请求必须使用有效的表单格式。' }, { status: 400 });
  }
  const taxonomy=await readTaxonomy(getDb()),input=newPostInputFromForm(form);
  if(!input.operationType){const configured=taxonomy.subjectCategories.find(c=>c.subjectId===input.subjectId&&c.id===input.categoryId);if(configured){input.operationType=configured.defaultOperationType;input.isPromoted=isPromotionType(configured.defaultOperationType);}}
  const result = createPostSchemas(taxonomy).newPostSchema.safeParse(input);
  const wantsJson = request.headers.get('accept')?.includes('application/json');
  if (!result.success) {
    return Response.json({ message: '请检查标记的字段。', fields: issuesByField(result.error.issues) }, { status: 422 });
  }

  try {
    if(result.data.operationType==='promotion_then_continuous'&&!result.data.finalReviewOn)return Response.json({message:'请选择最终复盘日期。',fields:{finalReviewOn:'请选择最终复盘日期。'}},{status:422});
    const promotionStatus = result.data.isPromoted ? 'pending' : 'none';
    const created = await getDb().transaction(async (transaction) => {
      const [content] = await transaction.insert(operationsContent).values({}).returning({ id: operationsContent.id });
      const [version] = await transaction.insert(operationsContentVersion).values({
        contentId: content.id,
        versionNumber: 0,
        workType: 'new',
        contentName: result.data.contentName,
        subjectId: result.data.subjectId,
        categoryId: result.data.categoryId,
        projectDocUrl: result.data.projectDocUrl,
      }).returning({ id: operationsContentVersion.id });
      const [schedule] = await transaction.insert(operationsContentSchedule).values({
        contentVersionId: version.id,
        syncToMoments: result.data.syncToMoments,
        isPromoted: result.data.isPromoted,
        promotionStatus,
        plannedPublishAt: result.data.plannedPublishAt,
        actualPublishAt: null,
        completionStatus: 'pending',
        delayReason: null,
      }).returning({ id: operationsContentSchedule.id });
      await saveOperationSetup(transaction,schedule.id,result.data,locals.user!.username);
      await saveContentRole(transaction,schedule.id,result.data,locals.user!.username);
      await saveScheduleDependency(transaction,schedule.id,result.data.plannedPublishAt,result.data,locals.user!);
      await claimMonthlySchedule(transaction,monthlyScheduleInput(form),schedule.id,locals.user!.username,true);
      return schedule;
    });
    return wantsJson ? Response.json({ ok: true, id: created.id, version: 0 }, { status: 201 }) : redirect('/business/operations-schedule?created=1', 303);
  } catch (error) {
    console.error('operations content insert failed', error);
    return workflowErrorResponse(error);
  }
};
