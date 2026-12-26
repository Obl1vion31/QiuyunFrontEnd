import {randomUUID} from 'node:crypto';
import {staleRecordMessage} from './business-messages';
import {pendingMonthlyLinks,monthlySubmittedAt} from './monthly-link-state';
import {assertMeetingMutable} from './monthly-arrangement';
import {StaleWriteError} from './schedule-workflow';
import {annualPlanIdsInMonths} from './annual-plan-storage';
import {and,eq,inArray,isNull,or} from 'drizzle-orm';
import {z} from 'zod';
import {AsyncLocalStorage} from 'node:async_hooks';
import type {Database} from './client';
import * as s from './schema';
import {WorkflowError} from './schedule-workflow';
import {lockPromotionWorkflow} from './promotion-pauses';
import {shanghaiDateKey} from './promotion-rules.mjs';
import {effectiveMonthlySchedule,monthWeeks,weekOf,type PlanContent,type PlanGroup} from './monthly-plan-types';
import {meetingValueKey as sourceHash} from './meeting-discussion-values';
import {monthlyChoices,annualGroups,bookingSources,checkBookings,activeBookings} from './schedule-bookings';
import {withBookings} from './booking-plan';

const groupSchema=z.object({originMonth:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),branch:z.enum(['h','s','n']).optional(),id:z.string().min(1),annualPlanId:z.uuid().nullable(),annualVersion:z.number().int().nullable(),name:z.string().min(1).max(200),subjectId:z.string(),categoryId:z.string(),note:z.string().max(4000),reason:z.string().max(2000),quantity:z.number().int().min(0).max(1000).nullable()}).strict();
const itemSchema=z.object({booking:z.object({id:z.uuid(),revision:z.number().int().nonnegative(),publishOn:z.iso.date(),title:z.string().min(1).max(200)}).strict().optional(),id:z.uuid(),groupId:z.string(),week:z.number().int().min(1).max(5).nullable(),kind:z.enum(['new','carry','existing']),scheduleId:z.uuid().nullable()}).strict();
export const planContentSchema=z.object({groups:z.array(groupSchema).max(200),items:z.array(itemSchema).max(2000)}).strict();
export const monthlyPlanDraftSchema=z.object({
 id:z.uuid(),expectedRevision:z.number().int().nonnegative(),
 editorSteps:z.record(z.string(),z.enum(['quantity','weeks','confirmed'])).optional(),
 content:planContentSchema,
 additions:z.array(z.object({id:z.uuid(),reason:z.string().max(2000),content:planContentSchema})).max(100),
 discardedCarries:z.array(z.object({itemId:z.uuid(),scheduleId:z.uuid(),group:groupSchema}).strict()).max(2000).optional(),
}).strict();
export type MonthlyPlanDraft=z.infer<typeof monthlyPlanDraftSchema>;
const proposalScope=new AsyncLocalStorage<string>();
export const currentMonthlyProposal=()=>proposalScope.getStore();
export const withMonthlyProposal=<T>(id:string,action:()=>Promise<T>)=>proposalScope.run(id,action);
const dateKey=(date:Date)=>shanghaiDateKey(date);
export const allPlanItems=(plan:{content:PlanContent;additions:Array<{content:PlanContent}>})=>[...plan.content.items,...plan.additions.flatMap(b=>b.content.items)];
export const allPlanGroups=(plan:{content:PlanContent;additions:Array<{content:PlanContent}>})=>[...plan.content.groups,...plan.additions.flatMap(b=>b.content.groups)];
export async function monthlyPlanCandidates(db:Database,month:string){
 const rows=await db.select({id:s.operationsContentSchedule.id,name:s.operationsContentVersion.contentName,subjectId:s.operationsContentVersion.subjectId,categoryId:s.operationsContentVersion.categoryId,versionNumber:s.operationsContentVersion.versionNumber,plannedAt:s.operationsContentSchedule.plannedPublishAt,actualAt:s.operationsContentSchedule.actualPublishAt}).from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentVersion.id,s.operationsContentSchedule.contentVersionId)).where(isNull(s.operationsContentSchedule.cancelledAt));
 return rows.filter(r=>(!r.actualAt&&dateKey(r.plannedAt).slice(0,7)<month)||dateKey(r.plannedAt).startsWith(month)||r.actualAt&&dateKey(r.actualAt).startsWith(month)).map(r=>({...r,plannedAt:r.plannedAt.toISOString(),actualAt:r.actualAt?.toISOString()??null,kind:!r.actualAt&&dateKey(r.plannedAt).slice(0,7)<month?'carry' as const:'existing' as const}));
}
export async function createMonthlyPlan(db:Database,meetingId:string,month:string):Promise<MonthlyPlanDraft>{
 await lockPromotionWorkflow(db);
 const [existing]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.month,month));
 if(existing&&existing.meetingId!==meetingId)throw new WorkflowError('这个执行月已有月计划，请继续原月会，避免重复制定。',409);
 const [plan]=existing?[existing]:await db.insert(s.operationsMonthlyPlan).values({meetingId,month}).returning();
 const groups=await annualGroups(db,month);
 // 每个来源只预填一篇。提前排期复用该名额，已确认或已有的草稿不在这里重新计算。
 const content={groups:groups.map(g=>({...g,quantity:1})),items:groups.map(g=>({id:randomUUID(),groupId:g.id,week:null,kind:'new' as const,scheduleId:null}))};
 return withBookings({id:plan.id,expectedRevision:plan.revision,content,editorSteps:{original:'quantity'},additions:[]},await bookingSources(db,month,groups));
}
export async function checkMonthlyPlan(db:Database,draft:MonthlyPlanDraft,finalizing=false){
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,draft.id)).for('update');if(!plan)throw new WorkflowError('月计划不存在。',404);
 await assertMeetingMutable(db,plan.meetingId);
 draft.expectedRevision=plan.revision;
 if(finalizing||plan.firstFinalizedAt)delete draft.discardedCarries;
 // 预排期后的计划只由首轮排期核对形成，文字草稿不能改计划，也不受执行差异反向阻断。
 if(plan.firstFinalizedAt){draft.content=structuredClone(plan.content);draft.additions=plan.additions.map(({id,reason,content})=>({id,reason,content:structuredClone(content)}));return plan;}
 await checkBookings(db,plan.month,draft,finalizing);
 for(const old of plan.additions){const supplied=draft.additions.find(b=>b.id===old.id);if(supplied&&(sourceHash(supplied.content)!==sourceHash(old.content)||supplied.reason!==old.reason))throw new WorkflowError('已有追加任务保留原记录，请另加追加批次。',422);}
 draft.additions=[...plan.additions.map(({id,reason,content})=>({id,reason,content})),...draft.additions.filter(b=>!plan.additions.some(old=>old.id===b.id))];
 if(finalizing&&draft.editorSteps){const ids=[...(!plan.lockedAt?['original']:[]),...draft.additions.filter(b=>!plan.additions.some(old=>old.id===b.id)).map(b=>b.id)];if(ids.some(id=>draft.editorSteps?.[id]&&draft.editorSteps[id]!=='confirmed'))throw new WorkflowError('请先确认数量、分完Week并确认安排，再定稿。',422);}
 const taxonomy=await db.select().from(s.operationsSubjectCategory);const scheduleIds=new Set<string>(),ids=new Set<string>(),groupIds=new Set<string>();
 const annual=await db.select().from(s.operationsAnnualPlan).where(or(
   eq(s.operationsAnnualPlan.year,Number(plan.month.slice(0,4))),
   inArray(s.operationsAnnualPlan.id,annualPlanIdsInMonths(db,plan.month)),
 )),knownGroups=allPlanGroups(plan);
 // 月会定稿前，来源还保存在月会草稿中。只允许沿用服务端已经记录的原引用。
 const incomingGroups=allPlanGroups(draft);
 if(incomingGroups.some(g=>g.originMonth||g.annualPlanId&&!annual.some(a=>a.id===g.annualPlanId))){
  const [meeting]=await db.select({draft:s.operationsReviewMeeting.draftSnapshot}).from(s.operationsReviewMeeting)
    .where(eq(s.operationsReviewMeeting.id,plan.meetingId));
  const original=meeting?.draft.monthlyPlan;
  if(original?.id===plan.id)knownGroups.push(...allPlanGroups(original));
 }
 // 保存过的月会沿用当时的名称、原因和来源。后来调整或删除总规划，仍能继续安排月会。
 const imports=incomingGroups.filter(g=>g.originMonth);
 const fresh=imports.filter(g=>!knownGroups.some(old=>old.id===g.id&&old.originMonth===g.originMonth&&old.annualPlanId===g.annualPlanId&&old.subjectId===g.subjectId&&old.categoryId===g.categoryId));
 const choices=fresh.length?await monthlyChoices(db,plan.month):[];
 for(const g of fresh){
  const choice=choices.find(c=>c.group.id===g.annualPlanId&&c.months.includes(g.originMonth!));
  if(choice&&incomingGroups.some(other=>other!==g&&other.annualPlanId&&choice.relatedIds.includes(other.annualPlanId)))throw new WorkflowError('这项规划已经在本月，请直接调整篇数。',422);
  const src=choice?.group;
  if(!src||g.id!==src.id||src.annualVersion!==g.annualVersion||src.subjectId!==g.subjectId||src.categoryId!==g.categoryId||src.name!==g.name||src.branch!==g.branch)
   throw new WorkflowError('原规划有变动，请重新选择其他月份的规划。',422);
  knownGroups.push(g);
 }
 const referencedIds=[...new Set([draft.content,...draft.additions.map(a=>a.content)].flatMap(c=>c.items.flatMap(i=>i.scheduleId?[i.scheduleId]:[])))];
 const referenced=referencedIds.length?await db.select({id:s.operationsContentSchedule.id}).from(s.operationsContentSchedule).where(inArray(s.operationsContentSchedule.id,referencedIds)):[];
 for(const content of [draft.content,...draft.additions.map(a=>a.content)]){
  for(const g of content.groups){if(groupIds.has(g.id)||!taxonomy.some(m=>m.subjectId===g.subjectId&&m.categoryId===g.categoryId))throw new WorkflowError('月计划来源重复或学科分类失效。',422);groupIds.add(g.id);
   if((g.originMonth||!g.annualPlanId)&&!g.reason.trim())throw new WorkflowError('请填写增加原因。',422);
   if(g.annualPlanId&&!knownGroups.some(old=>old.id===g.id&&old.annualPlanId===g.annualPlanId&&old.subjectId===g.subjectId&&old.categoryId===g.categoryId)&&!annual.some(a=>a.id===g.annualPlanId&&a.subjectId===g.subjectId&&a.categoryId===g.categoryId))throw new WorkflowError('年度来源与学科分类不匹配。',422);
   const items=content.items.filter(i=>i.groupId===g.id);if(items.length>(g.quantity??0)||finalizing&&items.length!==(g.quantity??0))throw new WorkflowError(`${g.name} 的数量尚未分配完整，请核对总数（已含遗留）。`,422);
  }
  for(const item of content.items){if(ids.has(item.id)||!content.groups.some(g=>g.id===item.groupId)||item.week&&item.week>monthWeeks(plan.month).length||finalizing&&!item.week)throw new WorkflowError('请核对名额身份，并在会后定稿前分完Week。',422);ids.add(item.id);
   if(item.kind!=='new'&&!item.scheduleId)throw new WorkflowError('遗留／已有名额必须选择真实排期。',422);
   if(item.scheduleId){if(scheduleIds.has(item.scheduleId))throw new WorkflowError('同一篇已有帖子在计划里选了两次，请取消其中一个勾选。',422);if(!referenced.some(r=>r.id===item.scheduleId))throw new WorkflowError('计划引用的原帖不存在，请核对该条来源；其他输入已保留。',422);scheduleIds.add(item.scheduleId);}
  }
 }
 for(const batch of draft.additions)if(!batch.reason.trim())throw new WorkflowError('追加任务请填写原因。',422);
 // 已发布的追加记录和已提交的原名额不能在修订里消失。
 for(const batch of plan.additions){const next=draft.additions.find(b=>b.id===batch.id);if(!next||sourceHash(batch.content)!==sourceHash(next.content)||batch.reason!==next.reason)throw new WorkflowError('已有追加任务保留原记录，请另加追加批次。',422);}
 const assignments=await db.select().from(s.operationsMonthlyPlanAssignment).where(eq(s.operationsMonthlyPlanAssignment.planId,plan.id));
 if(assignments.some(a=>a.firstSubmittedAt&&!ids.has(a.itemId)))throw new WorkflowError('已有提交或排期的名额不能从计划中删除。',422);
 return plan;
}
export async function publishMonthlyPlan(db:Database,draft:MonthlyPlanDraft,meetingId:string,versionId:string,actor:string,now=new Date()){
 const plan=await checkMonthlyPlan(db,draft,true);if(plan.meetingId!==meetingId)throw new WorkflowError('月计划与会议不匹配。',422);
 if(plan.firstFinalizedAt)return {...draft,expectedRevision:plan.revision};
 const additions=[...plan.additions,...draft.additions.filter(b=>!plan.additions.some(old=>old.id===b.id)).map(b=>({...b,at:now.toISOString(),actor}))];
 const changed=!plan.firstFinalizedAt||sourceHash(plan.content)!==sourceHash(draft.content)||additions.length!==plan.additions.length;
 if(changed)await db.update(s.operationsMonthlyPlan).set({content:draft.content,additions,firstFinalizedAt:plan.firstFinalizedAt??now,sourceVersionId:versionId,revision:plan.revision+1,updatedAt:now}).where(eq(s.operationsMonthlyPlan.id,plan.id));
 for(const item of [...draft.content.items,...additions.flatMap(b=>b.content.items)].filter(i=>i.scheduleId)){
  const [schedule]=await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,item.scheduleId!));
  const ready=dateKey(schedule.plannedPublishAt).startsWith(plan.month)||!!schedule.actualPublishAt&&dateKey(schedule.actualPublishAt).startsWith(plan.month);
  await db.insert(s.operationsMonthlyPlanAssignment).values({planId:plan.id,itemId:item.id,scheduleId:item.scheduleId,firstSubmittedAt:ready?now:null,history:[]}).onConflictDoNothing();
 }
 return {...draft,expectedRevision:plan.revision+(changed?1:0)};
}
// 只核对来源是否还存在。停用、跨年或改名都不改变原月会里记录的安排。
export async function deletedAnnualPlanIds(db: Database, groups: PlanGroup[]) {
 const ids = [...new Set(groups.flatMap(g => g.annualPlanId ? [g.annualPlanId] : []))];
 if (!ids.length) return [];
 const present = await db.select({id:s.operationsAnnualPlan.id}).from(s.operationsAnnualPlan)
   .where(inArray(s.operationsAnnualPlan.id, ids));
 const found = new Set(present.map(row => row.id));
 return ids.filter(id => !found.has(id));
}
export async function readMonthlyPlan(db:Database,month:string,now=new Date()){
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.month,month));if(!plan)return null;
 const assignments=await db.select().from(s.operationsMonthlyPlanAssignment).where(eq(s.operationsMonthlyPlanAssignment.planId,plan.id));
 const proposalIds=assignments.flatMap(a=>a.proposalId?[a.proposalId]:[]),proposals=proposalIds.length?await db.select().from(s.operationsChangeProposal).where(inArray(s.operationsChangeProposal.id,proposalIds)):[];
 const sealed=plan.arrangementStatus==='confirmed';
 const ids=[...new Set([...assignments.flatMap(a=>a.scheduleId?[a.scheduleId]:[]),...allPlanItems(plan).flatMap(i=>i.scheduleId?[i.scheduleId]:[])])];const schedules=ids.length?await db.select({cancelledAt:s.operationsContentSchedule.cancelledAt,id:s.operationsContentSchedule.id,name:s.operationsContentVersion.contentName,plannedAt:s.operationsContentSchedule.plannedPublishAt,actualAt:s.operationsContentSchedule.actualPublishAt}).from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentSchedule.contentVersionId,s.operationsContentVersion.id)).where(inArray(s.operationsContentSchedule.id,ids)):[];
 const live=allPlanItems(plan).some(i=>i.booking)?await activeBookings(db,month):[];
 const groups=allPlanGroups(plan);const items=allPlanItems(plan).map((item,index)=>{const assignment=sealed&&item.scheduleId?assignments.find(a=>a.scheduleId===item.scheduleId):assignments.find(a=>a.itemId===item.id),schedule=schedules.find(r=>r.id===(sealed?item.scheduleId:assignment?.scheduleId??item.scheduleId)),proposal=proposals.find(p=>p.id===assignment?.proposalId),batch=plan.additions.find(b=>b.content.items.some(i=>i.id===item.id));
  const start=batch?.at??plan.firstFinalizedAt?.toISOString()??null,deadline=start?new Date(new Date(start).getTime()+48*3600000).toISOString():null;
  const pending=proposal?.status==='pending',effective=sealed?item.scheduleId:assignment?effectiveMonthlySchedule(assignment.history,assignment.scheduleId,item.scheduleId):item.scheduleId,ready=!!schedule&&!schedule.cancelledAt&&effective===schedule.id&&(dateKey(schedule.plannedAt).startsWith(month)||!!schedule.actualAt&&dateKey(schedule.actualAt).startsWith(month)||assignment?.history.some(h=>h.phase==='applied'));
  return {...item,booking:item.booking&&live.some(r=>r.id===item.booking!.id)?item.booking:undefined,ordinal:allPlanItems(plan).slice(0,index+1).filter(i=>i.groupId===item.groupId).length,group:groups.find(g=>g.id===item.groupId)!,addition:!!batch,reason:batch?.reason??'',deadline,submittedAt:assignment?.firstSubmittedAt?.toISOString()??null,timely:deadline&&assignment?.firstSubmittedAt?assignment.firstSubmittedAt.getTime()<=new Date(deadline).getTime():null,overdue:!!deadline&&now.getTime()>new Date(deadline).getTime()&&!assignment?.firstSubmittedAt,pending,linked:ready,status:pending?'pending':ready?'scheduled':proposal&&['rejected','obsolete'].includes(proposal.status)?'rejected':'unassigned',crossWeek:!!schedule&&(dateKey(schedule.plannedAt).slice(0,7)!==month||weekOf(dateKey(schedule.plannedAt))!==item.week),schedule:schedule?{...schedule,plannedAt:schedule.plannedAt.toISOString(),actualAt:schedule.actualAt?.toISOString()??null}:null,history:assignment?.history??[]};
 });
 const deleted = await deletedAnnualPlanIds(db, groups);
 return {...(deleted.length ? {deletedAnnualPlanIds:deleted} : {}),id:plan.id,month,meetingId:plan.meetingId,revision:plan.revision,content:plan.content,additions:plan.additions,firstFinalizedAt:plan.firstFinalizedAt?.toISOString()??null,sourceVersionId:plan.sourceVersionId,lockedAt:plan.lockedAt?.toISOString()??null,lockedByVersionId:plan.lockedByVersionId,arrangementStatus:plan.arrangementStatus,sealedVersionId:plan.sealedVersionId,items};
}
export type MonthlyPlanView=NonNullable<Awaited<ReturnType<typeof readMonthlyPlan>>>;
async function checkedMonthlyReference(db:Database,ref:{id:string;expectedRevision:number}){
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,ref.id)).for('update');if(!plan?.firstFinalizedAt)throw new WorkflowError('请先完成月计划会后定稿。',422);if(plan.revision!==ref.expectedRevision)throw new StaleWriteError(staleRecordMessage("本月计划"));return plan;
}
export async function readReferencedMonthlyPlan(db:Database,ref:{id:string;expectedRevision:number},now=new Date()){const plan=await checkedMonthlyReference(db,ref);return readMonthlyPlan(db,plan.month,now);}
export async function lockReferencedMonthlyPlan(db:Database,ref:{id:string;expectedRevision:number}|undefined,_versionId:string,now=new Date()){
 if(!ref)return null;const plan=await checkedMonthlyReference(db,ref);
 return readMonthlyPlan(db,plan.month,now);
}
export async function deleteUnpublishedMonthlyPlan(db:Database,meetingId:string){const plans=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.meetingId,meetingId));if(plans.some(p=>p.firstFinalizedAt))throw new WorkflowError('已有生效月计划，不能删除。',409);await db.delete(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.meetingId,meetingId));}

