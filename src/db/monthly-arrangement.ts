import {requestUsedMessage,sealedMeetingMessage,preplanRequiredMessage} from './business-messages';
import {subjectLabel, effectiveCategoryName} from './content-config';
import {readScheduleComparison} from './schedule-baseline';
import type {ScheduleBaseline} from './schedule-baseline';
import {createHash} from 'node:crypto';
import {and,eq,desc,gte,lt,isNull,sql} from 'drizzle-orm';
import type {Database} from './client';
import type {OperationsUser} from '../auth/permissions';
import {requireAdmin} from '../auth/permissions';
import {WorkflowError} from './schedule-workflow';
import {activeBookings} from './schedule-bookings';
import {lockPromotionWorkflow} from './promotion-pauses';
import {adjacentMonth,weekOf,type PlanContent,type PlanGroup} from './monthly-plan-types';
import * as s from './schema';

export class ArrangementError extends WorkflowError {
 constructor(public override readonly code:string,message:string,status=409){super(message,status);}
}
export const dateMonth=(date:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).format(date);
// 预排期从2026-11启用；更早月份沿用历史月排期V0，不补造确认或封存记录。
export const isLegacyScheduleMonth=(month:string)=>month<'2026-11';
const dateKey=(date:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(date);
export async function arrangementRows(db:Database,month:string){
 return db.select({id:s.operationsContentSchedule.id,contentId:s.operationsContentVersion.contentId,versionId:s.operationsContentVersion.id,
  subjectName:subjectLabel(s.operationsSubject.name),categoryName:effectiveCategoryName(s.operationsContentVersion.subjectId,s.operationsContentVersion.categoryId,s.operationsCategory.name),versionNumber:s.operationsContentVersion.versionNumber,name:s.operationsContentVersion.contentName,subjectId:s.operationsContentVersion.subjectId,
  categoryId:s.operationsContentVersion.categoryId,operationType:s.operationsContent.operationType,contentRole:s.operationsContent.contentRole,
  projectDocUrl:s.operationsContentVersion.projectDocUrl,isPromoted:s.operationsContentSchedule.isPromoted,syncToMoments:s.operationsContentSchedule.syncToMoments,
  plannedItemId:sql<string|null>`(select a.item_id from operations_monthly_plan_assignment a join operations_monthly_plan p on p.id=a.plan_id where a.schedule_id=${s.operationsContentSchedule.id} and p.month=${month} limit 1)`,
  plannedAt:s.operationsContentSchedule.plannedPublishAt,actualAt:s.operationsContentSchedule.actualPublishAt})
 .from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentVersion.id,s.operationsContentSchedule.contentVersionId))
 .innerJoin(s.operationsContent,eq(s.operationsContent.id,s.operationsContentVersion.contentId))
 .innerJoin(s.operationsSubject,eq(s.operationsSubject.id,s.operationsContentVersion.subjectId)).leftJoin(s.operationsCategory,eq(s.operationsCategory.id,s.operationsContentVersion.categoryId))
 .where(and(isNull(s.operationsContentSchedule.cancelledAt),gte(s.operationsContentSchedule.plannedPublishAt,new Date(month+'-01T00:00:00+08:00')),lt(s.operationsContentSchedule.plannedPublishAt,new Date(adjacentMonth(month,1)+'-01T00:00:00+08:00'))))
 .orderBy(s.operationsContentSchedule.plannedPublishAt,s.operationsContentSchedule.id);
}
type Plan=typeof s.operationsMonthlyPlan.$inferSelect;
export const arrangementFingerprint=(plan:Plan,rows:Awaited<ReturnType<typeof arrangementRows>>)=>createHash('sha256').update(JSON.stringify({
 revision:plan.revision,content:plan.content,additions:plan.additions,
 rows:rows.map(({actualAt,projectDocUrl,...structure})=>structure)
})).digest('hex');
export async function readArrangement(db:Database,month:string){
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.month,month));
 if(!plan?.firstFinalizedAt&&isLegacyScheduleMonth(month))return {month,stage:'confirmed' as const,legacyV0:true,planId:null,rows:await arrangementRows(db,month),fingerprint:'',preplanned:0,history:[],draftReason:'',comparison:undefined};
 if(!plan)return {month,stage:'closed' as const,legacyV0:false,planId:null,rows:[],fingerprint:'',preplanned:0,history:[],draftReason:'',comparison:undefined};
 const rows=await arrangementRows(db,month);
 return {month,planId:plan.id,legacyV0:false,stage:!plan.firstFinalizedAt?'closed' as const:plan.arrangementStatus,
  rows,fingerprint:arrangementFingerprint(plan,rows),preplanned:plan.content.items.length+plan.additions.reduce((n,b)=>n+b.content.items.length,0),
  comparison:plan.arrangementStatus==='confirmed'?await readScheduleComparison(db,month+'-01',new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),new Date(),'current'):undefined,
  history:plan.arrangementHistory.filter(h=>h.action!=='draft'),draftReason:[...plan.arrangementHistory].reverse().find(h=>h.action==='draft'||h.action==='submit')?.reason??''};
}
export async function assertMeetingMutable(db:Database,meetingId:string){
 const [plan]=await db.select({sealed:s.operationsMonthlyPlan.sealedVersionId}).from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.meetingId,meetingId));
 if(plan?.sealed)throw new ArrangementError('MONTHLY_MEETING_SEALED',sealedMeetingMessage,403);
}
/** 原预排期保留在既有版本；最终基准由管理员看到的首轮实际安排形成。 */
export async function arrangedContent(db:Database,plan:Plan,rows:Awaited<ReturnType<typeof arrangementRows>>):Promise<PlanContent>{
 const original=[...plan.content.items,...plan.additions.flatMap(b=>b.content.items)];
 const groups:PlanGroup[]=structuredClone([...plan.content.groups,...plan.additions.flatMap(b=>b.content.groups)]).map(g=>({...g,quantity:0}));
 const assignments=await db.select().from(s.operationsMonthlyPlanAssignment).where(eq(s.operationsMonthlyPlanAssignment.planId,plan.id));
 // 先为明确关联保留名额，避免按日期排序的未关联帖子抢走后续帖子的来源。
 const reserved=new Map<string,typeof original[number]>();
 for(const row of rows){const link=assignments.find(a=>a.scheduleId===row.id),item=original.find(i=>i.scheduleId===row.id)??original.find(i=>i.id===link?.itemId&&!i.scheduleId);if(item)reserved.set(row.id,item);}
 const used=new Set<string>([...reserved.values()].map(i=>i.id));
 const items=rows.map(row=>{
  const old=reserved.get(row.id)??original.find(i=>!used.has(i.id)&&!i.scheduleId&&groups.some(g=>g.id===i.groupId&&g.subjectId===row.subjectId&&g.categoryId===row.categoryId)&&i.week===weekOf(dateKey(row.plannedAt)))??original.find(i=>!used.has(i.id)&&!i.scheduleId&&groups.some(g=>g.id===i.groupId&&g.subjectId===row.subjectId&&g.categoryId===row.categoryId));
  if(old)used.add(old.id);
  let group=groups.find(g=>g.id===old?.groupId&&g.subjectId===row.subjectId&&g.categoryId===row.categoryId)??groups.find(g=>g.subjectId===row.subjectId&&g.categoryId===row.categoryId);
  if(!group){const id='calendar:'+row.subjectId+':'+row.categoryId;group=groups.find(g=>g.id===id);if(!group){group={id,annualPlanId:null,annualVersion:null,name:row.name,subjectId:row.subjectId,categoryId:row.categoryId!,quantity:0,note:'',reason:'首轮排期核对确认'};groups.push(group);}}
  group.quantity=(group.quantity??0)+1;
  return {id:old?.id??row.id,groupId:group.id,week:weekOf(dateKey(row.plannedAt)),kind:old?.kind??'existing' as const,scheduleId:row.id};
 });
 if(new Set(items.map(i=>i.id)).size!==items.length||new Set(items.map(i=>i.scheduleId)).size!==items.length)throw new WorkflowError('计划名额或排期重复，请重新核对后定稿。',422);
 return {groups,items};
}
export async function changeArrangement(db:Database,id:string,input:{action:'draft'|'submit'|'confirm'|'return';fingerprint:string;requestId:string;reason:string},actor:OperationsUser){
 return db.transaction(async tx=>{
  await lockPromotionWorkflow(tx);
  const [plan]=await tx.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,id)).for('update');
  if(!plan?.firstFinalizedAt)throw new ArrangementError('MONTHLY_PREPLAN_REQUIRED',preplanRequiredMessage(plan?.month??'本月',actor.role),422);
  if(input.action==='confirm'||input.action==='return')requireAdmin(actor);
  if(input.action==='submit'&&actor.role==='admin')input={...input,action:'confirm'};
  const repeat=plan.arrangementHistory.find(h=>h.requestId===input.requestId);
  if(repeat){if(repeat.action!==input.action||repeat.actor!==actor.username||repeat.fingerprint!==input.fingerprint)throw new WorkflowError(requestUsedMessage,422);return readArrangement(tx,plan.month);}
  if(plan.arrangementStatus==='confirmed')throw new ArrangementError('MONTHLY_MEETING_SEALED',sealedMeetingMessage,403);
  if(input.action==='draft'){
   const history:Plan['arrangementHistory']=[...plan.arrangementHistory,{at:new Date().toISOString(),actor:actor.username,action:'draft',reason:input.reason.trim(),requestId:input.requestId,fingerprint:input.fingerprint}];
   await tx.update(s.operationsMonthlyPlan).set({arrangementHistory:history,updatedAt:new Date()}).where(eq(s.operationsMonthlyPlan.id,id));
   return readArrangement(tx,plan.month);
  }
  if(input.action==='return'&&plan.arrangementStatus!=='review_pending'||!['editing','review_pending'].includes(plan.arrangementStatus))throw new ArrangementError('MONTHLY_STAGE_CHANGED','本月核对阶段已变化，请重新载入核对结果。');
  if(input.action==='confirm'&&(await activeBookings(tx,plan.month)).length)throw new WorkflowError('本月还有未补全的提前排期，请先在月历补全排期或取消提前排期，再定稿。',422);
  const rows=await arrangementRows(tx,plan.month),fingerprint=arrangementFingerprint(plan,rows);
  if(input.fingerprint!==fingerprint)throw new ArrangementError('ARRANGEMENT_CHANGED','首轮排期已有调整，请重新核对后再定稿。当前填写已保留。');
  if(input.action==='return'&&!input.reason.trim())throw new WorkflowError('请填写退回修改的原因。',422);
  const pending=await tx.select({target:s.operationsChangeProposal.target,after:s.operationsChangeProposal.after}).from(s.operationsChangeProposal).where(and(eq(s.operationsChangeProposal.module,'schedule'),eq(s.operationsChangeProposal.status,'pending')));
  const ids=new Set(rows.map(r=>'schedule:'+r.id));
  if(input.action!=='return'&&pending.some(p=>ids.has(p.target)||p.target.startsWith('monthly:'+id)||String((p.after.schedule as any)?.plannedPublishAt??'').slice(0,7)===plan.month))throw new WorkflowError('请先处理本月待审核排期，再提交整月核对。',422);
  const now=new Date(),history:Plan['arrangementHistory']=[...plan.arrangementHistory,{at:now.toISOString(),actor:actor.username,action:input.action,reason:input.reason.trim(),requestId:input.requestId,fingerprint}];
  if(input.action!=='confirm'){
   await tx.update(s.operationsMonthlyPlan).set({arrangementStatus:input.action==='submit'?'review_pending':'editing',arrangementSubmittedAt:input.action==='submit'?now:null,arrangementHistory:history,updatedAt:now}).where(eq(s.operationsMonthlyPlan.id,id));
   return readArrangement(tx,plan.month);
  }
  const content=await arrangedContent(tx,plan,rows);
  await tx.update(s.operationsMonthlyPlan).set({content,additions:[],revision:plan.revision+1,updatedAt:now}).where(eq(s.operationsMonthlyPlan.id,id));
  const [meeting]=await tx.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,plan.meetingId)).for('update');
  const all=await tx.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,plan.meetingId)).orderBy(desc(s.operationsReviewMeetingVersion.versionNumber));
  const source=all.find(v=>!v.invalidatedAt&&v.lifecycleStatus==='finalized');
  if(!meeting||!source)throw new WorkflowError('预排期来源会议不存在，请核对。',422);
  const snapshot:any=structuredClone(source.snapshot),versionNumber=(all[0]?.versionNumber??-1)+1;
  snapshot.versionNumber=versionNumber;snapshot.finalizationStage='post';snapshot.arrangementSealed=true;
  snapshot.draft={...meeting.draftSnapshot,monthlyPlan:{id:plan.id,expectedRevision:plan.revision+1,content,additions:[]},finalizationStage:'post'};
  const scheduleBaseline:ScheduleBaseline={schemaVersion:1,month:plan.month,sealedAt:now.toISOString(),items:rows.map(row=>({...row,plannedAt:row.plannedAt.toISOString(),itemId:content.items.find(i=>i.scheduleId===row.id)?.id??null}))};
  snapshot.generated={...snapshot.generated,scheduleBaseline,monthly:await (await import('./monthly-meeting')).readMonthlyMeeting(tx,meeting)};
  const [version]=await tx.insert(s.operationsReviewMeetingVersion).values({meetingId:meeting.id,versionNumber,snapshot,sourceVersionId:source.id,lifecycleStatus:'finalized',versionKind:'revision',changeSummary:'首轮排期核对通过，月例会及计划封存',finalizedAt:now,finalizedByLabel:actor.username,updatedAt:now,pdfStatus:'pending',businessEffects:[]}).returning();
  // 最新文字已纳入封存版，未独立定稿的草稿保留历史，不能继续占据默认入口。
  for(const draft of all.filter(v=>!v.invalidatedAt&&v.lifecycleStatus==='draft'))await tx.update(s.operationsReviewMeetingVersion).set({invalidatedAt:now,invalidatedByVersionId:version.id}).where(eq(s.operationsReviewMeetingVersion.id,draft.id));
  for(const item of content.items){
   const old=await tx.select({id:s.operationsMonthlyPlanAssignment.id,itemId:s.operationsMonthlyPlanAssignment.itemId}).from(s.operationsMonthlyPlanAssignment).where(and(eq(s.operationsMonthlyPlanAssignment.planId,id),eq(s.operationsMonthlyPlanAssignment.scheduleId,item.scheduleId!)));
   if(!old.length)await tx.insert(s.operationsMonthlyPlanAssignment).values({planId:id,itemId:item.id,scheduleId:item.scheduleId,firstSubmittedAt:now,history:[]}).onConflictDoNothing();
  }
  history[history.length-1]={...history[history.length-1],versionId:version.id} as typeof history[number];
  await tx.update(s.operationsMonthlyPlan).set({arrangementStatus:'confirmed',sealedVersionId:version.id,lockedAt:now,lockedByVersionId:version.id,sourceVersionId:version.id,arrangementHistory:history}).where(eq(s.operationsMonthlyPlan.id,id));
  await tx.update(s.operationsReviewMeeting).set({currentVersionNumber:versionNumber,draftSnapshot:snapshot.draft,updatedAt:now,finalizedAt:now,status:'completed'}).where(eq(s.operationsReviewMeeting.id,meeting.id));
  return readArrangement(tx,plan.month);
 });
}
