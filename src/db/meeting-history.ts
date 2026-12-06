/** 历史比较只返回算法实际使用的字段；完整冻结快照仍由版本展示、回溯和 PDF 读取。 */
import {and,eq,inArray,isNull,lte,ne,or,sql,type SQL} from 'drizzle-orm';
import type {Database} from './client';
import {promotionMeetingHistories,type PromotionHistoryCutoff,type PromotionHistorySource,type SavedPromotionHistoryCard} from './meeting-promotion-history';
import {operationsReviewMeetingVersion as versions,operationsReviewMeeting as meetings,operationsContentSchedule as schedules,operationsContentVersion as contentVersions} from './schema';

function objectFields(value:SQL,keys:readonly string[]):SQL {
  // 通过原有键投影，保留“缺失”和显式 null 的区别（如 dataRange）。
  return sql`(select coalesce(jsonb_object_agg(key,value),'{}'::jsonb)
    from jsonb_each(coalesce(nullif(${value},'null'::jsonb),'{}'::jsonb)) as fields(key,value)
    where key in (${sql.join(keys.map(key=>sql`${key}`),sql`, `)}))`;
}
function arrayFields(value:SQL,keys:readonly string[]):SQL {
  return sql`(select coalesce(jsonb_agg(${objectFields(sql`item`,keys)} order by position),'[]'::jsonb)
    from jsonb_array_elements(coalesce(nullif(${value},'null'::jsonb),'[]'::jsonb)) with ordinality as items(item,position))`;
}
const promotionFields=['key','originKey','campaignId','scheduleId','stageType','startedOn','endedOn','originalStageStartedOn',
  'facts','total','dataRange','actualLeadCost','comparisonOnly','events','sourceHash','subjectId','categoryId',
  'contentId','contentName','versionNumber','kind','additionOnly','testCycleNumber','spend','actualOpenCount','actualLeadCount','actualOpenCost'];
const nonPromotionFields=['key','scheduleId','checkpointType','checkpoint','sourceHash','comparisonOnly'];

