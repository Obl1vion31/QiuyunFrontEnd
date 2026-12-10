import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceDelayClock} from '../src/db/performance-delay';
import {performanceDelayDayItems,performanceDelayReviewBasis,delayReviewResult} from '../src/db/performance-delay-review';
import {delayDayCount} from '../src/db/schedule-rules.mjs';
const planned=new Date('2026-11-20T10:00:00+08:00');
test('新主表只列非零时段，保留原dayNumber，边界旧记录不能增加扣款',()=>{
  for(const [actual,count,oldCount] of [['2026-11-20T12:00:00+08:00',0,1],['2026-11-20T12:01:00+08:00',1,1],['2026-11-21T12:00:00+08:00',1,2],['2026-11-21T12:01:00+08:00',2,2]] as const){
    const end=new Date(actual),clock=performanceDelayClock(planned,end),days=performanceDelayDayItems(clock,end,0,[]);
    assert.equal(days.length,count);assert.equal(delayDayCount(planned,end),oldCount);
    assert.ok(days.every((day,index)=>day.dayNumber===index+1&&day.from<day.through));
  }
});
test('逐日允许部分更正，拒绝重复或伪造，空更正保留来源判断',()=>{
  const actual=new Date('2026-11-22T10:00:00+08:00'),clock=performanceDelayClock(planned,actual),dayItems=performanceDelayDayItems(clock,actual,2,[]);
  const delay={days:clock.days,basis:'current',legacyBasis:'legacy',dayItems};
  const reviews=dayItems.map(day=>({dayNumber:day.dayNumber,original:day.original,responsibility:'self' as const,reason:'核实说明'}));
  const decision={note:'',confirmed:true,delayBasis:'current',delayDayReviews:reviews};
  assert.equal(delayReviewResult(delay,decision).chargedDays,2);
  const partial = delayReviewResult(delay,{...decision,delayDayReviews:reviews.slice(1)});
  assert.deepEqual([partial.reviewed,partial.chargedDays,partial.unassignedDays],[true,1,1]);
  for(const entries of [[],[reviews[0],reviews[0]],reviews.map((row,i)=>i?row:{...row,original:{...row.original,reason:'伪造'}})])assert.equal(delayReviewResult(delay,{...decision,delayDayReviews:entries}).reviewed,false);
  assert.equal(delayReviewResult(delay,{...decision,delayBasis:'changed'}).reviewed,false);
  assert.equal(delayReviewResult({...delay,days:0,dayItems:[]},{...decision,delayDayReviews:[]}).reviewed,false);
  assert.equal(delayReviewResult(delay,{note:'旧核对',confirmed:true,delayBasis:'legacy',waivedDelayDays:1,decisionEvidence:'旧凭据'}).chargedDays,1);
  assert.equal(delayReviewResult(delay,{...decision,delayDayReviews:reviews.map(row=>({...row,responsibility:'requester'}))}).chargedDays,0);
});
test('新依据包括原记录修订、时间及需求，排序不造成假变化',()=>{
  const actual=new Date('2026-11-22T10:00:00+08:00'),schedule={plannedPublishAt:planned,actualPublishAt:actual,planRevision:1};
  const base=performanceDelayReviewBasis(schedule,[],[]);
  assert.notEqual(base,performanceDelayReviewBasis({...schedule,planRevision:2},[],[]));
  assert.notEqual(base,performanceDelayReviewBasis({...schedule,actualPublishAt:new Date(actual.getTime()+60000)},[],[]));
});
