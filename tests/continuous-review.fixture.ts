import {randomUUID} from 'node:crypto';
import {eq} from 'drizzle-orm';
import type {Database} from '../src/db/client';
import * as s from '../src/db/schema';
import {seedLinkPost} from './monthly-plan-links.fixture';
import {syncContinuousCheckpoints} from '../src/db/continuous-schedule';
import {lockPromotionWorkflow} from '../src/db/promotion-pauses';

export async function recordTestDay(db:Database,scheduleId:string) {
  const [campaign]=await db.select().from(s.operationsPromotionCampaign)
    .where(eq(s.operationsPromotionCampaign.scheduleId,scheduleId));
  await db.insert(s.operationsPromotionDailyMetric).values({
    campaignId:campaign.id,metricDate:campaign.startedOn,stageTypeSnapshot:'testing',dailyStatus:'active',
    actualStatusSnapshot:'testing',spend:'0',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,
    reviewDecision:'test_continue',
  });
}

export async function seedContinuousReview(db:Database,{recordLatest=false}={}){
 const post=await seedLinkPost(db,'TMUA 推广后持续复盘 · 隔离验收样例','2026-11-06T10:00');
 const note=randomUUID().replaceAll('-','').slice(0,24);
 await db.update(s.operationsContent).set({operationType:'promotion_then_continuous',platformNoteId:note}).where(eq(s.operationsContent.id,post.content.id));
 await db.update(s.operationsContentSchedule).set({actualPublishAt:new Date('2026-11-06T02:00Z'),isPromoted:true,promotionStatus:'ended',finalReviewOn:'2026-12-15',completionStatus:'on_time',publicationUrl:'https://www.xiaohongshu.com/explore/'+note}).where(eq(s.operationsContentSchedule.id,post.schedule.id));
 const[campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:post.schedule.id,startedOn:'2026-11-06',dailyReviewEnabledOn:'2026-11-06',initialStage:'testing',currentStage:null,currentStatus:'ended',endedOn:'2026-11-12'}).returning();
 await db.insert(s.operationsPromotionStage).values([{campaignId:campaign.id,stageType:'testing',startedOn:'2026-11-06',endedOn:'2026-11-07',outcome:'start_scaling'},{campaignId:campaign.id,stageType:'scaling',startedOn:'2026-11-08',endedOn:'2026-11-12',outcome:'ended'}]);
 for(let day=6;day<=12;day++){const stage=day>=8?'scaling':'testing';await db.insert(s.operationsPromotionDailyMetric).values({campaignId:campaign.id,metricDate:'2026-11-'+String(day).padStart(2,'0'),dailyStatus:'active',actualStatusSnapshot:stage,stageTypeSnapshot:stage,sourceStageStartedOn:stage==='testing'?'2026-11-06':'2026-11-08',recordKind:'regular',reviewDecision:day===12?'ended':day===7?'start_scaling':stage==='testing'?'test_continue':'scaling_continue',spend:'10',platformOpenCount:1,actualOpenCount:1,platformLeadCount:1,actualLeadCount:1});}
 await db.transaction(async tx=>{await lockPromotionWorkflow(tx);await syncContinuousCheckpoints(tx,post.schedule.id,'隔离测试',new Date('2026-12-06T12:00:00+08:00'));});
 const nodes=await db.select().from(s.operationsNonPromotionCustomCheckpoint).where(eq(s.operationsNonPromotionCustomCheckpoint.scheduleId,post.schedule.id));
 async function record(through:string,readCount:number,exposureCount:number,legacy=false,seconds:number|null=null){
  const node=nodes.find(n=>n.dueOn===through)!;if(!node)throw Error('隔离样例节点生成失败：'+through);
  const scope=legacy?null:'version_cumulative' as const,checkpointType='custom:'+node.id,statisticsFrom=legacy?'2026-11-13':'2026-11-06';
  const [metric]=await db.insert(s.operationsContentPerformanceMetric).values({scheduleId:post.schedule.id,checkpointType,customCheckpointId:node.id,statisticsFrom,statisticsScope:scope,recordedThrough:through,readCount,exposureCount,clickRate:exposureCount?String(readCount/exposureCount*100):null,threeSecondReadRate:legacy?'60':null,averageReadDurationSeconds:seconds==null?null:String(seconds)}).returning();
  const values={scheduleId:post.schedule.id,checkpointType,customCheckpointId:node.id,metricId:metric.id,actualPublishAtSnapshot:new Date('2026-11-06T02:00Z'),subjectIdSnapshot:'tmua',subjectNameSnapshot:'TMUA',categoryIdSnapshot:'promotional-handout',categoryNameSnapshot:'推广讲义',contentNameSnapshot:'TMUA 推广后持续复盘 · 隔离验收样例',readCountSnapshot:readCount,exposureCountSnapshot:exposureCount,clickRateSnapshot:metric.clickRate,threeSecondReadRateSnapshot:metric.threeSecondReadRate,statisticsScopeSnapshot:scope,averageReadDurationSecondsSnapshot:metric.averageReadDurationSeconds,cohortSnapshot:{scope:legacy?'version_interval':'version_cumulative',statisticsFrom,recordedThrough:through},reviewedByLabel:'隔离测试'};
  const [review]=await db.insert(s.operationsNonPromotionReview).values(values).returning();await db.insert(s.operationsNonPromotionReviewVersion).values({reviewId:review.id,versionNumber:0,snapshot:{...values,recordedThrough:through},changeSummary:'隔离验收初始记录',changedByLabel:'隔离测试'});
  return {metric,review,key:post.schedule.id+':'+checkpointType};
 }
 const legacy=await record('2026-11-19',200,5000,true),prior=await record('2026-11-26',800,20000);
 const latest=recordLatest?await record('2026-12-03',1200,30000,false,18.5):null;
 const due=nodes.find(n=>n.dueOn==='2026-12-03')!;
 return {post,campaign,nodes,legacy,prior,latest,due,key:post.schedule.id+':custom:'+due.id};
}
