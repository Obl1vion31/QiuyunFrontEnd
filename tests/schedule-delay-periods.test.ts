import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dailyDelayPeriods} from '../src/db/schedule-delay-periods';
const planned=new Date('2026-11-20T10:00:00+08:00');
test('两小时整不产生计扣时段，超过后保留原第一天天号',()=>{
 assert.deepEqual(dailyDelayPeriods(planned,new Date('2026-11-20T12:00:00+08:00')),[]);
 assert.deepEqual(dailyDelayPeriods(planned,new Date('2026-11-20T12:01:00+08:00')),[{dayNumber:1,from:'2026-11-20T04:00:00.000Z',through:'2026-11-20T04:01:00.000Z'}]);
});
test('连续24小时边界只列实际发生的时段，不添加零长度一天',()=>{
 const boundary=dailyDelayPeriods(planned,new Date('2026-11-21T12:00:00+08:00'));
 assert.equal(boundary.length,1);
 const after=dailyDelayPeriods(planned,new Date('2026-11-21T12:01:00+08:00'));
 assert.equal(after.length,2);assert.equal(after[1].dayNumber,2);assert.equal(after[0].through,after[1].from);
});
test('未来实发只要求已发生时段，九天示例和跨月连续保留',()=>{
 assert.equal(dailyDelayPeriods(planned,new Date('2026-11-29T10:00:00+08:00')).length,9);
 const partial=dailyDelayPeriods(planned,new Date('2026-12-02T10:00:00+08:00'),new Date('2026-11-21T10:00:00+08:00'));
 assert.equal(partial.length,1);assert.equal(partial[0].through,'2026-11-21T02:00:00.000Z');
});
