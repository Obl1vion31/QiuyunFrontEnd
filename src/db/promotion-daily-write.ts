import {savePromotionDecisionBudget} from './promotion-budget';
import type {OperationsUser} from '../auth/permissions';
import {requestUsedMessage,staleRecordMessage} from './business-messages';
import {juguangDailyChanges} from '../integrations/juguang-daily';
import {StaleWriteError} from './schedule-workflow';
import {requireVersionNote,fillInitialVersionNote} from './note-identities';
import {noteIdOn} from './note-identity-rules';
import {syncContinuousCheckpoints} from './continuous-schedule';
import {testingCycleOn} from './promotion-cycles.mjs';
/** 单条与批量复盘共用同一事务写入，调用方持有推广工作流锁。 */
import { asc, eq, sql } from 'drizzle-orm';
import {meetingDecisionOn,meetingReviewDecision} from './meeting-decision-rules.mjs';
import type { z } from 'zod';
import { promotionDailySchema } from './promotion-validation';
import { normalizePromotionActualStatus, promotionNextOptions, promotionActualLabels } from './promotion-successors.mjs';
import { promotionSnapshot, timelineFingerprint } from './promotion-timeline';
import { operationsContent, operationsContentSchedule, operationsContentVersion, operationsPromotionCampaign, operationsPromotionDailyMetric, operationsPromotionStage, operationsPromotionTimelineAudit } from './schema';
import { readPromotionContext, requireTestReview } from './promotion-pauses';
import { campaignPauseWindows, campaignWaitWindows, promotionStateOn, firstMissingPromotionDate, promotionReplayOptions } from './promotion-state.mjs';
import { nextDateKey, replayPromotionHistory, shanghaiDateKey } from './promotion-rules.mjs';
import {requiredPromotionStage} from './promotion-review-required';
import { WorkflowError, type Transaction } from './schedule-workflow';
export type DailyInput = z.infer<typeof promotionDailySchema>;
export async function writePromotionDaily(transaction: Transaction, data: DailyInput, actor: OperationsUser,
    fingerprintChecked = false, sessionId = '', now = new Date()) {
    const today = shanghaiDateKey(now);
    if (data.metricDate >= today)
        throw new WorkflowError('日度复盘按 T+1 填写，只能保存今天以前的数据。', 422);
    await transaction.execute(
    // Serialize reviews for the same campaign so two dates cannot be finalized out of order.
    sql `select id from operations_promotion_campaign where id = ${data.campaignId} for update`);
    const [campaign] = await transaction.select({
        id: operationsPromotionCampaign.id,
        scheduleId: operationsPromotionCampaign.scheduleId,
        startedOn: operationsPromotionCampaign.startedOn,
        initialStage: operationsPromotionCampaign.initialStage,
        dailyReviewEnabledOn: operationsPromotionCampaign.dailyReviewEnabledOn, endedOn: operationsPromotionCampaign.endedOn,
        currentStage: operationsPromotionCampaign.currentStage,
        currentStatus: operationsPromotionCampaign.currentStatus,
        contentId: operationsContent.id,
        versionId: operationsContentVersion.id,
        platformNoteId: operationsContent.platformNoteId,
    }).from(operationsPromotionCampaign)
        .innerJoin(operationsContentSchedule, eq(operationsPromotionCampaign.scheduleId, operationsContentSchedule.id))
        .innerJoin(operationsContentVersion, eq(operationsContentSchedule.contentVersionId, operationsContentVersion.id))
        .innerJoin(operationsContent, eq(operationsContentVersion.contentId, operationsContent.id))
        .where(eq(operationsPromotionCampaign.id, data.campaignId))
        .limit(1);
    if (!campaign)
        return { kind: 'missing' as const };
    campaign.platformNoteId=noteIdOn((await requireVersionNote(transaction,campaign.versionId)).periods,data.metricDate);
    if (data.requestKey) {
        const [repeat] = await transaction.select().from(operationsPromotionTimelineAudit).where(eq(operationsPromotionTimelineAudit.requestKey, data.requestKey));
        if (repeat) {
            const prior = (repeat.after.metrics as Array<Record<string, unknown>> | undefined)?.find(m => m.id === repeat.after.metricId);
            if (repeat.scheduleId !== campaign.scheduleId || repeat.changedById !== actor.id || repeat.businessDate !== data.metricDate || !prior || prior.campaignId !== data.campaignId || ['spend', 'platformOpenCount', 'actualOpenCount', 'platformLeadCount', 'actualLeadCount'].some(key => Number(prior[key]) !== Number(data[key as 'spend'])) || ['impressionCount','clickCount'].some(key=>data[key as 'impressionCount']!=null&&Number(prior[key])!==Number(data[key as 'impressionCount'])) || prior.reviewDecision !== data.reviewDecision || prior.recordKind !== data.recordKind || prior.stageTypeSnapshot !== data.stageTypeSnapshot || prior.dailyStatus !== data.dailyStatus || (data.actualStatusSnapshot && prior.actualStatusSnapshot !== data.actualStatusSnapshot) || (data.platformNoteId && repeat.after.requestPlatformNoteId && repeat.after.requestPlatformNoteId !== data.platformNoteId) || (prior.note ?? null) !== (data.note ?? null) ||
                (repeat.after.requestTestBudget ?? null) !== (data.testBudget ?? null) || (repeat.after.requestTotalBudget ?? null) !== (data.totalBudget ?? null) ||
                (repeat.after.requestScaleBudget ?? null) !== (data.scaleBudget ?? null))
                throw new WorkflowError(requestUsedMessage);
            return { kind: 'saved' as const, id: String(repeat.after.metricId), nextStatus: String(repeat.after.nextStatus) };
        }
    }
    const before = data.requestKey || data.fingerprint ? await promotionSnapshot(transaction, campaign.scheduleId) : null;
    if (!fingerprintChecked && data.fingerprint && timelineFingerprint(before) !== data.fingerprint)
        throw new StaleWriteError(staleRecordMessage("这篇帖子的推广记录"));
    if (campaign.platformNoteId && data.platformNoteId && campaign.platformNoteId !== data.platformNoteId)
        throw new WorkflowError('已有笔记 ID 不能在每日复盘中覆盖，请使用资料更正入口。', 422);
    if (!campaign.platformNoteId && !data.platformNoteId)
        return { kind: 'note-id-required' as const };
    const allMetrics = await transaction.select().from(operationsPromotionDailyMetric)
        .where(eq(operationsPromotionDailyMetric.campaignId, campaign.id))
        .orderBy(asc(operationsPromotionDailyMetric.metricDate));
    if (allMetrics.some(m => m.metricDate === data.metricDate))
        return { kind: 'duplicate' as const };
    const context = await readPromotionContext(transaction);
    const residual = data.recordKind === 'test_residual';
    const windows = [...campaignPauseWindows(campaign, context), ...campaignWaitWindows(campaign, context), ...context.holds.filter(hold => hold.campaignId === campaign.id)];
    const expectedDate = firstMissingPromotionDate(allMetrics.filter(m => m.recordKind !== 'test_residual'), campaign.startedOn, windows);
    const dailyState = promotionStateOn(campaign, context, data.metricDate);
    const actualStatus = dailyState ? normalizePromotionActualStatus(dailyState.currentStatus, dailyState.currentStage) : null;
    const requiredStage=residual?null:requiredPromotionStage(campaign,context,data.metricDate);
    if(!residual&&!requiredStage&&dailyState?.endedOn&&data.metricDate>dailyState.endedOn)
        return {kind:'not-required' as const};
    const meetingDecision=meetingDecisionOn(context.meetingDecisions,campaign.id,nextDateKey(data.metricDate));
    if(meetingDecision){
        const target=meetingDecision.action==='restart_testing'?'restart_testing':meetingDecision.targetStatus;
        const expected=meetingReviewDecision(actualStatus,target);
        if(!expected)throw new WorkflowError(`${data.metricDate} 是“${promotionActualLabels[actualStatus!]??actualStatus}”，但 ${nextDateKey(data.metricDate)} 的例会安排是“${target==='restart_testing'?'重新开始测试':promotionActualLabels[target]??target}”。请先核对这两天的安排，当前指标未保存。`,422);
        if(data.reviewDecision!==expected)throw new WorkflowError('下一步由例会确定，修改必须填写理由。',422);
    }
    if (residual) {
        if (campaign.currentStatus !== 'test_discarded' || !campaign.endedOn || data.metricDate <= campaign.endedOn || data.stageTypeSnapshot !== 'testing' || data.reviewDecision !== 'test_discarded')
            return { kind: 'invalid-residual' as const };
    }
    else {
        if (data.metricDate !== expectedDate)
            return { kind: 'out-of-order' as const, expectedDate };
        const terminalToday = ['test_discarded','formal_discarded','ended'].includes(actualStatus!);
        if (!requiredStage)
            return { kind: 'closed' as const };
        const expectedDailyStatus = ['testing', 'scaling'].includes(actualStatus!) ? 'active' : 'waiting_action';
        if (data.dailyStatus !== expectedDailyStatus || data.stageTypeSnapshot !== requiredStage || (!terminalToday && !promotionNextOptions(actualStatus!).some(o => o.value === data.reviewDecision)) || (terminalToday && data.reviewDecision !== actualStatus))
            return { kind: 'invalid-decision' as const };
    }
    const sourceStages = await transaction.select().from(operationsPromotionStage).where(eq(operationsPromotionStage.campaignId, campaign.id)).orderBy(asc(operationsPromotionStage.startedOn));
    const sourceStageStartedOn = data.stageTypeSnapshot === 'testing' ? testingCycleOn(campaign,context,data.metricDate)!.startedOn : [...sourceStages.filter(s => s.stageType === 'scaling').map(s => s.startedOn), ...context.stateChanges.filter(c => c.campaignId === campaign.id && c.stageType === 'scaling').map(c => c.businessDate), ...allMetrics.filter(m => m.reviewDecision === 'start_scaling').map(m => nextDateKey(m.metricDate)), ...(campaign.initialStage === 'scaling' ? [campaign.startedOn] : [])].sort()[0] ?? data.metricDate;
    const newFact = { ...data, actualStatusSnapshot: residual ? 'test_discarded' : actualStatus, sourceStageStartedOn };
    const replayed = residual ? null : replayPromotionHistory(campaign.startedOn, [...allMetrics, newFact].sort((a, b) => a.metricDate.localeCompare(b.metricDate)), { ...promotionReplayOptions(campaign, context), asOf: today });
    if (!residual && !replayed)
        return { kind: 'invalid-decision' as const };
    const imported=await juguangDailyChanges(transaction,{id:null,updatedAt:null,campaignId:campaign.id,metricDate:data.metricDate,draftNoteId:data.platformNoteId},data,sessionId);
    if (!campaign.platformNoteId && data.platformNoteId) {
        await fillInitialVersionNote(transaction,campaign.versionId,data.metricDate,data.platformNoteId);
        if(imported.juguangSource)imported.juguangSource={...imported.juguangSource,mappingFingerprint:(await requireVersionNote(transaction,campaign.versionId)).fingerprint};
    }
    const [metric] = await transaction.insert(operationsPromotionDailyMetric).values({
        campaignId: campaign.id,
        metricDate: data.metricDate,
        dailyStatus: residual ? 'waiting_action' : data.dailyStatus,
        actualStatusSnapshot: newFact.actualStatusSnapshot, recordKind: data.recordKind, sourceStageStartedOn,
        stageTypeSnapshot: data.stageTypeSnapshot,
        spend: data.spend.toFixed(2),
        clickRate: null,
        ...imported,
        platformOpenCount: data.platformOpenCount,
        actualOpenCount: data.actualOpenCount,
        platformLeadCount: data.platformLeadCount,
        actualLeadCount: data.actualLeadCount,
        reviewDecision: data.reviewDecision,
        note: data.note ?? null,
        reviewedAt:now,updatedAt:now,
    }).returning({ id: operationsPromotionDailyMetric.id });
    const effectiveOn=nextDateKey(data.metricDate);
    if (!residual && data.reviewDecision==='start_scaling' && actualStatus!=='testing')
        requireTestReview(campaign,context,effectiveOn);
    if (!residual && (effectiveOn >= today || ['start_scaling','restart_testing'].includes(data.reviewDecision))) {
        await savePromotionDecisionBudget(transaction,{
            scheduleId:campaign.scheduleId,action:data.reviewDecision,currentStatus:actualStatus??undefined,
            effectiveOn,testBudget:data.testBudget,totalBudget:data.totalBudget,
        },actor,now);
    }
    const audit = async (nextStatus: string) => { if (data.requestKey)
        await transaction.insert(operationsPromotionTimelineAudit).values({ scheduleId: campaign.scheduleId, requestKey: data.requestKey, businessDate: data.metricDate, action: residual ? 'test_residual' : 'daily_review', reason: data.note || '完成每日复盘', before: before ?? {}, after: { ...await promotionSnapshot(transaction, campaign.scheduleId), metricId: metric.id, nextStatus, requestPlatformNoteId:data.platformNoteId??campaign.platformNoteId, requestTestBudget:data.testBudget, requestTotalBudget:data.totalBudget, requestScaleBudget:data.scaleBudget }, changedById: actor.id, changedByLabel: actor.username }); };
    if (residual) {
        await audit(campaign.currentStatus);
        return { kind: 'saved' as const, id: metric.id, nextStatus: campaign.currentStatus };
    }
    if (!replayed)
        throw new Error('Missing validated lifecycle');
    await transaction.delete(operationsPromotionStage)
        .where(eq(operationsPromotionStage.campaignId, campaign.id));
    for (const stage of replayed.stages) {
        await transaction.insert(operationsPromotionStage).values({ campaignId: campaign.id, ...stage });
    }
    await transaction.update(operationsPromotionCampaign).set({
        currentStage: replayed.currentStage,
        currentStatus: replayed.currentStatus,
        endedOn: replayed.endedOn,
        updatedAt: new Date(),
    }).where(eq(operationsPromotionCampaign.id, campaign.id));
    await transaction.update(operationsContentSchedule).set({
        promotionStatus: replayed.currentStatus,
        updatedAt: new Date(),
    }).where(eq(operationsContentSchedule.id, campaign.scheduleId));
    await syncContinuousCheckpoints(transaction,campaign.scheduleId,actor.username);
    await audit(replayed.currentStatus);
    return { kind: 'saved' as const, id: metric.id, nextStatus: replayed.currentStatus };
}
export function requireDailySaved(saved: Awaited<ReturnType<typeof writePromotionDaily>>) {
    if (saved.kind === 'saved')
        return saved;
    const messages = { 'not-required': '这一天已在推广结束之后，无需补填零值。已有数据仍保留在历史中。', duplicate: '这一天已经完成复盘，请核对后更正原记录。', missing: '没有找到推广活动。', closed: '该推广活动已经结束。', 'note-id-required': '保存日度复盘前，请补填这篇帖子的小红书笔记 ID。', 'invalid-residual': '只允许为测试淘汰活动补录结束日之后的真实残留数据。', 'invalid-decision': '复盘选择与当前推广阶段不匹配。', 'out-of-order': saved.kind === 'out-of-order' ? `请先完成 ${saved.expectedDate} 的日度复盘。` : '' };
    throw new WorkflowError(messages[saved.kind], saved.kind === 'missing' ? 404 : ['note-id-required', 'invalid-residual', 'not-required'].includes(saved.kind) ? 422 : 409);
}
