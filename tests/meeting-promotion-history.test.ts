import assert from 'node:assert/strict';
import {test} from 'node:test';
import React,{createElement} from 'react';
(globalThis as any).React=React;
import {renderToStaticMarkup} from 'react-dom/server';
import {registerHooks} from 'node:module';
// Node 的服务端组件断言跳过 CSS 载入；真实样式另由实际运行包的浏览器检查。
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {SparkTrend}=await import('../src/components/ReportCharts');
import {promotionMeetingHistories,promotionMeetingHistoryTrend,promotionHistoryStage,promotionHistoryHref,type PromotionHistorySource,type SavedPromotionHistoryCard} from '../src/db/meeting-promotion-history';

const cutoff={id:'current',meetingAt:'2026-12-03T22:35:00+08:00',createdAt:'2026-12-03T12:00:00Z',periodEnd:'2026-12-02'};
const identities=[{scheduleId:'v1',contentId:'post',contentName:'第二轮③旧标题',versionNumber:1},{scheduleId:'v2',contentId:'post',contentName:'第二轮③',versionNumber:2}];
const card=(extra:Partial<SavedPromotionHistoryCard>={}):SavedPromotionHistoryCard=>({key:'testing',scheduleId:'v2',contentId:'post',contentName:'第二轮③',versionNumber:2,stageType:'testing',startedOn:'2026-11-17',endedOn:'2026-11-19',dataRange:{from:'2026-11-17',through:'2026-11-19'},total:{spend:635.72,actualOpenCount:2,actualLeadCount:2,actualOpenCost:317.86,actualLeadCost:317.86},...extra});
function source(id:string,at:string,cards:SavedPromotionHistoryCard[],extra:Partial<PromotionHistorySource['meeting']>={}):PromotionHistorySource{
 return {meeting:{id,name:id,meetingType:'weekly',status:'completed',meetingAt:at,createdAt:at,periodEnd:'2026-11-19',...extra},versions:[{id:id+'-version',versionNumber:2,lifecycleStatus:'finalized',invalidatedAt:null,createdAt:new Date(at),snapshot:{finalizationStage:'post',generated:{promotions:cards}}}]};
}
const current={key:'current',contentId:'post',scheduleId:'v2',stageType:'scaling',versionNumber:2,startedOn:'2026-11-21',endedOn:'2026-12-02',dataRange:{from:'2026-11-22',through:'2026-11-28'},total:{actualLeadCost:null}};

