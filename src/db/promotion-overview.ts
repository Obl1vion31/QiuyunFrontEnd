import {testingCycles,testingCycleOn} from './promotion-cycles.mjs';
import {normalizePromotionActualStatus,promotionActualLabels} from './promotion-successors.mjs';
import {promotionStateOn,promotionMetricStatus} from './promotion-state.mjs';
/** 生命周期只从现有日度事实计算；缺失、暂停与归档记录不补成投放零值。 */
import type {PromotionTimelineRow} from './promotion-pending';
import type {PromotionContext} from './promotion-state.mjs';
import type {JuguangMetricSource} from '../integrations/juguang-metric-types';
import {campaignPauseWindows,campaignWaitWindows,countPromotionDays,dateInWindows,effectivePromotionStatus,promotionLabels} from './promotion-state.mjs';
import {calculateActualPromotionCosts,nextDateKey,previousDateKey,promotionStageShares} from './promotion-rules.mjs';

export interface PromotionFact {
 impressionCount?:number|null;clickCount?:number|null;juguangSource?:JuguangMetricSource|null;
 updatedAt?:Date|string;
 id:string;campaignId:string;metricDate:string;dailyStatus:string;stageTypeSnapshot:string;
 spend:string|number;platformOpenCount:number;actualOpenCount:number;platformLeadCount:number;actualLeadCount:number;
 effectiveActualStatus?:string;reviewDecision:string;note:string|null;actualStatusSnapshot?:string|null;recordKind?:string;sourceStageStartedOn?:string|null;
}
export interface OverviewCampaign {
 id:string;scheduleId:string;startedOn:string;endedOn:string|null;initialStage:string;currentStage:string|null;currentStatus:string;
}
export interface OverviewStage {campaignId:string;stageType:string;startedOn:string;endedOn:string|null}
export function promotionTotals(metrics:PromotionFact[]){
 // 同一笔记同日由多个在投版本预览。平台数据在跨版汇总只计一次，人工核对的人数仍取各行。
 const seen=new Set<string>();
 const facts=metrics.flatMap(m=>{
  const source=m.juguangSource;
  if(!source)return [m];
  const key=(id:number)=>[m.metricDate,source.noteId,id].join(':');
  const fresh=source.advertiserIds.filter(id=>!seen.has(key(id)));
  for(const id of fresh)seen.add(key(id));
  if(fresh.length===source.advertiserIds.length)return [m];
  if(!fresh.length||!source.accounts)return [];
  // 两次读取之间有账户新增数据时，仅加入此前没有算过的账户。
  return source.accounts.filter(a=>fresh.includes(a.advertiserId)).map(a=>({...m,...a}));
 });
 const sum=(key:'spend'|'platformOpenCount'|'actualOpenCount'|'platformLeadCount'|'actualLeadCount')=>{
  const rows=key==='actualOpenCount'||key==='actualLeadCount'?metrics:facts;
  return metrics.length?Math.round(rows.reduce((n,row)=>n+Number(row[key]),0)*100)/100:null;
 };
 const spend=sum('spend'),actualOpenCount=sum('actualOpenCount'),actualLeadCount=sum('actualLeadCount');
 const costs=spend==null?{actualOpenCost:null,actualLeadCost:null}:calculateActualPromotionCosts({spend,actualOpenCount:actualOpenCount??0,actualLeadCount:actualLeadCount??0});
 return {spend,platformOpenCount:sum('platformOpenCount'),actualOpenCount,platformLeadCount:sum('platformLeadCount'),actualLeadCount,...costs,recordedDays:new Set(metrics.filter(row=>row.dailyStatus==='active'&&row.recordKind!=='test_residual').map(row=>row.metricDate)).size,from:metrics.map(row=>row.metricDate).sort()[0]??null,through:metrics.map(row=>row.metricDate).sort().at(-1)??null};
}
export type PromotionTotals=ReturnType<typeof promotionTotals>;
/** 排期详情和推广页共用实际阶段事件与当前天数。调用方按同一排期传入开始日有序的活动。 */
export function promotionProgress(input:{context:PromotionContext;today:string},campaigns:OverviewCampaign[],
 metrics:Pick<PromotionFact,'campaignId'|'metricDate'|'recordKind'>[],status:string,closed:boolean,rangeStart?:string,nodeStart?:string) {
  const latest=campaigns.at(-1),currentStage=latest?.currentStage;
  const events:Array<{key:string;campaignId:string;effectiveOn:string;kind:string;label:string;isCurrent:boolean}>=[];
  for(const campaign of campaigns){
   const dates=new Set([campaign.startedOn,...(input.context.stateChanges??[]).filter(c=>c.campaignId===campaign.id).map(c=>c.businessDate),...(input.context.waitRanges??[]).filter(r=>r.campaignId===campaign.id).flatMap(r=>[r.startedOn,...(r.nextEffectiveOn?[r.nextEffectiveOn]:[])]),...metrics.filter(m=>m.campaignId===campaign.id&&m.recordKind!=='test_residual').map(m=>nextDateKey(m.metricDate)),...(campaign.endedOn?[nextDateKey(campaign.endedOn)]:[])]);
   let previous='';
   for(const effectiveOn of [...dates].filter(d=>d<=input.today).sort()){
    const state=promotionStateOn(campaign,input.context,effectiveOn);if(!state)continue;
    const kind=normalizePromotionActualStatus(state.currentStatus,state.currentStage);if(kind===previous)continue;const preceding=previous;previous=kind;
    const cycle=testingCycleOn(campaign,input.context,effectiveOn);const label=kind==='testing'?(cycle&&cycle.number>1&&cycle.startedOn===effectiveOn?`重新测试 · 第${cycle.number}轮`:preceding?'恢复测试':'开始测试'):kind==='scaling'?(preceding==='scaling_paused'?'恢复放量':'开始放量'):promotionActualLabels[kind]??promotionLabels[kind]??kind;
    events.push({key:`${campaign.id}:${effectiveOn}:${kind}`,campaignId:campaign.id,effectiveOn,kind,label,isCurrent:false});
   }
  }
  if(events.length)events.at(-1)!.isCurrent=true;
  const paused=['waiting_action','test_pending','test_paused','scaling_paused','promotion_paused'].includes(status);
  const currentSince=events.at(-1)?.effectiveOn??(paused?(rangeStart??input.context.holds.find(h=>h.campaignId===latest?.id&&h.startedOn<=input.today&&h.endedOn>=input.today)?.startedOn??nodeStart):nodeStart);
  const duration=currentSince?Math.max(1,Math.round((Date.parse(input.today)-Date.parse(currentSince))/86400000)+1):0;
  const currentLabel=closed?(promotionLabels[status]??'已结束'):paused?`${status==='test_pending'?'待定':'暂停'}第 ${duration||1} 天`:currentStage?`${currentStage==='scaling'?'放量':'测试'}第 ${duration||1} 天`:promotionLabels[status]??'待安排';
  return {events,paused,currentLabel,currentSince};
}
export function promotionOverview(input:{posts:PromotionTimelineRow[];campaigns:OverviewCampaign[];stages:OverviewStage[];metrics:PromotionFact[];context:PromotionContext;today:string;now?:Date;selected?:string|null}){
 const yesterday=previousDateKey(input.today);
 return input.posts.map(post=>{
  const campaigns=input.campaigns.filter(c=>c.scheduleId===post.scheduleId).sort((a,b)=>a.startedOn.localeCompare(b.startedOn));
  const latest=campaigns.at(-1)??null,ids=new Set(campaigns.map(c=>c.id));
  const metrics=input.metrics.filter(row=>ids.has(row.campaignId)).map(row=>({...row,effectiveActualStatus:promotionMetricStatus(campaigns.find(c=>c.id===row.campaignId)!,input.context,row)})).sort((a,b)=>a.metricDate.localeCompare(b.metricDate));
  const state=latest?effectivePromotionStatus(latest.currentStatus,latest.currentStage,latest.id,input.context,input.now??new Date()):post.promotionStatus;
  const status=!post.isPromoted?'none':state;
  const closed=!post.isPromoted||['ended','test_discarded','formal_discarded'].includes(status);
  // 沿用原生命周期的阶段天数比例；截止已登记日，不把比例当作完成率。
  const cutoff=metrics.at(-1)?.metricDate??null;
  const timeline=input.stages.filter(stage=>ids.has(stage.campaignId)&&cutoff&&stage.startedOn<=cutoff)
   .sort((a,b)=>a.startedOn.localeCompare(b.startedOn)).map(stage=>{
    const campaign=campaigns.find(row=>row.id===stage.campaignId)!;
    const through=[stage.endedOn??cutoff!,campaign.endedOn??cutoff!,cutoff!].sort()[0];
    const windows=[...campaignPauseWindows(campaign,input.context),...campaignWaitWindows(campaign,input.context),...input.context.holds.filter(row=>row.campaignId===campaign.id),...metrics.filter(row=>row.campaignId===campaign.id&&row.dailyStatus!=='active').map(row=>({startedOn:row.metricDate,endedOn:row.metricDate}))];
    return {...stage,through,days:countPromotionDays(stage.startedOn,through,windows)};
   }).filter(stage=>stage.days>0);
  const shares=promotionStageShares(timeline.map(stage=>stage.days));
  const stages=['testing','scaling'].flatMap(stageType=>{
   const intervals=input.stages.filter(stage=>ids.has(stage.campaignId)&&stage.stageType===stageType);
   const rows=metrics.filter(row=>row.stageTypeSnapshot===stageType);
   if(!intervals.length&&!rows.length&&latest?.currentStage!==stageType)return [];
   const missing=new Set<string>();
   for(const interval of intervals){
    const campaign=campaigns.find(c=>c.id===interval.campaignId)!;
    const windows=[...campaignPauseWindows(campaign,input.context),...campaignWaitWindows(campaign,input.context),...input.context.holds.filter(h=>h.campaignId===campaign.id)];
    const end=[interval.endedOn??yesterday,campaign.endedOn??yesterday,yesterday].sort()[0];
    const recorded=new Set(rows.filter(row=>row.campaignId===campaign.id&&row.recordKind!=='test_residual').map(row=>row.metricDate));
    for(let day=interval.startedOn;day<=end;day=nextDateKey(day))if(!dateInWindows(day,windows)&&!recorded.has(day))missing.add(day);
   }
   return [{stageType,label:stageType==='testing'?'测试':'放量',metrics:rows,totals:promotionTotals(rows),missingDates:[...missing].sort(),startedOn:intervals.map(s=>s.startedOn).sort()[0]??rows[0]?.metricDate??latest?.startedOn??post.publishedOn,endedOn:intervals.some(s=>!s.endedOn)?null:intervals.map(s=>s.endedOn!).sort().at(-1)??null}];
  });
  const nodeIntervals=input.stages.filter(stage=>ids.has(stage.campaignId)&&stage.startedOn<=input.today).sort((a,b)=>a.startedOn.localeCompare(b.startedOn));
  const nodes=nodeIntervals.map((stage,index)=>({
   ...stage,recordedDays:new Set(metrics.filter(m=>m.campaignId===stage.campaignId&&m.stageTypeSnapshot===stage.stageType&&m.dailyStatus==='active'&&m.metricDate>=stage.startedOn&&(!stage.endedOn||m.metricDate<=stage.endedOn)).map(m=>m.metricDate)).size,
   current:!closed&&stage.campaignId===latest?.id&&index===nodeIntervals.length-1,
  }));
  // 等宽时间单元只表达真实登记或明确的暂停区间，不把未登记日期染成投放记录。
  const recordedDays=new Map(metrics.filter(m=>m.metricDate<=input.today).map(metric=>[metric.metricDate,{date:metric.metricDate,stage:metric.dailyStatus==='active'?metric.stageTypeSnapshot:'paused',registered:true}]));
  if(metrics.length)for(const campaign of campaigns){
   const windows=[...campaignPauseWindows(campaign,input.context),...campaignWaitWindows(campaign,input.context),...input.context.holds.filter(h=>h.campaignId===campaign.id)];
   for(const window of windows){
    const end=[window.endedOn??input.today,campaign.endedOn??input.today,input.today].sort()[0];
    for(let date=window.startedOn;date<=end;date=nextDateKey(date))if(date>=campaign.startedOn&&!recordedDays.has(date))recordedDays.set(date,{date,stage:'paused',registered:false});
   }
  }
  const trace=[...recordedDays.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const currentStage=latest?.currentStage??null,currentNode=nodes.at(-1);
  const testCycles=campaigns.flatMap(c=>testingCycles(c,input.context,input.today).map(cycle=>{const facts=metrics.filter(m=>m.campaignId===c.id&&m.stageTypeSnapshot==='testing'&&(m.sourceStageStartedOn??testingCycleOn(c,input.context,m.metricDate)?.startedOn)===cycle.startedOn);return {...cycle,campaignId:c.id,totals:promotionTotals(facts)};}));
  const currentRange=(post.ranges??[]).filter(range=>range.startedOn<=input.today&&range.endedOn>=input.today&&(!range.nextEffectiveOn||range.nextEffectiveOn>input.today)).at(-1);
  const {events,paused,currentLabel,currentSince}=promotionProgress(input,campaigns,metrics,status,closed,currentRange?.startedOn,currentNode?.startedOn);
  const endings=events.filter(e=>['test_discarded','formal_discarded','ended'].includes(e.kind)).map(event=>{
    const date=event.effectiveOn,previous=previousDateKey(date);
    const same=(m:PromotionFact)=>m.campaignId===event.campaignId&&m.recordKind!=='test_residual';
    const onDay=metrics.find(m=>same(m)&&m.metricDate===date&&m.effectiveActualStatus===event.kind);
    const prior=metrics.find(m=>same(m)&&m.metricDate===previous&&m.reviewDecision===event.kind);
    const change=input.context.stateChanges?.filter(c=>c.campaignId===event.campaignId&&c.businessDate===date&&c.actualStatus===event.kind).at(-1);
    const md=(d:string)=>d.slice(5).replace('-','/');
    const reason=change?.meetingDecision?'来自周会决定':change?'来自当日安排':prior?'来自 '+md(previous)+' 复盘的次日安排':'';
    return {date,title:md(date)+(onDay?' 当日':' 起')+event.label,reason,onDay:onDay?.id,kind:event.kind,campaignId:event.campaignId};
  });
  const currentKey=latest?`${latest.id}:${status}:${currentSince??latest.startedOn}`:`unstarted:${post.scheduleId}`;
  const key=campaigns.some(c=>c.id===input.selected)?input.selected!:latest?.id??`unstarted:${post.scheduleId}`;
  return {key,testCycles,events,endings,nodes,trace,currentLabel,currentKey,currentSince,currentStage:paused?'paused':currentStage,scheduleId:post.scheduleId,post,campaigns,latest,status,statusLabel:status==='none'?'已转非推广':status==='scaling'?'放量中':promotionActualLabels[normalizePromotionActualStatus(status,currentStage)]??promotionLabels[status]??status,closed,stages,timeline:timeline.map((stage,index)=>({...stage,share:shares[index]})),cutoff,metrics,totals:promotionTotals(metrics),startedOn:campaigns[0]?.startedOn??post.publishedOn,endedOn:closed?latest?.endedOn??metrics.at(-1)?.metricDate??post.publishedOn:null};
 }).sort((a,b)=>Number(a.closed)-Number(b.closed)||b.startedOn.localeCompare(a.startedOn)||a.post.contentName.localeCompare(b.post.contentName,'zh-CN'));
}
export type PromotionOverview=ReturnType<typeof promotionOverview>[number];
export const promotionDecisionLabels:Record<string,string>={restart_testing:'重新开始测试',test_continue:'测试继续',test_discarded:'测试淘汰',start_scaling:'测试接放量',scaling_continue:'放量继续',formal_discarded:'放量淘汰',ended:'推广周期结束',wait_continue:'继续当前状态',test_pause:'测试暂停',test_pending:'测试结束待定',scaling_pause:'放量暂停'};

/** 只在复盘详情解释历史来源。旧版分段登记已经停用，普通的链接更正不能推断为重发。 */
export function promotionSourceMessage(entry:Pick<PromotionOverview,'post'|'metrics'>,metric?:PromotionFact){
  const {platformNoteId:current,previousLinkId:previous}=entry.post;
  const source=metric?.juguangSource?.noteId;
  if(!current||metric&&(!source||source===current))return null;
  const earlier=entry.metrics.filter(m=>m.juguangSource?.noteId&&m.juguangSource.noteId!==current);
  if(!earlier.length)return null;
  const first=earlier[0].metricDate,last=earlier[earlier.length-1].metricDate;
  const newPost=entry.metrics.find(m=>m.juguangSource?.noteId===current);
  // 已核实的旧档同时留下原链接、分段更正和前后两篇的聚光日报。
  if(!previous||!newPost||last>=newPost.metricDate||!earlier.every(m=>m.juguangSource?.noteId===previous)){
    return metric?'这一天的聚光数据来自另一篇笔记。重新读取时会用当日保存的笔记 ID。'
      :'部分日报记录的笔记 ID 与当前链接不同。重新读取时会用各条日报保存的笔记 ID。';
  }
  const reason='原笔记隐藏后，团队重新发帖测试。上方链接指向新笔记';
  if(metric)return reason+'，这一天的消耗来自原笔记。';
  const display=(date:string)=>first.slice(0,4)===last.slice(0,4)
    ? Number(date.slice(5,7))+' 月 '+Number(date.slice(8))+' 日' : date;
  const range=first===last?display(first):display(first)+'至 '+display(last);
  return reason+'。'+range+'的 '+promotionTotals(earlier).spend!.toFixed(2)+' 元来自原笔记。';
}
