import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildScheduleComparison,legacyScheduleBaseline,type BaselineItem,type ExecutionRecord,type ScheduleBaseline} from '../src/db/schedule-baseline';
import {scheduleReasonRequired} from '../src/db/schedule-plan-policy';
const at=(day:number,hour='10')=>'2026-11-'+String(day).padStart(2,'0')+'T'+hour+':00:00+08:00';
const item=(id:string,day=10):BaselineItem=>({id,name:id,plannedAt:new Date(at(day)).toISOString(),versionId:id+'-v',versionNumber:0});
const record=(i:BaselineItem):ExecutionRecord=>({...i,createdAt:'2026-10-30T00:00:00Z',cancelledAt:null,actualAt:null,history:[]});
const baseline=(items:BaselineItem[]):ScheduleBaseline=>({schemaVersion:1,month:'2026-11',sealedAt:'2026-11-01T00:00:00Z',items});

test('笔记ID更正保留业务历史，不改变原周排期或产生恢复计划标记',()=>{
 const original=item('shared-note',7),live=record(original);
 live.history=[{kind:'note_id_correction',at:new Date(at(9)).toISOString(),actor:'employee',reason:'同步全部版本',before:{...original,platformNoteId:'old'},after:{...original,platformNoteId:'new'}}];
 const past=buildScheduleComparison([baseline([original])],[live],'2026-11-01','2026-11-07',new Date(at(30)));
 assert.equal(past.current,1);assert.equal(past.removed,0);assert.equal(past.rows[0].plannedAt,original.plannedAt);
 const current=buildScheduleComparison([baseline([original])],[live],'2026-11-01','2026-11-30',new Date(at(30)),'current');
 assert.equal(current.current,1);assert.equal(current.rows[0].changed,false);assert(!current.rows[0].flags.includes('已恢复原计划'));assert.equal(live.history.length,1);
});
test('月排期净构成25+4-1=28，新增后取消不占净新增，未知不伪造0',()=>{
 const original=Array.from({length:25},(_,n)=>item('base-'+n));
 const rows=original.map(record);rows[0].cancelledAt=at(3);
 rows.push(...Array.from({length:4},(_,n)=>record(item('new-'+n))));
 rows.push({...record(item('added-then-cancelled')),cancelledAt:at(4)});
 const result=buildScheduleComparison([baseline(original)],rows,'2026-11-01','2026-11-30',new Date(at(30)));
 assert.deepEqual([result.original,result.added,result.removed,result.current],[25,4,1,28]);
 const unknown=buildScheduleComparison([],rows,'2026-11-01','2026-11-30',new Date(at(30)));assert.equal(unknown.original,null);assert.equal(unknown.added,null);
});
test('周会回放截止结构，不让后来的改期覆盖当期；未来实发不计本期',()=>{
 const i=item('one',7),r=record(i);r.plannedAt=new Date(at(20)).toISOString();
 r.history=[{at:new Date(at(9)).toISOString(),actor:'staff',reason:'下周发布',before:{...i},after:{...r}}];
 r.actualAt=new Date(at(20)).toISOString();
 const result=buildScheduleComparison([baseline([i])],[r],'2026-11-01','2026-11-07',new Date(at(30)));
 assert.equal(result.current,1);assert.equal(result.removed,0);assert.equal(result.published,0);assert.equal(result.missing,1);assert.equal(result.rows[0].plannedAt,i.plannedAt);assert(!result.rows[0].flags.includes('漏发'));
});
test('真实同名排期按ID分别计数，实发按真实时间且不受当前应发范围限制',()=>{
 const a=item('a',7),b={...item('b',8),name:a.name},ra=record(a),rb=record(b);
 ra.actualAt=new Date(at(6)).toISOString();rb.actualAt=new Date(at(7)).toISOString();
 const result=buildScheduleComparison([baseline([a,b])],[ra,rb],'2026-11-01','2026-11-07',new Date(at(30)));
 assert.equal(result.original,1);assert.equal(result.published,2);assert.equal(result.rows.length,2);assert.equal(result.missing,0);
});
test('移出再移回恢复净构成，真实历史保留',()=>{
 const i=item('a'),r=record(i);
 r.history=[{at:new Date(at(3)).toISOString(),actor:'staff',reason:'调整',before:{...i},after:{...i,plannedAt:'2026-12-02T02:00:00Z'}},{at:new Date(at(4)).toISOString(),actor:'staff',reason:'恢复',before:{...i,plannedAt:'2026-12-02T02:00:00Z'},after:{...i}}];
 const result=buildScheduleComparison([baseline([i])],[r],'2026-11-01','2026-11-30',new Date(at(30)));
 assert.deepEqual([result.original,result.added,result.removed,result.current],[1,0,0,1]);assert.equal(result.rows[0].history.length,2);
});
test('旧封存只投影真实基准；定稿前同Week免理由、跨原Week和定稿后必填',()=>{
 assert.equal(legacyScheduleBaseline('2026-11',at(1),{items:[{id:'slot',group:{},schedule:{id:'a',name:'旧帖',plannedAt:at(7)}}]})?.items[0].plannedAt,new Date(at(7)).toISOString());
 assert.equal(legacyScheduleBaseline('2026-11',at(1),{items:[{id:'slot'}]}),null);
 assert.equal(scheduleReasonRequired(false,'2026-11',1,'2026-11-07'),null);
 assert(scheduleReasonRequired(false,'2026-11',1,'2026-11-15'));
 assert(scheduleReasonRequired(true,'2026-11',1,'2026-11-07'));
 assert.equal(scheduleReasonRequired(false,null,null,'2026-11-07'),null);
});

