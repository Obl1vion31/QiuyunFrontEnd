import {actualDataRange,type ActualDataRange} from './meeting-card-rules';
import {latestValidMeetingVersion} from './meeting-version-rules';
import type {LeadCostPoint} from './meeting-lead-trend';

type SavedTotals={spend?:number|null;actualOpenCount?:number|null;actualLeadCount?:number|null;actualOpenCost?:number|null;actualLeadCost?:number|null};
export interface SavedPromotionHistoryCard extends SavedTotals {
 key?:string;contentId?:string;scheduleId?:string;contentName?:string;versionNumber?:number;
 stageType?:string;startedOn?:string;endedOn?:string;testCycleNumber?:number;
 comparisonOnly?:boolean;kind?:string;additionOnly?:boolean;total?:SavedTotals;
 dataRange?:ActualDataRange;facts?:Parameters<typeof actualDataRange>[0];
}
export interface PromotionHistoryCutoff {
 id:string;meetingAt:Date|string;createdAt?:Date|string;periodEnd:string;
}
export interface PromotionHistorySource {
 meeting:PromotionHistoryCutoff&{name:string;meetingType:string;status:string};
 versions:Array<{id:string;versionNumber:number;lifecycleStatus:string;invalidatedAt:Date|null;finalizedAt?:Date|null;createdAt?:Date;snapshot:{finalizationStage?:string;generated?:{promotions?:SavedPromotionHistoryCard[];promotionSnapshots?:Array<{snapshot?:{rows?:SavedPromotionHistoryCard[]}}>}}}>;
}
export interface PromotionHistoryIdentity {scheduleId:string;contentId:string;contentName:string;versionNumber:number}
export interface PromotionMeetingHistoryEntry {
 key:string;contentId:string;scheduleId:string;contentName:string;versionNumber:number;
 meetingId:string;meetingVersionId:string;meetingVersionNumber:number;meetingName:string;meetingAt:string;finalizedAt:string;
 stageType:'testing'|'scaling';testCycleNumber?:number;supplement:boolean;
 dataRange:ActualDataRange;from:string|null;through:string|null;
 spend:number|null;actualOpenCount:number|null;actualLeadCount:number|null;actualOpenCost:number|null;actualLeadCost:number|null;
}
export type PromotionMeetingHistories=Record<string,PromotionMeetingHistoryEntry[]>;

const meetingOrder=(a:PromotionHistoryCutoff,b:PromotionHistoryCutoff)=>new Date(a.meetingAt).getTime()-new Date(b.meetingAt).getTime()
 ||new Date(a.createdAt??a.meetingAt).getTime()-new Date(b.createdAt??b.meetingAt).getTime()||a.id.localeCompare(b.id);
const numberOrNull=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?value:null;

