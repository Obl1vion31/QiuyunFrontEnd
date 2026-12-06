import assert from 'node:assert/strict';
import {test} from 'node:test';
import {continuousReviewItemSchema,nonPromotionItemSchema} from '../src/db/stage-review-validation';
import {isCurrentContinuousMetric,reviewStatisticsScope,formatReadDuration} from '../src/db/review-statistics';
const identity={scheduleId:'f471231a-5235-4567-a123-abcdef123456',checkpointType:'custom:f471231a-5235-4567-a123-abcdef123457',recordedThrough:'2026-12-03'};
test('持续复盘零值、未知点击率和可选秒数按真实含义保存',()=>{
 const zero=continuousReviewItemSchema.parse({...identity,readCount:'0',exposureCount:'0',averageReadDurationSeconds:''});
 assert.equal(zero.clickRate,null);assert.equal(zero.averageReadDurationSeconds,null);assert.equal(zero.threeSecondReadRate,null);assert.equal(zero.conclusion,null);
 assert.equal(continuousReviewItemSchema.parse({...identity,readCount:'0',exposureCount:'100'}).clickRate,0);
 const decimal=continuousReviewItemSchema.parse({...identity,readCount:'1200',exposureCount:'30000',averageReadDurationSeconds:'18.5'});
 assert.equal(decimal.clickRate,4);assert.equal(decimal.averageReadDurationSeconds,18.5);
 assert.equal(continuousReviewItemSchema.parse({...identity,readCount:0,exposureCount:0,averageReadDurationSeconds:'0'}).averageReadDurationSeconds,0);
 for(const patch of [{readCount:''},{readCount:-1},{readCount:1.5},{exposureCount:''},{averageReadDurationSeconds:-1},{averageReadDurationSeconds:'Infinity'},{readCount:101,exposureCount:100}])assert.equal(continuousReviewItemSchema.safeParse({...identity,readCount:0,exposureCount:100,...patch}).success,false);
});
test('常规复盘继续要求3秒阅读率，不能靠客户端字段伪装类型',()=>{
 assert.equal(nonPromotionItemSchema.safeParse({...identity,readCount:0,exposureCount:0,averageReadDurationSeconds:10,conclusion:null}).success,false);
 const standard=nonPromotionItemSchema.parse({...identity,readCount:0,exposureCount:0,threeSecondReadRate:0,conclusion:null,averageReadDurationSeconds:10});assert.equal(standard.threeSecondReadRate,0);assert.equal(standard.averageReadDurationSeconds,null);
});
test('旧区间只读且不冒充新累计，空时长不冒充零',()=>{
 assert.equal(reviewStatisticsScope({statisticsFrom:'2026-11-13'},true),'version_interval');assert.equal(reviewStatisticsScope({},true),'legacy_cumulative');assert.equal(reviewStatisticsScope({},false),'post_cumulative');
 assert.equal(isCurrentContinuousMetric({statisticsFrom:'2026-11-06'},'2026-11-06'),false);assert.equal(isCurrentContinuousMetric({statisticsScope:'version_cumulative',statisticsFrom:'2026-11-06'},'2026-11-06'),true);assert.equal(isCurrentContinuousMetric({statisticsScope:'version_cumulative',statisticsFrom:'2026-11-06'},'2026-11-07'),false);
 assert.equal(formatReadDuration(null),'—');assert.equal(formatReadDuration('0'),'0 秒');assert.equal(formatReadDuration('18.5'),'18.5 秒');
});
