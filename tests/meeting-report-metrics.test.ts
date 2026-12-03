import assert from 'node:assert/strict';
import {test} from 'node:test';
import {weeklyReportMetrics,type MeetingReportHistory} from '../src/db/meeting-report-metrics';
import type {PromotionFact} from '../src/db/promotion-overview';
const now=new Date('2026-12-03T10:00:00+08:00');
const campaign=(id:string,scheduleId=id)=>({id,scheduleId,startedOn:'2026-10-01',endedOn:null,initialStage:'scaling',currentStage:'scaling',currentStatus:'scaling'});
const fact=(campaignId:string,metricDate:string,spend:number,extra:Partial<PromotionFact>={}):PromotionFact=>({id:crypto.randomUUID(),campaignId,metricDate,spend,dailyStatus:'active',stageTypeSnapshot:'scaling',actualOpenCount:2,actualLeadCount:1,platformOpenCount:3,platformLeadCount:2,reviewDecision:'scaling_continue',note:null,...extra});
const context=(campaigns:ReturnType<typeof campaign>[],metrics:PromotionFact[])=>({campaigns,metrics,meetingDecisions:[],stateChanges:[],pauses:[],targets:[],holds:[],waitRanges:[]}) as unknown as Parameters<typeof weeklyReportMetrics>[0];
const meeting=(id:string,from='2026-11-20',through='2026-12-02',at='2026-12-03T09:00:00+08:00')=>({id,name:'周会 '+id,periodStart:from,periodEnd:through,meetingAt:new Date(at),createdAt:new Date(at)});
const run=(facts:PromotionFact[],m=meeting('current'),history:MeetingReportHistory[]=[])=>weeklyReportMetrics(context([campaign('a')],facts),facts,m,history,now);
function prior(id:string,from:string,through:string,at:string,spend:number):MeetingReportHistory{
 const m=meeting(id,from,through,at),result=run([fact('a',from,spend)],m).current;
 return {meeting:{...m,meetingType:'weekly',status:'completed'},versions:[{versionNumber:0,lifecycleStatus:'finalized',invalidatedAt:null,snapshot:{finalizationStage:'post',generated:{reportMetrics:{scope:'all-promotion-facts',current:result}}}}]};
}
test('全量事实按排期版本去重，加权成本保留，阶段候选不改变本期总览',()=>{
 const facts=[fact('a','2026-10-25',100),fact('b','2026-10-26',20),fact('c','2026-10-25',0),fact('d','2026-10-25',0,{dailyStatus:'paused'}),fact('e','2026-10-25',15,{dailyStatus:'paused',recordKind:'test_residual'}),fact('f','2026-10-25',0,{recordKind:'test_residual'})];
 const result=weeklyReportMetrics(context([campaign('a','same'),campaign('b','same'),campaign('c'),campaign('d'),campaign('e'),campaign('f')],facts),facts,meeting('current','2026-10-25','2026-10-31'),[],now);
 assert.equal(result.current.posts,3);assert.equal(result.current.spend,135);assert.equal(result.current.actualOpenCost,11.25);assert.equal(result.previous,null);assert.equal(result.meetings.length,1);
});
test('十三天跨月区间的末点等于本期；上一场用冻结值，不平移区间或重算事实',()=>{
 const previous=prior('last','2026-11-04','2026-11-19','2026-11-20T09:00:00+08:00',7131.83);
 const result=run([fact('a','2026-11-20',2601.35),fact('a','2026-12-02',2538.28),fact('a','2026-11-10',99999)],meeting('current'),[previous]);
 assert.equal(result.current.spend,5139.63);assert.equal(result.previous?.values?.spend,7131.83);assert.equal(result.previous?.from,'2026-11-04');assert.equal(result.meetings.at(-1)?.from,'2026-11-20');assert.deepEqual(result.meetings.at(-1)?.values,{posts:1,spend:5139.63,actualOpenCost:1284.91,actualLeadCost:2569.82});
});
test('按开会顺序选最近三场，跨空档和重叠不切段，不按统计结束日重排',()=>{
 const history=[prior('one','2026-10-01','2026-10-31','2026-11-01T09:00:00+08:00',1),prior('two','2026-11-01','2026-11-19','2026-11-10T09:00:00+08:00',2),prior('three','2026-11-03','2026-11-09','2026-11-15T09:00:00+08:00',3),prior('four','2026-11-17','2026-11-22','2026-11-25T09:00:00+08:00',4)];
 const result=run([],meeting('current'),history.reverse());assert.deepEqual(result.meetings.map(p=>p.meetingId),['two','three','four','current']);assert.equal(result.previous?.meetingId,'four');
});
test('同场修订只取最新有效定稿，排除月会、会前、草稿、失效与未来会议',()=>{
 const valid=prior('valid','2026-11-01','2026-11-07','2026-11-08T09:00:00+08:00',10);
 valid.versions.push({...structuredClone(valid.versions[0]),versionNumber:1},{...structuredClone(valid.versions[0]),versionNumber:2,lifecycleStatus:'draft'},{...structuredClone(valid.versions[0]),versionNumber:3,invalidatedAt:now});
 const monthly=structuredClone(valid);monthly.meeting.id='monthly';monthly.meeting.meetingType='monthly';
 const pre=structuredClone(valid);pre.meeting.id='pre';pre.versions[1].snapshot.finalizationStage='pre';
 const draft=structuredClone(valid);draft.meeting.id='draft';draft.meeting.status='draft';
 const future=prior('future','2026-11-01','2026-11-07','2026-12-04T09:00:00+08:00',99);
 const result=run([],meeting('current'),[monthly,pre,draft,future,valid]);assert.deepEqual(result.meetings.map(p=>p.meetingId),['valid','current']);assert.equal(result.previous?.versionNumber,1);
});
test('上一场缺同口径总览仍保留位置，不跳到更早会议或借用阶段汇总',()=>{
 const older=prior('older','2026-11-01','2026-11-07','2026-11-08T09:00:00+08:00',10),missing=prior('missing','2026-11-08','2026-11-14','2026-11-15T09:00:00+08:00',20);
 delete missing.versions[0].snapshot.generated?.reportMetrics;
 const result=run([],meeting('current'),[older,missing]);assert.equal(result.previous?.meetingId,'missing');assert.equal(result.previous?.values,null);assert.equal(result.meetings[0].values?.spend,10);
});
test('真实零保留，缺数和本次未知成本不借用历史值；不催填今天',()=>{
 const facts=[fact('a','2026-10-25',0,{actualOpenCount:0,actualLeadCount:0})];
 const result=run(facts,meeting('current','2026-10-25','2026-11-02'),[prior('last','2026-10-01','2026-10-07','2026-10-08T09:00:00+08:00',1)]);
 assert.equal(result.current.posts,1);assert.equal(result.current.spend,0);assert.equal(result.current.actualOpenCost,null);assert.equal(result.meetings.at(-1)?.current,true);assert.equal(result.current.missing.length,8);
 const today=weeklyReportMetrics(context([campaign('a')],facts),facts,meeting('today','2026-10-25','2026-11-02'),[],new Date('2026-11-02T10:00:00+08:00'));assert.equal(today.current.missing.length,7);assert(!today.current.missing.some(m=>m.date==='2026-11-02'));
});
