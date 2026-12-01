import {unsafeSubmissionMessage} from '../../../../../db/business-messages';
import {WorkflowError} from '../../../../../db/schedule-workflow';
import {canCreateRevision,contentRevisionStates} from '../../../../../db/content-version-rules';
import {workflowErrorResponse} from '../../../../../db/workflow-api';
import {validReviewDate} from '../../../../../db/non-promotion-nodes';
import {isPromotionType} from '../../../../../db/operation-types';
import {readPostSchemas} from '../../../../../db/taxonomy-store';
import {saveScheduleDependency} from '../../../../../db/schedule-dependency';
import type { APIRoute } from 'astro';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '../../../../../db/client';
import { lockPromotionWorkflow, readPromotionContext } from '../../../../../db/promotion-pauses';
import {
  operationsContent,
  operationsContentSchedule,
  operationsContentVersion,
  operationsPromotionCampaign,
  operationsPromotionStage,
  operationsPromotionWaitRange,
} from '../../../../../db/schema';
import { promotionStateOn } from '../../../../../db/promotion-state.mjs';
import { shanghaiDateKey } from '../../../../../db/promotion-rules.mjs';
import {
  issuesByField,
  revisionInputFromForm,
} from '../../../../../db/validation';

export const prerender = false;

export const POST: APIRoute = async ({ locals, params, request, url }) => {
  const origin = request.headers.get('origin');
  if (!origin || origin !== url.origin) return new Response(unsafeSubmissionMessage, { status: 403 });
  if (!params.sourceVersionId) return Response.json({ message: '缺少来源版本。' }, { status: 400 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ message: '请求必须使用有效的表单格式。' }, { status: 400 });
  }
  const result = (await readPostSchemas(getDb())).revisionSchema.safeParse(revisionInputFromForm(form));
  if (!result.success) {
    return Response.json({ message: '请检查标记的字段。', fields: issuesByField(result.error.issues) }, { status: 422 });
  }

  try {
    const created = await getDb().transaction(async (transaction) => {
      await lockPromotionWorkflow(transaction);
      const [source] = await transaction.select({
        id: operationsContentVersion.id,
        contentId: operationsContentVersion.contentId,
        versionNumber: operationsContentVersion.versionNumber,
      }).from(operationsContentVersion)
        .where(eq(operationsContentVersion.id, params.sourceVersionId!))
        .limit(1);
      if (!source) return { kind: 'missing' as const };
      const [post]=await transaction.select().from(operationsContent).where(eq(operationsContent.id,source.contentId));
      if(post.operationType){result.data.isPromoted=isPromotionType(post.operationType);result.data.operationType=post.operationType;}

      const [sourceSchedule] = await transaction.select({
        id: operationsContentSchedule.id,
        actualPublishAt: operationsContentSchedule.actualPublishAt,
        cancelledAt: operationsContentSchedule.cancelledAt,
        finalReviewOn: operationsContentSchedule.finalReviewOn,
        promotionStatus: operationsContentSchedule.promotionStatus,
      }).from(operationsContentSchedule).where(and(
        eq(operationsContentSchedule.id, result.data.sourceScheduleId),
        eq(operationsContentSchedule.contentVersionId, source.id),
      )).limit(1);
      if (!sourceSchedule) return { kind: 'missing-schedule' as const };
      if (sourceSchedule.cancelledAt) return { kind: 'cancelled-source' as const };

      const versionRows = await transaction.select({id:operationsContentVersion.id,contentId:operationsContentVersion.contentId,versionNumber:operationsContentVersion.versionNumber,activeScheduleId:operationsContentSchedule.id})
        .from(operationsContentVersion)
        .leftJoin(operationsContentSchedule,and(eq(operationsContentSchedule.contentVersionId,operationsContentVersion.id),isNull(operationsContentSchedule.cancelledAt)))
        .where(eq(operationsContentVersion.contentId, source.contentId));
      const state=contentRevisionStates(versionRows,versionRows.filter(version=>version.activeScheduleId)).get(source.contentId)!;
      if (!canCreateRevision({actualPublishAt:sourceSchedule.actualPublishAt,isLatestActiveVersion:state.latestActiveVersionId===source.id})) {
        if(!sourceSchedule.actualPublishAt)return {kind:'unpublished-source' as const};
        return { kind: 'outdated-source' as const, latestVersionNumber: state.latestActiveVersionNumber };
      }
      const finalReviewOn=result.data.finalReviewOn??sourceSchedule.finalReviewOn;
      if(post.operationType==='promotion_then_continuous'&&(!finalReviewOn||!validReviewDate(finalReviewOn)||finalReviewOn<shanghaiDateKey(result.data.plannedPublishAt)))throw new WorkflowError('请重新选择不早于新版应发日期的最终复盘日期。',422);
      const nextVersionNumber = state.nextVersionNumber;

      const [activeCampaign] = await transaction.select({
        id: operationsPromotionCampaign.id,
        currentStage: operationsPromotionCampaign.currentStage,
        currentStatus: operationsPromotionCampaign.currentStatus,
        startedOn: operationsPromotionCampaign.startedOn,
        initialStage: operationsPromotionCampaign.initialStage,
        endedOn: operationsPromotionCampaign.endedOn,
      }).from(operationsPromotionCampaign)
        .where(eq(operationsPromotionCampaign.scheduleId, sourceSchedule.id))
        .orderBy(desc(operationsPromotionCampaign.createdAt))
        .limit(1);
      let plannedEnd: { currentStatus: string; endedOn: string | null } | null = null;
      if (activeCampaign) {
        const ranges = await transaction.select().from(operationsPromotionWaitRange).where(eq(operationsPromotionWaitRange.campaignId, activeCampaign.id));
        if (ranges.length) {
          const state = promotionStateOn(activeCampaign, await readPromotionContext(transaction));
          if (state?.currentStage) return { kind: 'waiting-plan' as const };
          if (state) plannedEnd = state;
        }
      }
      const sourceClosingStatus = plannedEnd?.currentStatus ?? (sourceSchedule.promotionStatus === 'testing'
        ? 'test_discarded'
        : sourceSchedule.promotionStatus === 'scaling' || (sourceSchedule.promotionStatus === 'waiting_action' && activeCampaign?.currentStage === 'scaling')
          ? 'formal_discarded'
          : sourceSchedule.promotionStatus === 'waiting_action'
            ? 'test_discarded'
          : sourceSchedule.promotionStatus);
      if (sourceClosingStatus !== sourceSchedule.promotionStatus) {
        await transaction.update(operationsContentSchedule)
          .set({ promotionStatus: sourceClosingStatus, updatedAt: new Date() })
          .where(eq(operationsContentSchedule.id, sourceSchedule.id));
        if (activeCampaign?.currentStage) {
          const endedOn = plannedEnd?.endedOn ?? shanghaiDateKey(new Date());
          await transaction.update(operationsPromotionStage).set({
            endedOn,
            outcome: sourceClosingStatus,
            updatedAt: new Date(),
          }).where(and(
            eq(operationsPromotionStage.campaignId, activeCampaign.id),
            eq(operationsPromotionStage.stageType, activeCampaign.currentStage),
            isNull(operationsPromotionStage.endedOn),
          ));
          await transaction.update(operationsPromotionCampaign).set({
            currentStage: null,
            currentStatus: sourceClosingStatus,
            endedOn,
            updatedAt: new Date(),
          }).where(eq(operationsPromotionCampaign.id, activeCampaign.id));
        }
      }

      const [version] = await transaction.insert(operationsContentVersion).values({
        contentId: source.contentId,
        versionNumber: nextVersionNumber,
        sourceVersionId: source.id,
        workType: 'revision',
        contentName: result.data.contentName,
        subjectId: result.data.subjectId,
        categoryId: result.data.categoryId,
        revisionSummary: result.data.revisionSummary,
        projectDocUrl: result.data.projectDocUrl,
      }).returning({ id: operationsContentVersion.id });

      const promotionStatus = result.data.isPromoted ? 'pending' : 'none';
      const [schedule] = await transaction.insert(operationsContentSchedule).values({
        contentVersionId: version.id,finalReviewOn:post.operationType==='promotion_then_continuous'?finalReviewOn:null,
        syncToMoments: result.data.syncToMoments,
        isPromoted: result.data.isPromoted,
        promotionStatus,
        plannedPublishAt: result.data.plannedPublishAt,
        actualPublishAt: null,
        completionStatus: 'pending',
        delayReason: null,
      }).returning({ id: operationsContentSchedule.id });
      await saveScheduleDependency(transaction,schedule.id,result.data.plannedPublishAt,result.data,locals.user!);
      await transaction.update(operationsContent).set({ updatedAt: new Date() })
        .where(eq(operationsContent.id, source.contentId));
      return { kind: 'created' as const, scheduleId: schedule.id, versionNumber: nextVersionNumber };
    });

    if (created.kind === 'waiting-plan') return Response.json({ message: '该版本仍有待定安排，请先在历史总览明确结束或淘汰原版本，再创建改帖。' }, { status: 409 });
    if (created.kind === 'missing') return Response.json({ message: '没有找到来源版本。' }, { status: 404 });
    if (created.kind === 'unpublished-source') return Response.json({ code:'SOURCE_NOT_PUBLISHED', message:'请先完成原帖发布登记，再创建改帖。' }, { status:422 });
    if (created.kind === 'missing-schedule') return Response.json({ message: '来源排期与版本不匹配。' }, { status: 409 });
    if (created.kind === 'cancelled-source') return Response.json({ message: '来源排期已取消，请从最新有效的已发布版本创建改帖。' }, { status: 409 });
    if (created.kind === 'outdated-source') {
      return Response.json({ message: `该帖子已有 V${created.latestVersionNumber}，请从最新版本发起改帖。` }, { status: 409 });
    }
    return Response.json({ ok: true, id: created.scheduleId, version: created.versionNumber }, { status: 201 });
  } catch (error) {
    const postgresError = error as { code?: string };
    if (postgresError.code === '23505') {
      return Response.json({ message: '该帖子已产生更新版本，请刷新后再发起改帖。' }, { status: 409 });
    }
    if(error instanceof WorkflowError)return workflowErrorResponse(error);
    console.error('operations revision insert failed', error);
    return Response.json({ message: '数据库暂时不可用，请稍后重试。' }, { status: 503 });
  }
};
