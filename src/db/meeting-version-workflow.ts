import {lockWriteResources} from './collaboration';
import {weeklyEditor,checkWeeklyRecords,validWeeklyDecision} from './weekly-post-review';
import {weeklyPostStart,postTasks,decisionCards,weeklyCutoff} from './weekly-post';
import {unchangedContentMessage,weeklyDeadlineMessage,staleRecordMessage} from './business-messages';
import {StaleWriteError} from './schedule-workflow';
/** 定稿修订只合并文字；回溯在原生效日前原子撤销，并保留失效版本。 */
import {checkMonthlyPlan,publishMonthlyPlan,lockReferencedMonthlyPlan,readReferencedMonthlyPlan} from './monthly-plans';
import {assertMeetingMutable} from './monthly-arrangement';
import {readMonthlyMeeting,preserveMonthlyMeetingIdentity} from './monthly-meeting';
import {and,eq,desc} from 'drizzle-orm';
import type {Database} from './client';
import type {Transaction} from './schedule-workflow';
import {WorkflowError} from './schedule-workflow';
import {discussionSchema,mergeDiscussion} from './meeting-discussion';
import {meetingDiscussionKey} from './meeting-discussion-values';
import {meetingEffectiveOn,meetingArrangementsExpired,latestValidMeetingVersion,activeMeetingDraft,meetingVersionDraft} from './meeting-version-rules';
import {meetingFinalizationIssue} from './meeting-finalization';
import {readPromotionContext,lockPromotionWorkflow} from './promotion-pauses';
import {promotionStateOn} from './promotion-state.mjs';
import {shanghaiDateKey} from './promotion-rules.mjs';
import {meetingNextDecision} from './meeting-decision-rules.mjs';
import {sourceHash} from './meeting-weekly-material';
import {operationsReviewMeeting as meetings,operationsReviewMeetingVersion as versions,operationsReviewActionItem as items,operationsReviewActionProgress as progress} from './schema';
const clone=<T>(value:T):T=>structuredClone(value);
const same=(a:any,b:any)=>sourceHash(a)===sourceHash(b);
const canonicalDecisions=(snapshot:any)=>({...Object.fromEntries((snapshot.generated?.meetingDecisions??[]).map((d:any)=>[d.campaignId,d.action==='restart_testing'?'restart_testing':d.targetStatus])),...snapshot.draft.promotionDecisions});
export async function persistMeetingIssues(tx:Transaction,meetingId:string,issues:any[],sourceIssues:any[],actor:string,changedOnly=false){
 const persisted:any[]=[],effects:any[]=[];
 for(const issue of issues){
  const prior=issue.id?sourceIssues.find(i=>i.id===issue.id):undefined;
  if(changedOnly&&prior&&same(prior,issue)){persisted.push(issue);continue;}
  if(!issue.problem.trim())throw new WorkflowError('请补充事项的问题，或删除新增空行。',422);
  const [beforeItem]=issue.id?await tx.select().from(items).where(eq(items.id,issue.id)).for('update'):[];
  const [beforeProgress]=issue.id?await tx.select().from(progress).where(and(eq(progress.itemId,issue.id),eq(progress.meetingId,meetingId))):[];
  const itemPatch=changedOnly&&prior?{...(issue.problem!==prior.problem?{problem:issue.problem.trim()}:{}),...(issue.status!==prior.status?{status:issue.status,resolvedMeetingId:issue.status==='resolved'?meetingId:null}:{})}:{problem:issue.problem.trim(),status:issue.status,resolvedMeetingId:issue.status==='resolved'?meetingId:null};
  const [afterItem]=beforeItem?Object.keys(itemPatch).length?await tx.update(items).set({...itemPatch,updatedAt:new Date()}).where(eq(items.id,beforeItem.id)).returning():[beforeItem]:await tx.insert(items).values({problem:issue.problem.trim(),status:issue.status,createdMeetingId:meetingId,resolvedMeetingId:issue.status==='resolved'?meetingId:null}).returning();
  const [afterProgress]=await tx.insert(progress).values({itemId:afterItem.id,meetingId,conclusion:issue.conclusion.trim()||'本周暂无新进展',statusSnapshot:issue.status,recordedByLabel:actor}).onConflictDoUpdate({target:[progress.itemId,progress.meetingId],set:{conclusion:issue.conclusion.trim()||'本周暂无新进展',statusSnapshot:issue.status,recordedByLabel:actor}}).returning();
  effects.push({beforeItem:beforeItem??null,beforeProgress:beforeProgress??null,afterItem,afterProgress});persisted.push({...issue,id:afterItem.id});
 }
 return {persisted,effects};
}
async function undoEffects(tx:Transaction,meetingId:string,effects:any[]){
 for(const effect of [...effects].reverse()){
  if(effect.type==='meeting_decisions_reset')continue;
  const [live]=await tx.select().from(items).where(eq(items.id,effect.afterItem.id)).for('update');
  const [liveProgress]=await tx.select().from(progress).where(and(eq(progress.itemId,effect.afterItem.id),eq(progress.meetingId,meetingId)));
  const other=await tx.select().from(progress).where(eq(progress.itemId,effect.afterItem.id));
  if(!same(live,effect.afterItem)||!same(liveProgress,effect.afterProgress)||other.some(p=>p.meetingId!==meetingId&&new Date(p.createdAt)>new Date(effect.afterProgress.createdAt)))throw new WorkflowError('这条事项已有后续更新，当前不能恢复旧版本。请在最新版本中核对并修订事项。');
  if(effect.beforeProgress){const {id,createdAt,...values}=effect.beforeProgress;await tx.update(progress).set(values).where(eq(progress.id,liveProgress.id));}
  else await tx.delete(progress).where(eq(progress.id,liveProgress.id));
  if(effect.beforeItem){const {id,createdAt,updatedAt,...values}=effect.beforeItem;await tx.update(items).set({...values,updatedAt:new Date(updatedAt)}).where(eq(items.id,id));}
  else {if(other.some(p=>p.meetingId!==meetingId))throw new WorkflowError('后续会议已引用这条事项，当前不能恢复旧版本。请到最新会议核对该事项。');await tx.delete(items).where(eq(items.id,effect.afterItem.id));}
 }
}
export async function reviseMeetingVersion(db:Database,meetingId:string,payload:any,actor:string,at?:Date,automatic=false){
 return db.transaction(async tx=>{
  if(automatic)await lockWriteResources(tx,['meeting:'+meetingId]);
  await lockPromotionWorkflow(tx);
  await assertMeetingMutable(tx,meetingId);
  const now=at??new Date();
  const [meeting]=await tx.select().from(meetings).where(eq(meetings.id,meetingId)).for('update');
  if(!meeting)throw new WorkflowError('会议不存在。',404);
  // 普通文字草稿按最后保存生效；最终封存另按首轮排期结构核对。
  if(payload.action==='finalize_version_draft'&&meeting.meetingType!=='monthly'&&payload.expectedUpdatedAt!==meeting.updatedAt.toISOString())throw new StaleWriteError(staleRecordMessage("这场会议"));
  const all=await tx.select().from(versions).where(eq(versions.meetingId,meetingId)).orderBy(desc(versions.versionNumber));
  if(!['save_version_draft','finalize_version_draft','rollback_version'].includes(payload.action))throw new WorkflowError('例会流程已更新。请先保留需要的输入，再刷新页面继续。',409);
  const current=latestValidMeetingVersion(all),active=activeMeetingDraft(all),source=all.find(v=>v.id===payload.sourceVersionId);
  if(!current||!source||source.lifecycleStatus==='draft'||source.invalidatedAt||(source.snapshot as any).schemaVersion!==4)throw new WorkflowError('这份会议版本不能直接修改或恢复，请打开最新版本继续编辑。');
  const effectiveOn=meetingEffectiveOn(meeting,all),expired=meetingArrangementsExpired(effectiveOn,now),versionNumber=Math.max(...all.map(v=>v.versionNumber))+1;
  const managed=meeting.meetingType==='weekly'&&effectiveOn>=weeklyPostStart&&(current.snapshot as any).finalizationStage==='pre';
  if(automatic&&(!managed||!expired||payload.action!=='finalize_version_draft'||payload.stage!=='post'||meeting.updatedAt.getTime()>=weeklyCutoff(effectiveOn)||await weeklyEditor(tx,meetingId,now)))throw new WorkflowError('本场已更新、仍在编辑或未到检查时间。');
  if(managed&&payload.expectedUpdatedAt!==meeting.updatedAt.toISOString())throw new StaleWriteError(staleRecordMessage('这场会议'));
  const updatedAt=new Date(Math.max(now.getTime(),meeting.updatedAt.getTime()+1));
  if(payload.action==='rollback_version'){
   if(expired)throw new WorkflowError(weeklyDeadlineMessage(effectiveOn,'restore'),422);
   if(active)throw new WorkflowError('这场会议还有未完成的草稿。请先完成该草稿，再恢复历史版本。');
   if(!payload.confirmed||source.id===current.id)throw new WorkflowError('请先确认要回溯的历史版本。',422);
   const affected=all.filter(v=>!v.invalidatedAt&&v.versionNumber>source.versionNumber);
   for(const v of affected){if(!v.businessEffects&&(v.snapshot as any).finalizationStage==='post'&&(v.snapshot as any).draft?.issues?.length)throw new WorkflowError('该历史版本缺少事项回溯记录，无法安全撤销。');await undoEffects(tx,meetingId,v.businessEffects??[]);}
   const snapshot:any=clone(source.snapshot);snapshot.finalizationStage='pre';delete snapshot.decisionPolicy;snapshot.decisionEffectiveOn=effectiveOn;snapshot.generated.meetingDecisions=[];snapshot.draft={...snapshot.draft,workflowVersion:6,finalizationStage:'pre',promotionDecisions:{},arrangementsRequireConfirmation:true,hasRevisionDraft:false};
   const [created]=await tx.insert(versions).values({meetingId,versionNumber,lifecycleStatus:'draft',snapshot,sourceVersionId:source.id,versionKind:'rollback',businessEffects:[{type:'meeting_decisions_reset',effectiveOn,at:now.toISOString()}],changeSummary:`回溯至 V${source.versionNumber}，待重新会后定稿`,updatedAt}).returning();
   for(const v of affected)await tx.update(versions).set({invalidatedAt:now,invalidatedByVersionId:created.id}).where(eq(versions.id,v.id));
   await tx.update(meetings).set({currentVersionNumber:source.versionNumber,draftSnapshot:snapshot.draft,updatedAt,status:'completed'}).where(eq(meetings.id,meetingId));
   return {versionNumber,versionId:created.id,stage:'pre',lifecycleStatus:'draft',updatedAt:updatedAt.toISOString(),edit:true};
  }
  if(source.id!==current.id)throw new WorkflowError('你正在查看历史版本。需要修改时，请打开这场会议的最新版本。');
  if(active&&(active.sourceVersionId!==source.id||payload.draftVersionId!==active.id))throw new WorkflowError(`已有 V${active.versionNumber} 草稿。请从例会总览打开该草稿继续编辑。`);
  const parsed=discussionSchema.safeParse(payload.discussion);
  if(!parsed.success||payload.draft)throw new WorkflowError('修订内容格式不正确，输入已保留。',422);
  const originalSnapshot:any=clone(source.snapshot);originalSnapshot.draft=meetingVersionDraft(originalSnapshot,meeting.draftSnapshot);
  // 旧定稿可能早于事项编号回写；首次开草稿时固定原事项身份，后续编辑不能改变比较基线。
  if((active?.snapshot as any)?.revisionSourceIssues)originalSnapshot.draft.issues=clone((active!.snapshot as any).revisionSourceIssues);
  const original=canonicalDecisions(originalSnapshot);
  const baseline:any=clone(active?.snapshot??originalSnapshot);baseline.draft=meetingVersionDraft(baseline,meeting.draftSnapshot);
  baseline.draft.promotionDecisions=active?canonicalDecisions(baseline):original;
  const draft=mergeDiscussion(baseline,parsed.data,source.id);
  preserveMonthlyMeetingIdentity(meeting,draft);
  if(expired&&!managed&&!same(original,draft.promotionDecisions))throw new WorkflowError(weeklyDeadlineMessage(effectiveOn,'arrangements'),422);
  const finalizing=payload.action==='finalize_version_draft';
  if(draft.monthlyPlan){const plan=await checkMonthlyPlan(tx,draft.monthlyPlan,finalizing&&payload.stage==='post');if(plan.meetingId!==meeting.id)throw new WorkflowError('月计划与会议不匹配。',422);}
  const stage=finalizing?payload.stage:baseline.finalizationStage;
  if(!['pre','post'].includes(stage)||originalSnapshot.finalizationStage==='post'&&stage!=='post'&&active?.versionKind!=='rollback')throw new WorkflowError('请使用当前版本对应的定稿阶段。',422);
  const firstPost=stage==='post'&&(originalSnapshot.finalizationStage!=='post'||active?.versionKind==='rollback');
  // 草稿可直接同号定稿，会前转会后也可维持原方案；其余新修订必须真正改过内容。
  if(!active&&!firstPost&&meetingDiscussionKey({...originalSnapshot.draft,promotionDecisions:original})===meetingDiscussionKey(draft))throw new WorkflowError(unchangedContentMessage,422);
  if(managed&&finalizing&&expired&&!firstPost)throw new WorkflowError('已到会后定稿时间，请保存草稿或完成会后定稿。',422);
  if(finalizing&&firstPost&&expired&&!managed&&!(draft.monthlySchemaVersion&&(baseline.generated.monthly?.layoutVersion===2||draft.monthlyRefreshFingerprint)))throw new WorkflowError(weeklyDeadlineMessage(effectiveOn,'post'),422);
  if(finalizing&&draft.issues.some(i=>!i.problem.trim()))throw new WorkflowError('请补充事项的问题，或删除新增空行。',422);
  if(finalizing){const issue=meetingFinalizationIssue(draft,stage,[],baseline.generated.monthly?.layoutVersion===2||!!draft.monthlyRefreshFingerprint);if(issue)throw new WorkflowError(issue.message,422);}
  const targetNumber=active?.versionNumber??versionNumber;
  const snapshot:any={...baseline,draft:{...draft,workflowVersion:6,hasRevisionDraft:false,finalizationStage:stage},finalizationStage:stage,decisionEffectiveOn:effectiveOn};
  if(!finalizing)snapshot.revisionSourceIssues=clone(originalSnapshot.draft.issues);else delete snapshot.revisionSourceIssues;
  snapshot.generated=clone(baseline.generated);delete snapshot.decisionPolicy;
  if(meeting.meetingType==='monthly')snapshot.generated.monthly=await readMonthlyMeeting(tx,meeting);
  else if(draft.monthlyRefreshFingerprint&&draft.monthlyRefreshFingerprint!==baseline.generated.monthly?.fingerprint){snapshot.generated.monthly=await readMonthlyMeeting(tx,meeting);}
  if(snapshot.generated.monthly?.layoutVersion===2){snapshot.generated.promotions=[];snapshot.generated.nonPromotions=[];snapshot.generated.meetingDecisions=[];}
  if(finalizing&&snapshot.generated.monthly?.operations.missingRows.length)throw new WorkflowError('本月推广日度仍有缺项，请先补齐。',422);
  if(draft.monthlyPlanReference&&!same(draft.monthlyPlanReference,originalSnapshot.draft.monthlyPlanReference))snapshot.generated.monthlyPlanExecution=await readReferencedMonthlyPlan(tx,draft.monthlyPlanReference,now);
  const arrangementChanged=!same(original,draft.promotionDecisions);
  if(finalizing&&stage==='post'&&snapshot.generated.monthly?.layoutVersion!==2&&(firstPost||arrangementChanged)){
   if(expired&&!managed)throw new WorkflowError(weeklyDeadlineMessage(effectiveOn,'arrangements'),422);
   const context=await readPromotionContext(tx),today=shanghaiDateKey(now),decisions:any[]=[];
   const cards=snapshot.generated.promotions??[];
   const checks=managed?checkWeeklyRecords(context,cards,effectiveOn):{};
   if(managed){
    const [task]=postTasks(draft,cards,effectiveOn,checks);
    if(task)throw new WorkflowError(task.label+' '+task.why+'。请核对后再定稿。',422);
    snapshot.postMethod=automatic?'automatic':expired?'completed':'manual';
    if(expired){
     for(const issue of draft.issues){
      if(!issue.id)continue;
      const [live]=await tx.select().from(items).where(eq(items.id,issue.id)).for('update');
      if(!live||live.updatedAt>(source.finalizedAt??source.createdAt))throw new WorkflowError('事项已有后续更新，请先核对事项。');
     }
    }
   }
   for(const card of managed?decisionCards(cards):cards){
    if(card.testCycleEndedOn||decisions.some(d=>d.campaignId===card.campaignId))continue;
    if(managed){
     const check=checks[card.campaignId];
     if(check.closed)continue;
     const target=draft.promotionDecisions?.[card.campaignId];
     if(!target||!validWeeklyDecision(context,card,effectiveOn,target))throw new WorkflowError(card.contentName+' 的安排与后续记录冲突，请先核对推广记录。',422);
     decisions.push({id:meetingId+':'+card.campaignId+':'+effectiveOn,campaignId:card.campaignId,scheduleId:card.scheduleId,effectiveOn,targetStatus:target==='restart_testing'?'testing':target,...(target==='restart_testing'?{action:'restart_testing'}:{}),stageType:check.stage,meetingId,versionNumber:targetNumber,label:meeting.name});
     continue;
    }
    const campaign=context.campaigns.find(c=>c.id===card.campaignId),state=campaign&&promotionStateOn(campaign,context,today);
    if(!state?.currentStage)continue;
    const target=draft.promotionDecisions?.[card.campaignId]??((draft as any).arrangementsRequireConfirmation?undefined:state?.currentStatus);
    const next=target&&meetingNextDecision(state.currentStatus,target);
    if(!next)throw new WorkflowError(card.contentName+' 的下一步需要重新确认。',422);
    if(context.metrics.some(m=>m.campaignId===card.campaignId&&m.metricDate>=effectiveOn)||context.meetingDecisions.some(d=>d.campaignId===card.campaignId&&d.effectiveOn===effectiveOn&&d.meetingId!==meetingId))throw new WorkflowError('生效日期已有指标或其他会议决定，请核对后处理。');
    decisions.push({id:meetingId+':'+card.campaignId+':'+effectiveOn,campaignId:card.campaignId,scheduleId:card.scheduleId,effectiveOn,targetStatus:target==='restart_testing'?'testing':target,...(target==='restart_testing'?{action:'restart_testing'}:{}),stageType:state.currentStage,meetingId,versionNumber:targetNumber,label:meeting.name});
   }
   snapshot.generated.meetingDecisions=decisions;snapshot.draft.arrangementsRequireConfirmation=false;
  }
  if(stage==='post'&&!firstPost&&!arrangementChanged)snapshot.decisionPolicy='inherit';
  let businessEffects:any[]=(active?.businessEffects??[]).filter((e:any)=>e.type==='meeting_decisions_reset');
  if(finalizing&&stage==='post'){const result=await persistMeetingIssues(tx,meetingId,draft.issues,firstPost?[]:originalSnapshot.draft.issues,actor,!firstPost);snapshot.draft.issues=result.persisted;businessEffects.push(...result.effects);}
  const lifecycleStatus=finalizing?'finalized':'draft';
  const values={snapshot,lifecycleStatus,businessEffects,updatedAt,pdfStatus:finalizing&&stage==='post'?'pending':null,changeSummary:`${stage==='pre'?'会前':'会后'} V${targetNumber}${finalizing?'定稿':'草稿'} · 修订自 V${source.versionNumber}`,finalizedByLabel:finalizing?actor:null,finalizedAt:finalizing?now:null};
  const [created]=active?await tx.update(versions).set(values).where(eq(versions.id,active.id)).returning():await tx.insert(versions).values({...values,meetingId,versionNumber:targetNumber,sourceVersionId:source.id,versionKind:'revision'}).returning();
  if(finalizing&&stage==='post'){
   if(draft.monthlyPlan){snapshot.draft.monthlyPlan=await publishMonthlyPlan(tx,draft.monthlyPlan,meeting.id,created.id,actor,now);}
   if(draft.monthlyPlanReference&&(firstPost||!same(draft.monthlyPlanReference,originalSnapshot.draft.monthlyPlanReference)))snapshot.generated.monthlyPlanExecution=await lockReferencedMonthlyPlan(tx,draft.monthlyPlanReference,created.id,now);
   await tx.update(versions).set({snapshot}).where(eq(versions.id,created.id));
  }
  await tx.update(meetings).set({...(finalizing?{currentVersionNumber:targetNumber,finalizedAt:now}:{}),draftSnapshot:snapshot.draft,updatedAt,status:'completed'}).where(eq(meetings.id,meetingId));
  return {versionNumber:targetNumber,versionId:created.id,stage,lifecycleStatus,updatedAt:updatedAt.toISOString()};
 },{isolationLevel:automatic||payload.stage==='post'?'read committed':'repeatable read'});
}