test('上次周会的317.86直接读取原结果，零值补充和会前累计不冒充历史',()=>{
 const last=source('周会三','2026-11-20T23:46:00+08:00',[{...card(),ownHistory:[{actualOpenCost:496.26,actualLeadCost:992.52}]} as SavedPromotionHistoryCard]);
 const before=JSON.stringify(last),history=promotionMeetingHistories(cutoff,[last],identities).post;
 assert.equal(history.length,1);assert.deepEqual([history[0].from,history[0].through,history[0].actualOpenCost,history[0].actualLeadCost],['2026-11-17','2026-11-19',317.86,317.86]);
 assert.equal(promotionHistoryStage(history[0]),'测试');assert.equal(JSON.stringify(last),before);
 const trend=promotionMeetingHistoryTrend(current,history);assert.equal(trend.length,2);assert.equal(trend[0].stageLabel,'测试');assert.equal(trend[0].value,317.86);assert.equal(trend[1].stageLabel,'放量');assert.equal(trend[1].value,null);
 assert.match(promotionHistoryHref(history[0]),/meeting=.*&version=2$/);
});
test('跨内容版本逐次列出，保留原版本名、未知成本及真实区间',()=>{
 const old=source('周会一','2026-11-09T20:04:00+08:00',[card({scheduleId:'v1',versionNumber:1,contentName:'第二轮③旧标题',dataRange:{from:'2026-10-29',through:'2026-11-07'},total:{spend:836.39,actualOpenCount:1,actualLeadCount:0,actualOpenCost:836.39,actualLeadCost:null}})],{periodEnd:'2026-11-08'});
 const last=source('周会三','2026-11-20T23:46:00+08:00',[card()]);
 const history=promotionMeetingHistories(cutoff,[old,last],identities).post;
 assert.deepEqual(history.map(row=>[row.meetingName,row.versionNumber,row.actualOpenCost,row.actualLeadCost]),[['周会三',2,317.86,317.86],['周会一',1,836.39,null]]);
 assert.equal(history[1].contentName,'第二轮③旧标题');
});
test('排除月会、会前、草稿、后续会议、当前会议及越过截止日期的数据',()=>{
 const valid=source('有效','2026-11-20T20:00:00+08:00',[card()]);
 const monthly=source('月会','2026-11-20T20:00:00+08:00',[card()],{meetingType:'monthly'});
 const pre=source('会前','2026-11-20T20:00:00+08:00',[card()]);pre.versions[0].snapshot.finalizationStage='pre';
 const draft=source('草稿','2026-11-20T20:00:00+08:00',[card()],{status:'draft'});
 const future=source('后续','2026-12-04T20:00:00+08:00',[card()]);
 const self=source('current',cutoff.meetingAt,[card()]);
 const laterData=source('超出截止','2026-11-20T20:00:00+08:00',[card({dataRange:{from:'2026-12-01',through:'2026-12-03'}})]);
 assert.deepEqual(promotionMeetingHistories(cutoff,[monthly,pre,draft,future,self,laterData,valid],identities).post.map(row=>row.meetingName),['有效']);
});
test('一场会议只取最新有效定稿，忽略更高的草稿和恢复后失效版本',()=>{
 const row=source('修订','2026-11-20T20:00:00+08:00',[card()]);
 row.versions.push({...row.versions[0],id:'draft',versionNumber:3,lifecycleStatus:'draft'},
  {...row.versions[0],id:'invalid',versionNumber:4,invalidatedAt:new Date()},
  {...row.versions[0],id:'latest',versionNumber:5,snapshot:{finalizationStage:'post',generated:{promotions:[card({total:{actualOpenCost:300,actualLeadCost:250}})]}}});
 const history=promotionMeetingHistories(cutoff,[row],identities).post;
 assert.equal(history.length,1);assert.equal(history[0].meetingVersionNumber,5);assert.equal(history[0].actualLeadCost,250);
 row.versions.push({...row.versions[0],id:'new-pre',versionNumber:6,snapshot:{finalizationStage:'pre'}});
 assert.equal(promotionMeetingHistories(cutoff,[row],identities).post.length,0,'最新有效会前版本不借用更早会后版本');
});
test('同场来源重复去重，跨场相同或重叠区间仍分别保留',()=>{
 const a=source('先开','2026-11-18T20:00:00+08:00',[card()]);
 a.versions[0].snapshot.generated!.promotionSnapshots=[{snapshot:{rows:[card()]}}];
 const b=source('后开','2026-11-20T20:00:00+08:00',[card()]);
 const history=promotionMeetingHistories(cutoff,[a,b],identities).post;
 assert.equal(history.length,2);assert.deepEqual(history.map(row=>row.meetingName),['后开','先开']);
});
test('旧格式只从该次保存的事实找日期，保留原成本并支持旧阶段快照',()=>{
 const legacy=card({contentId:undefined,contentName:undefined,versionNumber:undefined,total:undefined,dataRange:undefined,actualOpenCost:317.86,actualLeadCost:317.86,
  facts:[{metricDate:'2026-11-17',spend:635.72,actualOpenCount:2,actualLeadCount:2},{metricDate:'2026-11-20',spend:0,actualOpenCount:0,actualLeadCount:0}] as any});
 const saved=source('旧格式','2026-11-20T20:00:00+08:00',[]);saved.versions[0].snapshot.generated!.promotionSnapshots=[{snapshot:{rows:[legacy]}}];
 const [entry]=promotionMeetingHistories(cutoff,[saved],identities).post;
 assert.equal(entry.versionNumber,2);assert.equal(entry.from,'2026-11-17');assert.equal(entry.through,'2026-11-17');assert.equal(entry.actualLeadCost,317.86);
});
test('真实零成本、零人数和没有历史分别保留，不用0填未知',()=>{
 const zero=source('零成本','2026-11-20T20:00:00+08:00',[card({total:{spend:0,actualOpenCount:1,actualLeadCount:1,actualOpenCost:0,actualLeadCost:0}})]);
 const missing=source('零人数','2026-11-21T20:00:00+08:00',[card({dataRange:null,total:{spend:0,actualOpenCount:0,actualLeadCount:0,actualOpenCost:null,actualLeadCost:null}})]);
 const history=promotionMeetingHistories(cutoff,[zero,missing],identities).post;
 assert.equal(history[0].actualLeadCost,null);assert.equal(history[0].actualLeadCount,0);assert.equal(history[1].actualLeadCost,0);
 assert.deepEqual(promotionMeetingHistories(cutoff,[],identities).post,[]);
});
test('重测轮次和补充记录单独标明，都保留在最近四次走势中',()=>{
 const first=card(),second=card({key:'cycle-2',testCycleNumber:2,dataRange:{from:'2026-11-20',through:'2026-11-20'}}),supplement=card({key:'supplement',kind:'supplement',dataRange:{from:'2026-11-21',through:'2026-11-21'}});
 const history=promotionMeetingHistories(cutoff,[source('多轮','2026-11-22T20:00:00+08:00',[first,second,supplement])],identities).post;
 assert.equal(history.length,3);assert.equal(promotionHistoryStage(history[0]),'测试 · 补充记录');assert.equal(promotionHistoryStage(history[1]),'测试第2轮');
 const trend=promotionMeetingHistoryTrend({...current,stageType:'testing'},history);
 assert.equal(trend.length,4);assert.equal(trend.filter(point=>!point.current).length,3);assert(trend.some(point=>point.key===history[0].key));
});