/** 每行来自某场周会实际保存的逐帖结果；不读取 ownHistory，也不重算成本。 */
export function promotionMeetingHistories(cutoff:PromotionHistoryCutoff,sources:PromotionHistorySource[],identities:PromotionHistoryIdentity[]):PromotionMeetingHistories {
 const posts=new Map(identities.map(post=>[post.scheduleId,post]));
 const result:PromotionMeetingHistories={};
 for(const contentId of new Set(identities.map(post=>post.contentId)))result[contentId]=[];
 for(const source of sources){
  const {meeting}=source;
  if(meeting.id===cutoff.id||meeting.meetingType!=='weekly'||meeting.status!=='completed'||meetingOrder(meeting,cutoff)>=0||meeting.periodEnd>cutoff.periodEnd)continue;
  const version=latestValidMeetingVersion(source.versions);
  if(!version||version.snapshot.finalizationStage!=='post')continue;
  const generated=version.snapshot.generated;
  const cards=[...(generated?.promotions??[]),...(generated?.promotionSnapshots??[]).flatMap(ref=>ref.snapshot?.rows??[])];
  const seen=new Set<string>();
  for(const card of cards){
   if(card.comparisonOnly||!card.scheduleId||card.stageType!=='testing'&&card.stageType!=='scaling')continue;
   const identity=posts.get(card.scheduleId),contentId=card.contentId??identity?.contentId;
   const versionNumber=card.versionNumber??identity?.versionNumber;
   if(!contentId||!result[contentId]||versionNumber==null)continue;
   const dataRange=card.dataRange===undefined?(card.facts?actualDataRange(card.facts):null):card.dataRange;
   const from=dataRange?.from??card.startedOn??null,through=dataRange?.through??card.endedOn??null;
   if(through&&through>cutoff.periodEnd)continue;
   const supplement=card.kind==='supplement'||!!card.additionOnly;
   const key=[meeting.id,card.scheduleId,card.stageType,from??'',through??'',supplement?'supplement':'review'].join(':');
   if(seen.has(key))continue;
   seen.add(key);
   const totals=card.total??card;
   result[contentId].push({key,contentId,scheduleId:card.scheduleId,contentName:card.contentName??identity?.contentName??'',versionNumber,
    meetingId:meeting.id,meetingVersionId:version.id,meetingVersionNumber:version.versionNumber,meetingName:meeting.name,
    meetingAt:new Date(meeting.meetingAt).toISOString(),finalizedAt:new Date(version.finalizedAt??version.createdAt??meeting.meetingAt).toISOString(),
    stageType:card.stageType,testCycleNumber:card.testCycleNumber,supplement,dataRange,from,through,
    spend:numberOrNull(totals.spend),actualOpenCount:numberOrNull(totals.actualOpenCount),actualLeadCount:numberOrNull(totals.actualLeadCount),
    actualOpenCost:numberOrNull(totals.actualOpenCost),actualLeadCost:numberOrNull(totals.actualLeadCost)});
  }
 }
 for(const entries of Object.values(result))entries.sort((a,b)=>b.meetingAt.localeCompare(a.meetingAt)||(b.through??'').localeCompare(a.through??'')||b.versionNumber-a.versionNumber||a.key.localeCompare(b.key));
 return result;
}

export const promotionHistoryStage=(entry:Pick<PromotionMeetingHistoryEntry,'stageType'|'testCycleNumber'|'supplement'>)=>
 (entry.stageType==='testing'?(entry.testCycleNumber&&entry.testCycleNumber>1?`测试第${entry.testCycleNumber}轮`:'测试'):'放量')+(entry.supplement?' · 补充记录':'');
export const promotionHistoryHref=(entry:Pick<PromotionMeetingHistoryEntry,'meetingId'|'meetingVersionNumber'>)=>`/business/meeting-review?meeting=${encodeURIComponent(entry.meetingId)}&version=${entry.meetingVersionNumber}`;

export interface PromotionHistoryTrendPoint extends LeadCostPoint {stageLabel:string;actualLeadCount:number|null}

/** 最近四条真实复盘（含本次），保留跨阶段、跨内容版本、补充记录及未知成本的位置。 */
export function promotionMeetingHistoryTrend(card:{key:string;contentId:string;scheduleId:string;stageType:string;versionNumber:number;startedOn:string;endedOn:string;kind?:string;testCycleNumber?:number;dataRange?:ActualDataRange;facts?:Parameters<typeof actualDataRange>[0];total:{actualLeadCost:number|null;actualLeadCount?:number|null}},history:PromotionMeetingHistoryEntry[]):PromotionHistoryTrendPoint[]{
 const range=card.dataRange===undefined?(card.facts?actualDataRange(card.facts):null):card.dataRange;
 const points:PromotionHistoryTrendPoint[]=history.slice(0,3).reverse().map(entry=>({
  key:entry.key,from:entry.from??'',through:entry.through??'',value:entry.actualLeadCost,versionNumber:entry.versionNumber,
  meetingId:entry.meetingId,meetingVersion:entry.meetingVersionNumber,meetingName:entry.meetingName,
  stageLabel:promotionHistoryStage(entry),actualLeadCount:entry.actualLeadCount,
 }));
 points.push({key:card.key,from:range?.from??card.startedOn,through:range?.through??card.endedOn,value:card.total.actualLeadCost,
  versionNumber:card.versionNumber,current:true,actualLeadCount:card.total.actualLeadCount??null,
  stageLabel:promotionHistoryStage({stageType:card.stageType==='testing'?'testing':'scaling',testCycleNumber:card.testCycleNumber,supplement:card.kind==='supplement'})});
 return points;
}