test('同毫秒多次调整按真实追加顺序回放',()=>{const i=item('tie',7),r=record(i);r.plannedAt=new Date(at(21)).toISOString();const middle={...i,plannedAt:new Date(at(14)).toISOString()};r.history=[{at:new Date(at(9)).toISOString(),actor:'staff',reason:'一次',before:{...i},after:middle},{at:new Date(at(9)).toISOString(),actor:'staff',reason:'二次',before:middle,after:{...r}}];const result=buildScheduleComparison([baseline([i])],[r],'2026-11-01','2026-11-07',new Date(at(30)));assert.equal(result.rows[0].plannedAt,i.plannedAt);});

test('跨月基准按排期ID去重，补建后的历史实发只计真实发生日',()=>{const a=item('shared',30),next={...a,plannedAt:'2026-12-01T02:00:00Z'},late={...record(item('late',12)),createdAt:'2026-12-03T02:00:00Z',actualAt:'2026-11-12T02:00:00Z'};const result=buildScheduleComparison([baseline([a]),{schemaVersion:1,month:'2026-12',sealedAt:'2026-12-01T00:00:00Z',items:[next]}],[record(a),late],'2026-11-01','2026-12-02',new Date('2026-12-05T00:00:00Z'));assert.equal(result.original,1);assert.equal(result.published,1);assert.equal(result.rows.find(r=>r.id==='late')!.plannedAt,null);});

test('月度当前净构成跟随最新排期，周会仍按截止日回放',()=>{const i=item('month-end',28),r=record(i);r.plannedAt='2026-12-05T02:00:00Z';r.history=[{at:'2026-12-02T02:00:00Z',actor:'staff',reason:'跨月接纳',before:{...i},after:{...r}}];const now=new Date('2026-12-04T00:00:00Z');const weekly=buildScheduleComparison([baseline([i])],[r],'2026-11-01','2026-11-30',now),monthly=buildScheduleComparison([baseline([i])],[r],'2026-11-01','2026-11-30',now,'current');assert.equal(weekly.current,1);assert.equal(monthly.current,0);assert.equal(monthly.removed,1);});

test('跨月只缺一个月原计划时保留已知月份的数量、增减和逐帖对照',()=>{
 const planned=item('planned',23),cancelled=item('cancelled',24),added=item('added',25),dec={...item('dec'),plannedAt:'2026-12-02T02:00:00Z'};
 const rows=[{...record(planned),actualAt:planned.plannedAt},{...record(cancelled),cancelledAt:at(25)},record(added),{...record(dec),actualAt:dec.plannedAt}];
 const result=buildScheduleComparison([baseline([planned,cancelled])],rows,'2026-11-23','2026-12-02',new Date('2026-12-03T12:00:00+08:00'));
 assert.equal(result.original,null,'不把已知月份当成整个区间的原计划总数');
 assert.deepEqual([result.current,result.published],[3,2]);
 const [nov,december]=result.monthComparisons!;
 assert.deepEqual([nov.from,nov.through,nov.original,nov.added,nov.removed,nov.current,nov.published],['2026-11-23','2026-11-30',2,1,1,2,1]);
 assert(nov.rows.find(r=>r.id==='added')!.flags.includes('新增'));
 assert.deepEqual([december.from,december.through,december.original,december.added,december.removed,december.current,december.published],['2026-12-01','2026-12-02',null,null,null,1,1]);
 assert(december.rows.every(r=>!r.added&&!r.removed));
});

test('分月核对使用同一截止时刻，期间跨月移动不重复计入应发和实发总数',()=>{
 const original=item('moved',30),live={...record(original),plannedAt:'2026-12-01T02:00:00Z',actualAt:'2026-12-01T03:00:00Z'};
 live.history=[{at:'2026-12-01T01:00:00Z',actor:'staff',reason:'移到本月初',before:{...original},after:{...live}}];
 const result=buildScheduleComparison([baseline([original])],[live],'2026-11-23','2026-12-02',new Date('2026-12-03T12:00:00+08:00'));
 assert.deepEqual([result.current,result.published],[1,1]);
 const [nov,dec]=result.monthComparisons!;
 assert.deepEqual([nov.original,nov.current,nov.removed,nov.published],[1,0,1,0]);
 assert.deepEqual([dec.original,dec.current,dec.published],[null,1,1]);
 assert.equal(nov.rows[0].plannedAt,live.plannedAt);
 assert.equal(result.monthComparisons!.reduce((n,p)=>n+p.current,0),result.current);
});

test('跨年及中间月份缺计划分别标明范围，真实零原计划仍可对照',()=>{
 const november={...baseline([]),month:'2026-11'},january={...baseline([]),month:'2027-01'};
 const result=buildScheduleComparison([november,january],[],'2026-11-23','2027-01-02',new Date('2027-01-03T12:00:00+08:00'));
 assert.deepEqual(result.monthComparisons!.map(p=>[p.month,p.from,p.through,p.original]),[['2026-11','2026-11-23','2026-11-30',0],['2026-12','2026-12-01','2026-12-31',null],['2027-01','2027-01-01','2027-01-02',0]]);
 const unknown=buildScheduleComparison([],[],'2026-11-23','2026-12-02',new Date('2026-12-03T12:00:00+08:00'));
 assert.equal(unknown.original,null);assert.equal(unknown.monthComparisons,undefined);
 const complete=buildScheduleComparison([november,{...november,month:'2026-12'}],[],'2026-11-23','2026-12-02',new Date('2026-12-03T12:00:00+08:00'));
 assert.equal(complete.original,0);assert.equal(complete.monthComparisons,undefined);
});