test('四次包含本次，按真实复盘先后保留跨阶段、跨版本、未知和零成本',()=>{
 const sources=Array.from({length:6},(_,i)=>source('周会'+i,`2026-11-${10+i}T20:00:00+08:00`,[card({scheduleId:i%2?'v1':'v2',versionNumber:i%2?1:2,stageType:i%2?'testing':'scaling',total:{actualLeadCost:i===5?null:i===4?0:100+i}})]));
 const history=promotionMeetingHistories(cutoff,sources,identities).post;
 const trend=promotionMeetingHistoryTrend(current,history);
 assert.equal(trend.length,4);assert.deepEqual(trend.map(point=>point.meetingName),['周会3','周会4','周会5',undefined]);
 assert.deepEqual(trend.map(point=>point.value),[103,0,null,null]);assert.deepEqual(trend.map(point=>point.stageLabel),['测试','放量','测试','放量']);
 assert.deepEqual(trend.map(point=>point.versionNumber),[1,2,1,2]);assert.equal(trend.at(-1)!.current,true);
});
test('逐帖走势给未知成本留位置，公共图表的默认缺值规则保持',()=>{
 const points=[{from:'2026-11-17',through:'2026-11-19',value:0},{from:'2026-11-21',through:'2026-12-02',value:null,current:true}];
 const normal=renderToStaticMarkup(createElement(SparkTrend,{points,label:'默认走势',interactive:true}));
 const ownHistory=renderToStaticMarkup(createElement(SparkTrend,{points,label:'本帖历史',interactive:true,showMissingPoints:true,axis:'version'}));
 assert.equal((normal.match(/class="report-trend-point"/g)??[]).length,1);assert(!normal.includes('data-missing="true"'));
 assert.equal((ownHistory.match(/class="report-trend-point"/g)??[]).length,2);assert(ownHistory.includes('data-missing="true"'));assert(ownHistory.includes('report-trend-missing'));
 assert(!normal.includes('report-period-highlight'));assert(!ownHistory.includes('report-period-highlight'));
 assert(!ownHistory.includes('NaN'));assert(!ownHistory.includes('L288,'),'不跨未知值连线');
});
