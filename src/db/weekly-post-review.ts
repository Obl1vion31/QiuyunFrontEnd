import {and,eq,gt,like,isNull,sql,desc} from 'drizzle-orm';
import type {Database} from './client';
import type {Transaction} from './schedule-workflow';
import {businessEditLease as leases,operationsReviewMeeting as meetings,operationsReviewMeetingVersion as versions} from './schema';
import {readPromotionContext} from './promotion-pauses';
import {promotionStateOn,promotionReplayOptions,type PromotionContext} from './promotion-state.mjs';
import {previousDateKey,replayPromotionHistory,nextDateKey,shanghaiDateKey} from './promotion-rules.mjs';
import {meetingNextDecision} from './meeting-decision-rules.mjs';
import {decisionCards,postTasks,weeklyCutoff,weeklyPostStart,type PostChecks,type WeeklyReview} from './weekly-post';
import type {WeeklyPromotionCard} from './meeting-weekly-material';
import {alias} from 'drizzle-orm/pg-core';

export function checkWeeklyRecords(context:PromotionContext,cards:WeeklyPromotionCard[],date:string){
 const checks:PostChecks={},before=previousDateKey(date);
 for(const card of decisionCards(cards)){
  const id=card.campaignId,c=context.campaigns?.find(x=>x.id===id);
  const check=checks[id]={} as PostChecks[string];
  if(!c||!("scheduleId" in c)||c.scheduleId!==card.scheduleId){check.reason='推广记录已变化，请核对原帖';continue;}
  const metrics=context.metrics?.filter(m=>m.campaignId===id)??[];
  const missing=cards.filter(x=>x.campaignId===id).flatMap(x=>x.facts??[]).find(f=>!metrics.some(m=>m.metricDate===f.metricDate));
  if(missing){check.reason='缺少 '+missing.metricDate+' 的推广日报';check.date=missing.metricDate;continue;}
  const prior=promotionStateOn(c,context,before);
  if(!prior){check.reason='请核对生效日前的推广记录';continue;}
  if(!prior.currentStage){check.reason='该帖已结束，请核对原来的推广记录';continue;}
  check.stage=prior.currentStage;
  if(context.meetingDecisions?.some(d=>d.campaignId===id&&d.effectiveOn===date)){check.reason='同一天已有其他例会决定';continue;}
  const previous=metrics.find(m=>m.metricDate===before&&m.recordKind!=='test_residual');
  const wait=context.waitRanges?.find(w=>w.campaignId===id&&w.nextEffectiveOn===date);
  const actual=context.stateChanges?.find(a=>a.campaignId===id&&a.businessDate===date);
  const state=promotionStateOn(c,context,date);
  if(!state){check.reason='生效日的登记与历史记录不一致';continue;}
  if(previous?.reviewDecision||wait?.nextDecision||actual||metrics.some(m=>m.metricDate>=date)||state.currentStatus!==prior.currentStatus||c.endedOn===before){
   const target=(previous?.reviewDecision??wait?.nextDecision)==='restart_testing'?'restart_testing':state.currentStatus;
   if(!meetingNextDecision(prior.currentStatus,target)||!meetingNextDecision(card.currentStatus??card.stageType,target)){
    check.reason='原安排与当前阶段不符，请核对推广记录';continue;
   }
   check.daily=target;check.date=previous?.reviewDecision?before:date;
  }else if(prior.currentStatus!==(card.currentStatus??card.stageType))check.reason='推广阶段已变化，请核对原记录';
 }
 return checks;
}

// 用原日期验证新增事件能与后来的事实共存，绝不改写日报、后续安排或预算。
export function validWeeklyDecision(context:PromotionContext,card:WeeklyPromotionCard,date:string,target:string){
 const c=context.campaigns?.find(x=>x.id===card.campaignId);
 if(!c)return false;
 const prior=promotionStateOn(c,context,previousDateKey(date));
 if(!prior?.currentStage||!meetingNextDecision(prior.currentStatus,target))return false;
 const opts=promotionReplayOptions(c,context);
 const metrics=context.metrics?.filter(m=>m.campaignId===c.id)??[];
 const stateChanges=[{campaignId:c.id,businessDate:date,stageType:prior.currentStage,actualStatus:target==='restart_testing'?'testing':target,action:target==='restart_testing'?target:undefined,meetingDecision:true},...(opts.stateChanges??[])];
 const through=[date,...(opts.holds??[]).map(h=>nextDateKey(h.endedOn)),...metrics.map(m=>nextDateKey(m.metricDate)),...stateChanges.map(s=>s.businessDate),...(opts.waitRanges??[]).map((w:any)=>w.nextEffectiveOn||w.startedOn)].sort().at(-1);
 return !!replayPromotionHistory(c.startedOn,metrics,{...opts,stateChanges,asOf:through});
}
export async function weeklyEditor(db:Database|Transaction,meetingId:string,now:Date){
 return (await db.select({resource:leases.resource}).from(leases).where(and(like(leases.resource,'weekly-post:'+meetingId+':%'),gt(leases.expiresAt,now)))).length>0;
}
const draft=alias(versions,'discussion_draft');
export async function pendingWeekly(db:Database,now:Date,id?:string,onlyDue=false){
 const date=sql<string>`${versions.snapshot}->>'decisionEffectiveOn'`;
 return db.select({id:meetings.id,name:meetings.name,updatedAt:meetings.updatedAt,sourceId:versions.id,draftId:draft.id,effectiveOn:date,
  snapshot:sql<any>`coalesce(${draft.snapshot},${versions.snapshot})`})
 .from(meetings).innerJoin(versions,and(eq(versions.meetingId,meetings.id),eq(versions.versionNumber,meetings.currentVersionNumber),eq(versions.lifecycleStatus,'finalized'),isNull(versions.invalidatedAt)))
 .leftJoin(draft,and(eq(draft.meetingId,meetings.id),eq(draft.lifecycleStatus,'draft'),isNull(draft.invalidatedAt)))
 .where(and(eq(meetings.status,'completed'),eq(meetings.meetingType,'weekly'),id?eq(meetings.id,id):undefined,
  sql`${versions.snapshot}->>'schemaVersion'='4' and ${versions.snapshot}->>'finalizationStage'='pre' and ${date} >= ${weeklyPostStart}`,
  onlyDue?sql`${date} <= ${shanghaiDateKey(now)}`:undefined)).orderBy(desc(meetings.meetingAt));
}
export async function weeklyReviews(db:Database,now:Date,id?:string,existing?:PromotionContext){
 const rows=await pendingWeekly(db,now,id,!!existing),reviews=new Map<string,WeeklyReview>();
 if(!rows.length)return reviews;
 const editing=await db.select({resource:leases.resource}).from(leases).where(and(like(leases.resource,'weekly-post:%'),gt(leases.expiresAt,now)));
 const context=existing??await readPromotionContext(db).catch(()=>null);
 for(const row of rows){
  const {snapshot,effectiveOn}=row,cards=snapshot.generated.promotions??[];
  const checks=context?checkWeeklyRecords(context,cards,effectiveOn):{};
  reviews.set(row.id,{stamp:row.updatedAt.toISOString(),meetingId:row.id,name:row.name,effectiveOn,draft:!!row.draftId,due:now.getTime()>=weeklyCutoff(effectiveOn),
   checks,tasks:postTasks(snapshot.draft,cards,effectiveOn,checks),failed:!context,busy:editing.some(r=>r.resource.startsWith('weekly-post:'+row.id+':'))});
 }
 return reviews;
}