export const meetingNonPromotionSelections=arrayFields(sql`${versions.snapshot}#>'{generated,nonPromotions}'`,['scheduleId','checkpointType','checkpoint']);
export const weeklyHistorySnapshot=sql<Record<string,any>>`jsonb_build_object(
  'finalizationStage', ${versions.snapshot}->'finalizationStage',
  'meeting', ${objectFields(sql`${versions.snapshot}->'meeting'`,['periodEnd'])},
  'draft', jsonb_build_object('promotionInputs', (
    select coalesce(jsonb_object_agg(key,${objectFields(sql`value`,['confirmed','rateNeedsReview','clickRate','rateRange'])}),'{}'::jsonb)
    from jsonb_each(coalesce(nullif(${versions.snapshot}#>'{draft,promotionInputs}','null'::jsonb),'{}'::jsonb)) as inputs(key,value))),
  'generated', jsonb_build_object(
    'reportMetrics', ${objectFields(sql`${versions.snapshot}#>'{generated,reportMetrics}'`,['scope','current'])},
    'promotions', ${arrayFields(sql`${versions.snapshot}#>'{generated,promotions}'`,promotionFields)},
    'nonPromotions', ${arrayFields(sql`${versions.snapshot}#>'{generated,nonPromotions}'`,nonPromotionFields)},
    'promotionSnapshots', (
      select coalesce(jsonb_agg(jsonb_build_object('snapshot',jsonb_build_object('rows',${arrayFields(sql`ref#>'{snapshot,rows}'`,promotionFields)})) order by position),'[]'::jsonb)
      from jsonb_array_elements(coalesce(nullif(${versions.snapshot}#>'{generated,promotionSnapshots}','null'::jsonb),'[]'::jsonb)) with ordinality as refs(ref,position))))`;

/** 阅读旧定稿时只补充来源表，不更新冻结材料；旧格式仅投影日期计算所需的指标。 */
export async function readPromotionMeetingHistories(db:Database,cutoff:PromotionHistoryCutoff,cards:SavedPromotionHistoryCard[]){
 const contentIds=[...new Set(cards.flatMap(card=>card.contentId?[card.contentId]:[]))];
 const scheduleIds=[...new Set(cards.flatMap(card=>card.scheduleId?[card.scheduleId]:[]))];
 if(!contentIds.length&&!scheduleIds.length)return {};
 const identities=await db.select({scheduleId:schedules.id,contentId:contentVersions.contentId,contentName:contentVersions.contentName,versionNumber:contentVersions.versionNumber})
  .from(schedules).innerJoin(contentVersions,eq(schedules.contentVersionId,contentVersions.id))
  .where(or(inArray(contentVersions.contentId,contentIds),inArray(schedules.id,scheduleIds)));
 // 新快照可独立识别帖子；已移除排期的旧版本仍可按其冻结身份读取。
 const known=new Set(identities.map(post=>post.scheduleId));
 for(const card of cards)if(card.scheduleId&&card.contentId&&card.versionNumber!=null&&!known.has(card.scheduleId)){
  identities.push({scheduleId:card.scheduleId,contentId:card.contentId,contentName:card.contentName??'',versionNumber:card.versionNumber});known.add(card.scheduleId);
 }
 const wantedContentIds=[...new Set(identities.map(post=>post.contentId))],wantedScheduleIds=identities.map(post=>post.scheduleId);
 if(!wantedContentIds.length)return {};
 const wanted=or(inArray(sql<string>`item->>'contentId'`,wantedContentIds),inArray(sql<string>`item->>'scheduleId'`,wantedScheduleIds))!;
 const fields=['key','scheduleId','contentId','contentName','versionNumber','stageType','startedOn','endedOn','testCycleNumber','kind','additionOnly','comparisonOnly','dataRange','total','spend','actualOpenCount','actualLeadCount','actualOpenCost','actualLeadCost'];
 const historyRows=(value:SQL):SQL=>sql`(select coalesce(jsonb_agg(
  ${objectFields(sql`item`,fields)} || case when item ? 'dataRange' then '{}'::jsonb else jsonb_build_object('facts',${arrayFields(sql`item->'facts'`,['metricDate','spend','platformOpenCount','platformLeadCount','actualOpenCount','actualLeadCount'])}) end
  order by position),'[]'::jsonb)
  from jsonb_array_elements(coalesce(nullif(${value},'null'::jsonb),'[]'::jsonb)) with ordinality as items(item,position) where ${wanted})`;
 const snapshot=sql<PromotionHistorySource['versions'][number]['snapshot']>`jsonb_build_object(
  'finalizationStage',${versions.snapshot}->'finalizationStage',
  'generated',jsonb_build_object('promotions',${historyRows(sql`${versions.snapshot}#>'{generated,promotions}'`)},
   'promotionSnapshots',(select coalesce(jsonb_agg(jsonb_build_object('snapshot',jsonb_build_object('rows',${historyRows(sql`ref#>'{snapshot,rows}'`)})) order by position),'[]'::jsonb)
    from jsonb_array_elements(coalesce(nullif(${versions.snapshot}#>'{generated,promotionSnapshots}','null'::jsonb),'[]'::jsonb)) with ordinality as refs(ref,position))))`;
 const rows=await db.select({
  meeting:{id:meetings.id,name:meetings.name,meetingType:meetings.meetingType,status:meetings.status,meetingAt:meetings.meetingAt,createdAt:meetings.createdAt,periodEnd:meetings.periodEnd},
  version:{id:versions.id,versionNumber:versions.versionNumber,lifecycleStatus:versions.lifecycleStatus,invalidatedAt:versions.invalidatedAt,finalizedAt:versions.finalizedAt,createdAt:versions.createdAt,snapshot},
 }).from(versions).innerJoin(meetings,eq(versions.meetingId,meetings.id)).where(and(ne(meetings.id,cutoff.id),eq(meetings.meetingType,'weekly'),eq(meetings.status,'completed'),
  lte(meetings.meetingAt,new Date(cutoff.meetingAt)),lte(meetings.periodEnd,cutoff.periodEnd),ne(versions.lifecycleStatus,'draft'),isNull(versions.invalidatedAt)));
 const sources=new Map<string,PromotionHistorySource>();
 for(const row of rows){let source=sources.get(row.meeting.id);if(!source){source={meeting:row.meeting,versions:[]};sources.set(row.meeting.id,source);}source.versions.push(row.version);}
 return promotionMeetingHistories(cutoff,[...sources.values()],identities);
}