export type MonthlyScheduleInput={bookingId?:string;planId:string;itemId:string;requestId:string;reason:string;expectedRevision:number};
export function monthlyScheduleInput(form:FormData):MonthlyScheduleInput|null{
 const planId=String(form.get('monthlyPlanId')??''),bookingId=String(form.get('bookingId')??'');
 if(bookingId&&(!planId||!form.get('monthlyPlanItemId')||!z.uuid().safeParse(bookingId).success))throw new WorkflowError('请从日历重新打开该提前排期。',422);
 if(!planId)return null;
 const parsed=z.object({planId:z.uuid(),itemId:z.union([z.literal(''),z.uuid()]),requestId:z.uuid(),reason:z.string().trim().max(2000),expectedRevision:z.coerce.number().int().nonnegative()}).safeParse({planId,itemId:String(form.get('monthlyPlanItemId')??''),requestId:String(form.get('monthlyRequestId')??''),reason:String(form.get('monthlyPlanReason')||form.get('planChangeReason')||form.get('reason')||''),expectedRevision:form.get('monthlyExpectedRevision')});
 if(!parsed.success)throw new WorkflowError('请重新选择月计划来源。',422);return bookingId?{...parsed.data,bookingId}:parsed.data;
}
async function claim(db:Database,input:MonthlyScheduleInput,scheduleId:string|null,proposalId:string|null,actor:string,details:{subjectId:string;categoryId:string|null;name:string;plannedAt:Date},now=new Date()){
 await lockPromotionWorkflow(db);const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,input.planId)).for('update');if(!plan?.firstFinalizedAt)throw new WorkflowError('月计划尚未会后定稿。',422);
 if(plan.arrangementStatus==='confirmed'){if(input.bookingId)throw new WorkflowError('本月已经封存。',409);return;}
 if(plan.revision!==input.expectedRevision&&!proposalId)throw new StaleWriteError(staleRecordMessage("本月计划"));
 const itemId=input.itemId||input.requestId;let item=allPlanItems(plan).find(i=>i.id===itemId),group=item&&allPlanGroups(plan).find(g=>g.id===item!.groupId);
 if(!item){if(input.itemId)throw new WorkflowError('计划名额已变化，请重新选择。',422);const content:PlanContent={groups:[{id:itemId,annualPlanId:null,annualVersion:null,name:details.name,subjectId:details.subjectId,categoryId:details.categoryId!,quantity:1,note:'',reason:input.reason}],items:[{id:itemId,groupId:itemId,week:weekOf(dateKey(details.plannedAt)),kind:'new',scheduleId:null}]};
  const batch={id:itemId,at:now.toISOString(),actor,reason:input.reason,content};await db.update(s.operationsMonthlyPlan).set({additions:[...plan.additions,batch],revision:plan.revision+1,updatedAt:now}).where(eq(s.operationsMonthlyPlan.id,plan.id));item=content.items[0];group=content.groups[0];
 }
 if(item.booking||input.bookingId){
  const [booking]=item.booking?await db.select().from(s.operationsScheduleBooking).where(eq(s.operationsScheduleBooking.id,item.booking.id)).for('update'):[];
  if(input.bookingId&&(!booking||booking.id!==input.bookingId||booking.cancelledAt||booking.scheduleId||booking.revision!==item.booking?.revision))
    throw new StaleWriteError('提前排期已变更或已转为正式排期，请刷新日历。');
  if(booking&&!booking.cancelledAt&&!booking.scheduleId){
   if(!input.bookingId||booking.publishOn!==dateKey(details.plannedAt)||booking.title!==details.name||booking.subjectId!==details.subjectId||booking.categoryId!==details.categoryId)
    throw new WorkflowError('这个名额已被提前占用，请从日历打开，保留约定日期、标题和分类。',422);
   if(scheduleId)await db.update(s.operationsScheduleBooking).set({scheduleId,updatedAt:now,revision:booking.revision+1,history:[...booking.history,{...booking.history.at(-1)!,actor,at:now.toISOString(),action:'convert'}]}).where(eq(s.operationsScheduleBooking.id,booking.id));
  }
 }
 if(item.scheduleId&&item.scheduleId!==scheduleId)throw new WorkflowError('请使用原计划明确指定的已有排期。',422);
 const reserved=await pendingMonthlyLinks(db,plan.id);if(reserved.some(p=>p.id!==proposalId&&p.input.groupId===item!.groupId&&p.input.week===item!.week))throw new WorkflowError('这个来源正在审核关联，请先处理。',422);if(scheduleId&&reserved.some(p=>p.id!==proposalId&&p.input.scheduleIds.includes(scheduleId)))throw new StaleWriteError('该帖子刚被预留关联，请刷新页面。');
 if(group!.subjectId!==details.subjectId||group!.categoryId!==details.categoryId)throw new WorkflowError('帖子学科或分类与所选计划不一致，请更换来源。',422);
 const cross=dateKey(details.plannedAt).slice(0,7)!==plan.month||weekOf(dateKey(details.plannedAt))!==item.week;if(cross&&!input.reason)throw new WorkflowError('跨Week安排请填写调整原因。',422);
 const [old]=await db.select().from(s.operationsMonthlyPlanAssignment).where(and(eq(s.operationsMonthlyPlanAssignment.planId,plan.id),eq(s.operationsMonthlyPlanAssignment.itemId,itemId))).for('update');
 if(old?.proposalId&&old.proposalId!==proposalId){const [proposal]=await db.select().from(s.operationsChangeProposal).where(eq(s.operationsChangeProposal.id,old.proposalId));if(proposal?.status==='pending')throw new WorkflowError('该名额已有待审核提交，请先处理。',409);}
 if(input.bookingId&&old?.scheduleId&&old.scheduleId!==scheduleId)throw new StaleWriteError('该提前排期已有人补全。');
 if(old?.scheduleId&&old.scheduleId!==scheduleId)return; // 初排超出预想由管理员核对，不以名额占用阻止保存帖子。
 if(scheduleId){const occupied=await db.select().from(s.operationsMonthlyPlanAssignment).where(and(eq(s.operationsMonthlyPlanAssignment.planId,plan.id),eq(s.operationsMonthlyPlanAssignment.scheduleId,scheduleId)));if(occupied.some(a=>a.itemId!==itemId))throw new StaleWriteError('该帖子刚被关联到其他名额，请刷新页面。');}
 if(old?.scheduleId===scheduleId&&old.firstSubmittedAt&&!input.reason&&!proposalId)return;
 let firstSubmittedAt=old?.firstSubmittedAt??null;
 if(!firstSubmittedAt&&scheduleId){
  const [post]=await db.select({id:s.operationsContentSchedule.id,createdAt:s.operationsContentSchedule.createdAt,planEffectiveAt:s.operationsContentSchedule.planEffectiveAt,versionCreatedAt:s.operationsContentVersion.createdAt,versionUpdatedAt:s.operationsContentVersion.updatedAt}).from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentVersion.id,s.operationsContentSchedule.contentVersionId)).where(eq(s.operationsContentSchedule.id,scheduleId));
  if(post)firstSubmittedAt=await monthlySubmittedAt(db,post,now);
 }
 const values={scheduleId:scheduleId??old?.scheduleId??null,proposalId,firstSubmittedAt:firstSubmittedAt??now,updatedAt:now,history:[...(old?.history??[]),{phase:proposalId&&!proposalScope.getStore()?'submitted' as const:'applied' as const,at:now.toISOString(),actor,...(scheduleId?{scheduleId}:{}),...(proposalId?{proposalId}:{}),reason:input.reason,...(!old?.scheduleId?{action:'link' as const,previousScheduleId:null,previousScheduleName:null,scheduleName:details.name}:{})}]};
 if(old)await db.update(s.operationsMonthlyPlanAssignment).set(values).where(eq(s.operationsMonthlyPlanAssignment.id,old.id));else await db.insert(s.operationsMonthlyPlanAssignment).values({planId:plan.id,itemId,...values});
}
export async function claimMonthlySchedule(db:Database,input:MonthlyScheduleInput|null,scheduleId:string,actor:string,_creating=false){
 const [row]=await db.select({subjectId:s.operationsContentVersion.subjectId,categoryId:s.operationsContentVersion.categoryId,name:s.operationsContentVersion.contentName,plannedAt:s.operationsContentSchedule.plannedPublishAt}).from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentVersion.id,s.operationsContentSchedule.contentVersionId)).where(eq(s.operationsContentSchedule.id,scheduleId));
 if(_creating&&!input?.bookingId&&row.categoryId){
  const [duplicate]=await db.select({id:s.operationsScheduleBooking.id}).from(s.operationsScheduleBooking).where(and(
   eq(s.operationsScheduleBooking.publishOn,dateKey(row.plannedAt)),eq(s.operationsScheduleBooking.title,row.name),
   eq(s.operationsScheduleBooking.subjectId,row.subjectId),eq(s.operationsScheduleBooking.categoryId,row.categoryId),
   isNull(s.operationsScheduleBooking.cancelledAt),isNull(s.operationsScheduleBooking.scheduleId)));
  if(duplicate)throw new WorkflowError('当天已有同名提前排期，请打开月历上的「待补全」继续。',409);
 }
 if(input?.bookingId&&!_creating)throw new WorkflowError('请从月历上的「待补全」新做帖。',422);
 if(input?.itemId){const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,input.planId));const item=plan&&allPlanItems(plan).find(i=>i.id===input.itemId),group=item&&allPlanGroups(plan!).find(g=>g.id===item.groupId);if(input.bookingId&&(!group||group.subjectId!==row.subjectId||group.categoryId!==row.categoryId))throw new WorkflowError('提前排期来源已变化，请重新核对。',422);if(group?.subjectId===row.subjectId&&group.categoryId===row.categoryId)await claim(db,input,scheduleId,proposalScope.getStore()??null,actor,row);}
}
export async function reserveMonthlyProposal(db:Database,proposalId:string,request:Request,actor:string){
 if(!request.headers.get('content-type')?.includes('form'))return;const form=await request.clone().formData(),input=monthlyScheduleInput(form);if(!input)return;
 const [proposal]=await db.select().from(s.operationsChangeProposal).where(eq(s.operationsChangeProposal.id,proposalId));
 const existingId=proposal.target.startsWith('schedule:')?proposal.target.slice(9):null;
 await claim(db,input,existingId,proposalId,actor,{subjectId:String(form.get('subjectId')),categoryId:String(form.get('categoryId')),name:String(form.get('contentName')),plannedAt:new Date(String(form.get('plannedPublishAt'))+':00+08:00')});
}
