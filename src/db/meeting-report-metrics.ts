import {promotionTotals,type PromotionFact} from './promotion-overview';
import type {readPromotionContext} from './promotion-pauses';
import {requiredPromotionStage} from './promotion-review-required';
import {previousDateKey,shanghaiDateKey} from './promotion-rules.mjs';
import {latestValidMeetingVersion} from './meeting-version-rules';
import type {operationsReviewMeeting} from './schema';

export function shiftReportDate(date:string,days:number){const value=new Date(date+'T00:00:00Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);}
type Context=Awaited<ReturnType<typeof readPromotionContext>>;
type Meeting=Pick<typeof operationsReviewMeeting.$inferSelect,'id'|'name'|'meetingAt'|'createdAt'|'periodStart'|'periodEnd'>;
export interface ReportValues {posts:number;spend:number|null;actualOpenCost:number|null;actualLeadCost:number|null}
export type ReportPeriod=ReturnType<typeof reportPeriod>;
export interface MeetingReportPoint {
 meetingId:string;meetingName:string;meetingAt:string;versionNumber:number|null;
 from:string;through:string;current:boolean;values:ReportValues|null;
}
export interface MeetingReportHistory {
 meeting:Meeting&{meetingType:string;status:string};
 versions:Array<{versionNumber:number;lifecycleStatus:string;invalidatedAt:Date|null;snapshot:{finalizationStage?:string;generated?:{reportMetrics?:{scope?:string;current?:ReportPeriod}}}}>;
}
export type WeeklyReportMetrics={scope:'all-promotion-facts';current:ReportPeriod}&(
 {basis:'meeting';previous:MeetingReportPoint|null;meetings:MeetingReportPoint[]}
 |{basis?:undefined;previous:ReportPeriod;weeks:ReportPeriod[]}
);
/** 全量事实口径独立于阶段候选；原阶段卡与历史汇总保持原义。 */
function reportPeriod(context:Context,facts:PromotionFact[],start:string,end:string,now:Date){
 const campaigns=new Map(context.campaigns.map(c=>[c.id,c]));
  const rows=facts.filter(f=>campaigns.has(f.campaignId)&&f.metricDate>=start&&f.metricDate<=end);
  const ids=new Set(rows.filter(f=>f.recordKind!=='test_residual'&&f.dailyStatus==='active'||Number(f.spend)>0).map(f=>campaigns.get(f.campaignId)!.scheduleId));
  const recorded=new Set(rows.filter(f=>f.recordKind!=='test_residual').map(f=>`${f.campaignId}:${f.metricDate}`));
  const missing:Array<{scheduleId:string;date:string}>=[];
  const cutoff=[end,previousDateKey(shanghaiDateKey(now))].sort()[0];
  for(const c of campaigns.values())for(let day=[start,c.startedOn].sort().at(-1)!;day<=[cutoff,c.endedOn??cutoff].sort()[0];day=shiftReportDate(day,1))if(!recorded.has(`${c.id}:${day}`)&&requiredPromotionStage(c,context,day))missing.push({scheduleId:c.scheduleId,date:day});
  return {...promotionTotals(rows),from:start,through:end,posts:ids.size,scheduleIds:[...ids].sort(),missing};
}
const values=(period:ReportPeriod):ReportValues=>({posts:period.posts,spend:period.spend,actualOpenCost:period.actualOpenCost,actualLeadCost:period.actualLeadCost});
const order=(a:Meeting,b:Meeting)=>new Date(a.meetingAt).getTime()-new Date(b.meetingAt).getTime()||new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()||a.id.localeCompare(b.id);
export function weeklyReportMetrics(context:Context,facts:PromotionFact[],meeting:Meeting,history:MeetingReportHistory[]=[],now=new Date()):Extract<WeeklyReportMetrics,{basis:'meeting'}>{
 const current=reportPeriod(context,facts,meeting.periodStart,meeting.periodEnd,now);
 const prior=history.filter(row=>row.meeting.id!==meeting.id&&row.meeting.meetingType==='weekly'&&row.meeting.status==='completed'&&order(row.meeting,meeting)<0)
  .flatMap(row=>{
   const version=latestValidMeetingVersion(row.versions);
   if(!version||version.snapshot.finalizationStage!=='post')return [];
   const saved=version.snapshot.generated?.reportMetrics;
   const result=saved?.scope==='all-promotion-facts'?saved.current:undefined;
   return [{meeting:row.meeting,point:{meetingId:row.meeting.id,meetingName:row.meeting.name,meetingAt:new Date(row.meeting.meetingAt).toISOString(),versionNumber:version.versionNumber,from:result?.from??row.meeting.periodStart,through:result?.through??row.meeting.periodEnd,current:false,values:result?values(result):null} satisfies MeetingReportPoint}];
  }).sort((a,b)=>order(a.meeting,b.meeting)).slice(-3).map(row=>row.point);
 const point:MeetingReportPoint={meetingId:meeting.id,meetingName:meeting.name,meetingAt:new Date(meeting.meetingAt).toISOString(),versionNumber:null,from:current.from,through:current.through,current:true,values:values(current)};
 return {scope:'all-promotion-facts',basis:'meeting',current,previous:prior.at(-1)??null,meetings:[...prior,point]};
}
