import {normalizePromotionActualStatus,promotionActualLabels} from './promotion-successors.mjs';
import type {PromotionQueueRow} from './promotion-pending';
import {pendingPromotionPeriod} from './promotion-pending';
import type {PromotionContext} from './promotion-state.mjs';
import {campaignPauseWindows,campaignWaitWindows,firstMissingPromotionDate,promotionStateOn,promotionDayStatusEdit,promotionMetricStatus} from './promotion-state.mjs';
import {nextDateKey,previousDateKey,shanghaiDateKey} from './promotion-rules.mjs';
import {meetingDecisionOn,meetingNextDecision,meetingReviewDecision} from './meeting-decision-rules.mjs';
import type {MeetingDecision} from './meeting-decisions';
import {requiredPromotionStage} from './promotion-review-required';
import type {operationsPromotionDailyMetric} from './schema';
import {testingCycleOn,hasReviewedTest} from './promotion-cycles.mjs';
export type SavedReviewMetric=Pick<typeof operationsPromotionDailyMetric.$inferSelect,'id'|'campaignId'|'metricDate'|'updatedAt'|'dailyStatus'|'actualStatusSnapshot'|'recordKind'|'stageTypeSnapshot'|'spend'|'platformOpenCount'|'actualOpenCount'|'platformLeadCount'|'actualLeadCount'|'reviewDecision'|'note'>&Partial<Pick<typeof operationsPromotionDailyMetric.$inferSelect,'impressionCount'|'clickCount'|'juguangSource'>>;
export function retainsDailyReview(metric:Pick<SavedReviewMetric,'metricDate'|'recordKind'>,now=new Date()){
 return metric.recordKind!=='test_residual'&&metric.metricDate===previousDateKey(shanghaiDateKey(now));
}

export interface ReviewDay {
 canStartScaling?:boolean;meetingDecision?:MeetingDecision;meetingNext?:string|null;
 savedMetric?:SavedReviewMetric;
 date:string;campaignId?:string;kind:'metric'|'arrangement'|'preview'|'saved';stage:string|null;status:string;
 actualStatus?:string;statusEditOptions?:Array<{value:string;label:string}>;defaultZero?:boolean;initialWaiting?:boolean;waitingThrough?:string;editable:boolean;blockedBy:string|null;opensAt:string;due:boolean;
}
/** 展示到今天，填写止于昨天；连续区间只保留当前状态及到期安排，不伪造指标。 */
export function promotionReviewDays<T extends PromotionQueueRow>(rows:T[],context:PromotionContext,now=new Date(),savedMetrics:SavedReviewMetric[]=[]){
 const today=shanghaiDateKey(now),yesterday=previousDateKey(today);
 return rows.flatMap(row=>{
  if(!row.isPromoted||row.publishedOn>today)return [];
  const campaign=row.campaign,days:ReviewDay[]=[];
  const period=pendingPromotionPeriod(row,now);
  if(!campaign&&row.canArrangeInitial&&row.publishedOn<=yesterday){
   const waitingThrough=row.waitingThrough??(row.initialWaiting?row.publishedOn:undefined);
   const date=waitingThrough&&waitingThrough<yesterday?waitingThrough:waitingThrough?yesterday:row.publishedOn;
   const initialWaiting=!!row.plan||!!waitingThrough;
   days.push({date,kind:'arrangement',stage:null,status:initialWaiting?'待定':'尚未开始',initialWaiting,waitingThrough,editable:true,blockedBy:null,opensAt:`${nextDateKey(date)}T00:00:00+08:00`,due:true});
  }
  else if(row.pending||((!row.campaign||!row.campaign.dailyReviewEnabledOn)&&period?.due)){const date=period?.endedOn??row.date;days.push({date,kind:'arrangement',stage:period?.range?.stageType??null,status:period?.state??'待安排',editable:true,blockedBy:null,opensAt:`${nextDateKey(date)}T00:00:00+08:00`,due:true});}
  const owned=(context.campaigns??[]).filter(item=>'scheduleId' in item&&item.scheduleId===row.scheduleId).sort((a,b)=>a.startedOn.localeCompare(b.startedOn));
  for(const active of owned.length?owned:campaign?[campaign]:[]){
   const campaign=active;
   const facts=(context.metrics??[]).filter(m=>m.campaignId===campaign.id);
   const windows=[...campaignPauseWindows(campaign,context),...campaignWaitWindows(campaign,context),...context.holds.filter(h=>h.campaignId===campaign.id)];
   const expected=firstMissingPromotionDate(facts,campaign.startedOn,windows);
   for(let date=expected;date<=yesterday;date=nextDateKey(date)){
    const stage=requiredPromotionStage(campaign,context,date);
    if(facts.some(m=>m.metricDate===date)||!stage)continue;
    const state=promotionStateOn(campaign,context,date);if(!state)continue;
    days.push({date,campaignId:campaign.id,kind:'metric',stage:date===expected?stage:null,actualStatus:normalizePromotionActualStatus(state.currentStatus,state.currentStage),statusEditOptions:date===expected?promotionDayStatusEdit(campaign,context,date)?.options:undefined,defaultZero:['test_paused','test_pending','scaling_paused','test_discarded'].includes(normalizePromotionActualStatus(state.currentStatus,state.currentStage)),status:date===expected?(promotionActualLabels[normalizePromotionActualStatus(state.currentStatus,state.currentStage)]??'待安排'):'待安排',editable:date===expected,blockedBy:date===expected?null:expected,opensAt:`${nextDateKey(date)}T00:00:00+08:00`,due:true});
   }
   for(const metric of savedMetrics.filter(m=>m.campaignId===campaign.id&&retainsDailyReview(m,now))){
    const actual=promotionMetricStatus(campaign,context,metric);
    days.push({date:metric.metricDate,campaignId:campaign.id,kind:'saved',savedMetric:metric,stage:metric.stageTypeSnapshot,actualStatus:actual,statusEditOptions:promotionDayStatusEdit(campaign,context,metric.metricDate)?.options,status:promotionActualLabels[actual]??actual,editable:false,blockedBy:null,opensAt:`${nextDateKey(metric.metricDate)}T00:00:00+08:00`,due:false});
   }
  }
  days.sort((a,b)=>a.date.localeCompare(b.date));
  const firstDue=days.find(day=>day.due)?.date;
  for(const day of days)if(day.kind==='metric'||day.kind==='saved'){
   const activeCampaign=owned.find(c=>c.id===day.campaignId)??campaign;
   day.canStartScaling=day.actualStatus==='testing'||Boolean(activeCampaign&&hasReviewedTest(activeCampaign,context,nextDateKey(day.date)));
   const nextDate=nextDateKey(day.date),decision=meetingDecisionOn(context.meetingDecisions??[],day.campaignId,nextDate);
   if(decision){day.meetingDecision=decision;day.meetingNext=meetingReviewDecision(day.actualStatus??'testing',decision.action==='restart_testing'?'restart_testing':decision.targetStatus);}
   else if(day.savedMetric){
    const active=owned.find(c=>c.id===day.campaignId)??campaign!,nextState=promotionStateOn(active,context,nextDate),cycle=testingCycleOn(active,context,nextDate);
    const restarting=nextState?.currentStatus==='testing'&&!!cycle&&cycle.number>1&&cycle.startedOn===nextDate;
    day.meetingNext=meetingNextDecision(day.actualStatus,restarting?'restart_testing':nextState?.currentStatus)??day.savedMetric.reviewDecision;
   }
  }
  for(const day of days)if(day.kind==='metric'&&day.date!==firstDue){day.editable=false;day.blockedBy=firstDue??null;day.stage=null;day.status='待安排';}
  const state=campaign?promotionStateOn(campaign,context,today):null;
  const ended=!row.isPromoted||['ended','test_discarded','formal_discarded'].includes(state?.currentStatus??campaign?.currentStatus??row.promotionStatus);
  if(!ended&&!days.some(d=>d.date===today)){
   const earlier=days.find(d=>d.kind==='metric'||d.kind==='arrangement');
   const range=row.ranges.find(r=>r.startedOn<=today&&(!r.nextEffectiveOn||r.nextEffectiveOn>today));
   const waiting=!!range&&range.endedOn>=today&&(!campaign?.dailyReviewEnabledOn||today<campaign.dailyReviewEnabledOn)||!campaign&&!row.plan?.plannedOn&&!!row.waitingThrough&&row.waitingThrough>=today;
   const explicit=campaign?.startedOn===today||(context.stateChanges??[]).some(d=>d.campaignId===campaign?.id&&d.businessDate===today);
   const known=waiting||explicit||!earlier;
   days.push({date:today,campaignId:campaign?.id,kind:'preview',initialWaiting:waiting&&!campaign,actualStatus:state?normalizePromotionActualStatus(state.currentStatus,state.currentStage):undefined,waitingThrough:waiting?(range?.endedOn??row.waitingThrough??undefined):undefined,stage:known?state?.currentStage??null:null,status:waiting?(range?.stageType==='scaling'?'暂停':'待定'):known&&state?.currentStage?(state.currentStage==='scaling'?'放量':'测试'):'待安排',editable:false,blockedBy:earlier?.date??null,opensAt:`${nextDateKey(today)}T00:00:00+08:00`,due:false});
  }
  return days.length?[{row,days:days.sort((a,b)=>a.date.localeCompare(b.date))}]:[];
 }).sort((a,b)=>(a.days.find(d=>d.due)?.date??today).localeCompare(b.days.find(d=>d.due)?.date??today)||a.row.contentName.localeCompare(b.row.contentName,'zh-CN'));
}

/** 统计可录入的数据，不把推广安排、待开放和被前日阻挡的记录混入待填写数。 */
export function promotionReviewQueue<T extends PromotionQueueRow>(posts:ReturnType<typeof promotionReviewDays<T>>){
 const records=posts.flatMap(({row,days})=>days.map(day=>({row,day})))
  .sort((a,b)=>a.day.date.localeCompare(b.day.date)||a.row.contentName.localeCompare(b.row.contentName,'zh-CN'));
 const ready=records.filter(({day})=>day.kind==='metric'&&day.editable);
 const upcoming=records.filter(({day})=>day.kind==='preview'&&!day.waitingThrough&&!day.initialWaiting);
 const openingTimes=[...new Set(upcoming.map(({day})=>day.opensAt))].sort();
 const initial=records.filter(({row,day})=>day.kind==='arrangement'&&!row.campaign&&row.canArrangeInitial);
 const saved=records.filter(({day})=>day.kind==='saved');
 return {ready,saved,initialCount:initial.filter(({day})=>!day.waitingThrough||day.waitingThrough<=day.date).length,main:records.filter(record=>ready.includes(record)||initial.includes(record)||saved.includes(record)),upcoming,openingGroups:openingTimes.map(opensAt=>({opensAt,records:upcoming.filter(({day})=>day.opensAt===opensAt)})),
  arrangements:records.filter(record=>record.day.kind==='arrangement'&&!initial.includes(record)),
  continuing:records.filter(({day})=>day.kind==='preview'&&(day.waitingThrough||day.initialWaiting)),
  blocked:records.filter(({day})=>day.kind==='metric'&&!day.editable)};
}
