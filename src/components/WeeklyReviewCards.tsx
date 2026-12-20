import { courseName } from '../data/course-names';
import CardTitle from './WeeklyCardTitle';
import {ContinuousReviewMeetingCard} from './ContinuousReviewMeetingCard';
import {weeklyDeadlineMessage,reviewAvailableMessage,saveResultUnknownMessage} from '../db/business-messages';
import {SparkTrend} from './ReportCharts';
import PromotionMeetingHistory,{PreviousPromotionReview} from './PromotionMeetingHistory';
import {promotionMeetingHistoryTrend,type PromotionMeetingHistories} from '../db/meeting-promotion-history';
import '../styles/metric-change.css';
import {contentRoleLabel,rolesForCategory} from '../db/content-roles';
import {useState} from 'react';
import {DiscussionText} from './MeetingDiscussionText';
import {promotionRateComparison,freezeRateComparisons,rateDifference,type RateComparison} from '../db/meeting-rate-comparison';

import WeeklyCardDetails from './WeeklyCardDetails';
import type {WeeklyPromotionCard,WeeklyNonPromotionCard,WeeklyMaterial,Benchmark} from '../db/meeting-weekly-material';
import type {WeeklyMeetingDraft} from '../db/schema';
import {promotionActualLabels,promotionNextOptions,nextActualPromotionState} from '../db/promotion-successors.mjs';
import type {WeeklyPostReference} from '../db/meeting-note-ids';
import {businessDate} from '../scripts/business-date';
import {cardDataRange,sortMeetingNonPromotions,groupMeetingNonPromotions,missingClickRateDateRanges} from '../db/meeting-card-rules';

import {checkpointLabel,reviewModeLabels} from '../db/non-promotion-nodes';
const money=(v:number|null|undefined)=>v==null?'—':`¥${v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;


export function NonPromotionHeader({row,reference,pending=false}:{row:{contentName:string;versionNumber?:number;checkpointType:string;publishedOn?:string;actualPublishAt?:Date|string|null;comparisonOnly?:boolean};reference?:WeeklyPostReference;pending?:boolean}){
 const publishedOn=row.publishedOn||(row.actualPublishAt?businessDate(row.actualPublishAt):reference?.publishedOn),version=row.versionNumber??reference?.versionNumber;
 return <header><div><CardTitle name={row.contentName} version={version} reference={reference}/><small>{row.checkpointType==='day_7'?'首轮（7 天）':'二轮（15 天）'}{pending?' · 待处理':row.comparisonOnly?' · 对照数据':''} · {publishedOn?`发布于 ${publishedOn}`:'发布时间未登记'}</small></div></header>;
}
 const rate=(v:number|null|undefined)=>v==null?'—':`${v.toFixed(2)}%`;
function Comparison({b,non=false}:{b:Benchmark;non?:boolean}){if(!b.n)return <div className="weekly-comparison"><span>历史同类 · 暂无可对比样本</span></div>;return <div className="weekly-comparison"><strong>历史同类（{b.n} 份样本）</strong><span>{b.n?(non?`点击率 ${rate(b.clickRate)} · 阅读率 ${rate(b.threeSecondReadRate)}`:`开口成本 ${money(b.actualOpenCost)} · 留资成本 ${money(b.actualLeadCost)}`):'暂无可对比样本'}</span></div>}
function RateDelta({value,comparison,field='clickRate'}:{value:number|null|undefined;comparison?:RateComparison;field?:'clickRate'|'threeSecondReadRate'}){
 const delta=rateDifference(value,comparison,field);
 if(delta==null)return null;
 const rounded=Math.abs(delta)<0.005?0:delta;
 return <span className="weekly-rate-comparison business-value-change" data-metric-sense="higher" data-direction={rounded>0?'positive':rounded<0?'negative':'neutral'} aria-label={`较同类${rounded>0?'高':rounded<0?'低':'持平'}${Math.abs(rounded).toFixed(2)}个百分点`}><svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6"><path d={rounded>0?'M8 13V3m-4 4 4-4 4 4':rounded<0?'M8 3v10m-4-4 4 4 4-4':'M3 8h10m-4-4 4 4-4 4'}/></svg><b>{rounded>0?'+':''}{rounded.toFixed(2)}<span>pp</span></b></span>;
}
function RateMetric({value,comparison,field='clickRate',custom=false}:{value:number|null;comparison?:RateComparison;field?:'clickRate'|'threeSecondReadRate';custom?:boolean}){
 return <div className="weekly-rate-value"><strong className="weekly-node-result">{rate(value)}</strong>{!custom&&<RateDelta value={value} comparison={comparison} field={field}/>}</div>;
}
function RateSamples({comparison}:{comparison?:RateComparison}){return comparison?<p className="weekly-rate-samples">{comparison.n?(comparison.threeSecondReadRate!=null&&comparison.clickCount!=null&&comparison.readCount!=null&&comparison.clickCount!==comparison.readCount?`同类样本 点击 ${comparison.clickCount}／3秒 ${comparison.readCount} 份`:`同类样本 ${comparison.n} 份`):'暂无同类样本'}</p>:null;}
function PromotionClickRateHelp({input,hasRange}:{input:WeeklyMeetingDraft['promotionInputs'][string]|undefined;hasRange:boolean}){
 const basis=input?.clickRateBasis;
 return <WeeklyCardDetails variant="info" label="点击率计算依据">
  <p>点击率＝总点击量 ÷ 总曝光量 × 100%</p>
  {basis?.mode==='auto'?<p>自动计算：点击 {basis.clickCount.toLocaleString('zh-CN')} ÷ 曝光 {basis.impressionCount.toLocaleString('zh-CN')}，按本卡现有统计区间汇总。</p>:basis?.mode==='manual'?<><p>曝光或点击数据未齐全，本次采用手填值。</p><p>缺失日期：{missingClickRateDateRanges(basis.missingDates)}</p></>:basis?.mode==='unavailable'?<p>{hasRange?'总曝光量为 0，无法计算点击率。':'没有有效统计区间，暂不计算点击率。'}</p>:<p>原版本保存的点击率，保持当时记录。</p>}
 </WeeklyCardDetails>;
}
interface PromotionProps{promotionHistories?:PromotionMeetingHistories;promotionHistoryError?:string;arrangementsLocked?:boolean;discussion?:boolean;rows:WeeklyPromotionCard[];selected?:string[];onSelect?:(key:string,value:boolean)=>void;inputs?:WeeklyMeetingDraft['promotionInputs'];onInput?:(key:string,field:string,value:string)=>void;readonly?:boolean;query?:string;decisions?:Record<string,string>;onDecision?:(id:string,value:string)=>void;effectiveOn?:string;decisionStage?:'pre'|'post';postReferences?:Record<string,WeeklyPostReference>;onConfirm?:(key:string)=>Promise<boolean>;}
export function PromotionCards({rows,...props}:PromotionProps){return <div className="weekly-card-grid weekly-record-grid">{freezeRateComparisons({promotions:rows},{promotionInputs:props.inputs??{}}).promotions.map(row=><PromotionCard key={row.key} row={row} {...props}/>)}</div>}
function PromotionCard({row,inputs={},onInput,readonly=false,decisions={},onDecision,effectiveOn,decisionStage,postReferences={},onConfirm,query='',discussion=false,arrangementsLocked=false,promotionHistories,promotionHistoryError}:Omit<PromotionProps,'rows'>&{row:WeeklyPromotionCard}){
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const input=inputs[row.key],confirmed=!!input?.confirmed&&!input.rateNeedsReview,status=row.currentStatus??(row.stageType==='testing'?'testing':'scaling'),options=row.testCycleEndedOn?[]:promotionNextOptions(status),dataRange=cardDataRange(row);
 const locked=readonly||confirmed,manualRate=!input?.clickRateBasis||input.clickRateBasis.mode==='manual';
 const writingLocked=readonly&&!discussion||confirmed&&!discussion,comparison=promotionRateComparison(row,input);
 const history=promotionHistories?.[row.contentId]??row.meetingHistory??[];
 const previous=promotionHistoryError?undefined:history[0],stageLabel=row.stageType==='testing'?'测试':'放量';
 const trend=promotionHistoryError?[]:promotionHistories||row.meetingHistory?promotionMeetingHistoryTrend(row,history):(row.leadCostTrend??[]).slice(-4);
 const trendHelp=promotionHistoryError??'展示最近四次复盘，包含本次；测试、放量、补充记录和不同内容版本都保留。— 表示该次无法计算留资成本，查看点位可了解原因。';
 const confirm=async()=>{if(confirmed){onInput?.(row.key,'confirmed','false');return;}if(input?.clickRate==null&&input?.clickRateBasis?.mode!=='unavailable'){setError('请补充手填点击率');return;}setSaving(true);setError('');try{if(!await onConfirm?.(row.key))setError('本条安排尚未确认，请先核对页面中的保存提示。');}catch{setError(saveResultUnknownMessage);}finally{setSaving(false)}};
 return <article className="weekly-stage-card" data-print-long={(input?.currentSituation?.length??0)+(input?.activeAction?.length??0)>600?'true':undefined} data-weekly-promotion={row.key} hidden={!!query&&!`${row.contentName} ${courseName(row.subjectName)}`.toLowerCase().includes(query.toLowerCase())}>
  <header><CardTitle name={row.contentName} version={row.versionNumber} versionPrefix="内容 " reference={postReferences[row.scheduleId]}/><span className={`weekly-stage-tag ${row.stageType}`}>{row.testCycleEndedOn?`测试第${row.testCycleNumber??1}轮 · 已结束`:promotionActualLabels[status]??row.label}</span></header>
  <p className="weekly-data-range">{dataRange?`${row.testCycleNumber?`测试第${row.testCycleNumber}轮 · `:''}${dataRange.from} 至 ${dataRange.through}`:'暂无非零数据'}</p>
  <div className="report-promotion-body"><div className="weekly-metrics weekly-promotion-metrics"><div><span>消耗</span><strong>{money(row.total.spend)}</strong></div><div><span>开口成本 <small>({row.total.actualOpenCount??'—'} 人)</small></span><strong>{money(row.total.actualOpenCost)}</strong></div><div><span>留资成本 <small>({row.total.actualLeadCount??'—'} 人)</small></span><strong>{money(row.total.actualLeadCost)}</strong></div><div className="weekly-promotion-click-rate"><div className="weekly-promotion-rate-label"><span>点击率（%）</span><PromotionClickRateHelp input={input} hasRange={!!dataRange}/></div><div className="weekly-rate-value weekly-promotion-rate">{locked||!manualRate?<strong>{rate(input?.clickRate)}</strong>:<input aria-label={`${row.contentName} 点击率`} type="number" min="0" max="100" step="0.01" placeholder="待补充" value={input?.clickRate??''} onChange={e=>onInput?.(row.key,'clickRate',e.target.value)}/>}<RateDelta value={input?.clickRate} comparison={comparison}/></div></div></div><div className="report-lead-trend" data-lead-cost-trend><div className="weekly-cost-history-trend"><div className="weekly-trend-empty-heading"><span>留资成本走势</span><WeeklyCardDetails variant="info" label="留资成本走势说明"><p>{trendHelp}</p></WeeklyCardDetails></div>{promotionHistoryError?<p className="report-muted">往期复盘暂未读到</p>:<SparkTrend compact interactive connectIntervals showMissingPoints axis="version" label={`近 ${trend.length} 次复盘 · 元/人`} points={trend.map(p=>({...p,label:`${p.meetingName?`${p.meetingName}${p.meetingVersion!=null?` · 会议 V${p.meetingVersion}`:''} · `:''}内容 V${p.versionNumber} · ${'stageLabel' in p?p.stageLabel:stageLabel} · ${p.from&&p.through?`${p.from}—${p.through}`:'未记录区间'}${p.current?' · 本次':''}`,shortLabel:`${'stageLabel' in p?p.stageLabel:stageLabel} V${p.versionNumber}`,valueLabel:p.value==null?'actualLeadCount' in p&&p.actualLeadCount===0?'— · 实际留资人数为 0，无法计算成本':'— · 该次未保存可计算的留资成本':money(p.value)+'/人'}))}/>}</div></div></div>
  {previous&&<PreviousPromotionReview entry={previous}/>}
  {!readonly&&input?.rateNeedsReview&&<p className="weekly-rate-warning" role="status">数据区间已变化，点击率待核对</p>}
  {readonly&&!discussion&&!input?.currentSituation&&!input?.activeAction?<p className="weekly-writing-empty">观察与行动 · 未补充</p>:<div className="weekly-card-writing">{(['currentSituation','activeAction'] as const).map((key,i)=><label key={key}>{i?'行动':'观察'}{discussion?<DiscussionText label={`${row.contentName} ${i?'行动':'观察'}`} value={input?.[key]??''} onChange={value=>onInput?.(row.key,key,value)}/>:writingLocked?<p>{input?.[key]||'待补充'}</p>:<textarea rows={2} aria-label={`${row.contentName} ${i?'行动':'观察'}`} value={input?.[key]??''} onChange={e=>onInput?.(row.key,key,e.target.value)}/>}</label>)}</div>}
  {discussion?!row.testCycleEndedOn&&options.length>0&&<div className="weekly-promotion-arrangement"><label htmlFor={`discussion-next-${row.key}`}>{decisionStage==='post'?'已定安排':'拟议安排'} · 从 {effectiveOn} 起</label><span title={arrangementsLocked?weeklyDeadlineMessage(effectiveOn!):undefined}><select disabled={arrangementsLocked} aria-describedby={arrangementsLocked?`discussion-limit-${row.key}`:undefined} id={`discussion-next-${row.key}`} aria-label={`${row.contentName} 下一步状态`} value={decisions[row.campaignId]??''} onChange={e=>onDecision?.(row.campaignId,e.target.value)}><option value="" disabled>请选择下一步安排</option>{options.map(o=>{const value=o.value==='restart_testing'?'restart_testing':nextActualPromotionState(status,o.value)!;return <option key={value} value={value}>{o.label}</option>})}</select></span>{arrangementsLocked&&<small id={`discussion-limit-${row.key}`} className="weekly-expired">{weeklyDeadlineMessage(effectiveOn!)}</small>}</div>:readonly?!row.testCycleEndedOn&&effectiveOn&&(options.length>0||decisions[row.campaignId])&&<div className="weekly-decision-result" data-decision-stage={decisionStage??'legacy'}><span>{decisionStage==='pre'?'拟议安排':decisionStage==='post'?'已定安排':'记录安排'}</span><strong>{(decisions[row.campaignId]==='restart_testing'?'重新开始测试':promotionActualLabels[decisions[row.campaignId]??status])??decisions[row.campaignId]??status}</strong><small>{decisionStage==='pre'?'拟从':'从'} {effectiveOn} 起</small></div>:<div className="weekly-promotion-arrangement">
   <div className="weekly-arrangement-label">{options.length>0&&effectiveOn&&<label htmlFor={`weekly-next-${row.key}`}>从 {effectiveOn} 起</label>}{confirmed&&<small>安排已存入草稿，会后定稿后才会执行。</small>}</div>
   <div className="weekly-card-confirm weekly-promotion-controls">{options.length>0&&effectiveOn&&(locked?<strong>{(decisions[row.campaignId]==='restart_testing'?'重新开始测试':promotionActualLabels[decisions[row.campaignId]??status])}</strong>:<select id={`weekly-next-${row.key}`} aria-label={`${row.contentName} 下一步状态`} value={decisions[row.campaignId]??status} onChange={e=>onDecision?.(row.campaignId,e.target.value)}>{options.map(o=>{const target=o.value==='restart_testing'?'restart_testing':nextActualPromotionState(status,o.value)!;return <option key={o.value} value={target}>{o.label}</option>})}</select>)}<button type="button" className="business-action-secondary" disabled={saving} onClick={()=>void confirm()}>{saving?'保存中…':confirmed?'修改':'确认'}</button></div>
   {error&&<output className="weekly-rate-warning" role="alert">{error}</output>}
  </div>}
  <details className="weekly-record-details weekly-promotion-details"><summary>原始记录与历史</summary><div className="weekly-record-evidence"><div className="weekly-click-comparison"><h4>点击率比较</h4><div><p>同类 {rate(comparison?.clickRate)}</p><RateSamples comparison={comparison}/></div></div>{row.historical.n>0&&<div><h4>同类成本</h4><Comparison b={row.historical}/></div>}
  <PromotionMeetingHistory entries={history} error={promotionHistoryError}/>
  <div className="weekly-facts-detail"><h4>日度事实</h4><p className="weekly-facts-context"><span>{courseName(row.subjectName)} · {courseName(row.categoryName)??'未分类'} · {row.stageType==='testing'?'测试阶段':'放量阶段'}</span><span>阶段区间 {row.startedOn}—{row.endedOn}</span></p><p>本期消耗 {money(row.periodTotal.spend)}；完整阶段不重复计入本期总量。</p>{readonly&&input?.clickRate!=null&&input.rateRange===undefined&&<p>原版本未单独记录点击率区间</p>}
   <table className="weekly-daily-facts"><thead><tr><th scope="col">日期</th><th scope="col">当日状态</th><th scope="col">消耗</th><th scope="col">开口</th><th scope="col">留资</th></tr></thead><tbody>{[...row.facts].sort((a,b)=>a.metricDate.localeCompare(b.metricDate)).map(f=><tr key={f.id}><td><time>{f.metricDate}</time></td><td className="weekly-fact-status">{promotionActualLabels[f.actualStatusSnapshot??row.dailyStates?.[f.metricDate]??'']??'状态未记录'}</td><td>{money(Number(f.spend))}</td><td>{f.actualOpenCount}</td><td>{f.actualLeadCount}</td></tr>)}</tbody></table>
   <a href="/business/daily-promotion-review" target="_blank" rel="noreferrer">前往推广帖复盘查看与编辑 ↗</a></div></div></details>
 </article>;
}
type NonRow=WeeklyNonPromotionCard&{comparisonOnly?:boolean};
interface NonProps{onConclusion?:(key:string,value:string)=>void;rows:NonRow[];pending?:WeeklyMaterial['pending'];context?:WeeklyNonPromotionCard[];readonly?:boolean;selected?:string[];onSelect?:(key:string,value:boolean)=>void;query?:string;noteIds?:Record<string,string|null>;postReferences?:Record<string,WeeklyPostReference>;}
export function NonPromotionCards({rows,context=[],noteIds={},postReferences={},onConclusion}:NonProps){
 const groups=new Map<string,NonRow[]>();
 for(const row of sortMeetingNonPromotions(rows)){const id=row.statisticsScope==='version_cumulative'?'continuous:'+row.scheduleId:row.contentId||row.scheduleId;if(!groups.has(id))groups.set(id,[]);groups.get(id)!.push(row);}
 const status=(row:NonRow,primary:boolean)=>row.placeholder==='future'?(row.dueOn?reviewAvailableMessage(row.dueOn,row.checkpointKind==='custom'):'复盘开放日期尚未确定。'):row.placeholder==='missing'?'待补录':row.skipped?'不复盘':primary?'本次复盘':row.previous?.length?'往期已复盘':'已录入，待例会复盘';
 const node=(row:NonRow,primary:boolean)=><section key={row.key} className={`weekly-non-node ${primary?'is-current':'is-comparison'}`} data-weekly-checkpoint={row.checkpointType}>
  <header><strong>{checkpointLabel(row.checkpointType)}</strong><span className="weekly-node-status">{status(row,primary)}</span></header>{row.checkpointKind==='custom'&&<small className="weekly-node-date">{row.statisticsFrom?row.statisticsFrom+' 至 ':row.statisticsScope==='legacy_cumulative'?'旧累计口径 · 截至 ':'截至 '}{row.recordedThrough||row.dueOn||'未记录'}</small>}
  {row.placeholder?row.placeholder==='missing'&&<p className="weekly-node-empty"><a href={`/business/non-promotion-review?view=pending&row=${encodeURIComponent(row.key)}`} target="_blank" rel="noreferrer">前往补录 ↗</a></p>:<>
   <div className="weekly-node-metrics"><div><span>阅读量</span><strong>{row.readCount==null?'未记录':row.readCount.toLocaleString('zh-CN')}</strong></div><div><span>点击率</span><RateMetric value={row.clickRate} comparison={row.rateComparison} custom={row.checkpointKind==='custom'}/></div><div><span>3 秒阅读率</span><RateMetric value={row.threeSecondReadRate} comparison={row.rateComparison} field="threeSecondReadRate" custom={row.checkpointKind==='custom'}/></div></div>

  </>}
 </section>;
 return <div className="weekly-card-grid weekly-non-grid weekly-record-grid">{[...groups.entries()].map(([id,selected])=>{
  const first=selected[0];
   if(first.statisticsScope==='version_cumulative')return <ContinuousReviewMeetingCard key={id} rows={selected} context={context} reference={postReferences[first.scheduleId]}/>;
   const primary=new Set(selected.filter(r=>!r.comparisonOnly).map(r=>r.key));
  const others=context.filter(r=>(r.contentId||r.scheduleId)===id&&!selected.some(s=>s.key===r.key)).map(r=>({...r,comparisonOnly:true}));
  const all=[...selected,...others].sort((a,b)=>(a.dueOn??'').localeCompare(b.dueOn??'')||a.key.localeCompare(b.key));
  const visible=all.filter(r=>!r.checkpointType.startsWith('custom:')||primary.has(r.key)),history=all.filter(r=>r.checkpointType.startsWith('custom:')&&!primary.has(r.key)&&!r.placeholder),upcoming=all.filter(r=>r.checkpointType.startsWith('custom:')&&!primary.has(r.key)&&r.placeholder);
  return <article className="weekly-stage-card weekly-non-card" key={id} data-weekly-non={first.scheduleId}>
   <header><div><CardTitle name={first.contentName} version={first.versionNumber} reference={postReferences[first.scheduleId]}/><small>{first.subjectName&&`${courseName(first.subjectName)} · `}{first.reviewMode?reviewModeLabels[first.reviewMode]:'非推广复盘'}{rolesForCategory(first.categoryId).length?' · '+contentRoleLabel(first.contentRole):''} · 发布于 {first.publishedOn||(first.actualPublishAt?businessDate(first.actualPublishAt):'未记录')}</small></div></header>
   <div className="weekly-node-table-wrap"><table className="weekly-node-table weekly-node-results"><thead><tr><th>复盘节点</th><th>阅读量</th><th>点击率 <span className="weekly-comparison-label">较同类</span></th><th>3 秒阅读率 <span className="weekly-comparison-label">较同类</span></th></tr></thead><tbody>{visible.map(r=><tr key={r.key} className={primary.has(r.key)?'is-current':''}><th scope="row" data-weekly-checkpoint={r.checkpointType}><div className="weekly-node-identity"><strong>{checkpointLabel(r.checkpointType)}</strong>{!r.placeholder&&<span className="weekly-node-status">{status(r,primary.has(r.key))}</span>}</div>{r.checkpointKind==='custom'&&<small className="weekly-node-date">{r.statisticsFrom?r.statisticsFrom+' 至 ':r.statisticsScope==='legacy_cumulative'?'旧累计口径 · 截至 ':'截至 '}{r.recordedThrough||r.dueOn||'未记录'}</small>}</th>{r.placeholder?<td colSpan={3}><span className="weekly-node-empty">{r.placeholder==='skipped'?'不复盘':r.placeholder==='future'?'未到复盘时间':<a href={`/business/non-promotion-review?view=pending&row=${encodeURIComponent(r.key)}`} target="_blank" rel="noreferrer">待补录 · 前往补录 ↗</a>}</span></td>:(['readCount','clickRate','threeSecondReadRate'] as const).map(field=><td key={field}>{field==='readCount'?<strong className={r.readCount==null?'weekly-missing-value':'weekly-node-result'}>{r.readCount==null?'未记录':r.readCount.toLocaleString('zh-CN')}</strong>:<RateMetric value={r[field]} comparison={r.rateComparison} field={field} custom={r.checkpointKind==='custom'}/>}</td>)}</tr>)}</tbody></table></div><div className="weekly-nodes-mobile">{visible.map(r=>node(r,primary.has(r.key)))}</div>
   {visible.filter(r=>!r.placeholder&&(r.conclusion||onConclusion&&primary.has(r.key))).map(r=><div className="weekly-node-conclusion" key={r.key}><strong>{checkpointLabel(r.checkpointType)}结论</strong>{onConclusion&&primary.has(r.key)?<DiscussionText label={`${r.contentName} 结论`} value={r.conclusion??''} onChange={v=>onConclusion(r.key,v)}/>:<p>{r.conclusion}</p>}</div>)}
   <details className="weekly-record-details"><summary>原始记录与历史{history.length>0&&<span> · 往期 {history.length} 次</span>}</summary><div className="weekly-record-evidence">
    <div className="weekly-facts-detail"><h4>统计区间与比较基准</h4><table className="weekly-daily-facts"><thead><tr><th>节点</th><th>统计截止</th><th>同类点击率</th><th>同类3秒率</th><th>样本</th></tr></thead><tbody>{visible.map(r=><tr key={r.key}><th>{checkpointLabel(r.checkpointType)}</th><td>{r.statisticsFrom&&`${r.statisticsFrom} 至 `}{r.recordedThrough||r.dueOn||'未记录'}</td><td>{r.checkpointKind==='custom'?'不适用':rate(r.rateComparison?.clickRate)}</td><td>{r.checkpointKind==='custom'?'不适用':rate(r.rateComparison?.threeSecondReadRate)}</td><td>{r.checkpointKind==='custom'?'不适用':<RateSamples comparison={r.rateComparison}/>}</td></tr>)}</tbody></table></div>
    {!!history.length&&<div className="weekly-evidence-nodes"><h4>往期自定义复盘 ({history.length})</h4>{history.map(r=><div key={r.key}>{node(r,false)}{r.conclusion&&<p>{r.conclusion}</p>}</div>)}</div>}
    {!!upcoming.length&&<div className="weekly-evidence-nodes"><h4>待复盘节点 ({upcoming.length})</h4>{upcoming.map(r=>node(r,false))}</div>}
    <div><a href={`/business/non-promotion-review?view=history&row=${encodeURIComponent(first.key)}`} target="_blank" rel="noreferrer">查看完整复盘记录 ↗</a>{noteIds[first.scheduleId]&&<p>笔记 ID：{noteIds[first.scheduleId]}</p>}</div>
   </div></details>
  </article>;
 })}</div>;
}

export function NonPromotionSections({rows,context=[],noteIds={},postReferences={},onConclusion,excluded=[],id,categoryOrder}:NonProps&{excluded?:Array<{key:string;contentName:string;checkpointType:string;reason:string}>;id?:string;categoryOrder?:readonly string[]}){
 const continuous=rows.filter(r=>r.statisticsScope==='version_cumulative'),ordinaryRows=rows.filter(r=>r.statisticsScope!=='version_cumulative'),ordinaryPrimary=new Set(ordinaryRows.filter(r=>!r.comparisonOnly).map(r=>r.contentId||r.scheduleId)),ordinary=continuous.length?ordinaryRows.filter(r=>ordinaryPrimary.has(r.contentId||r.scheduleId)):ordinaryRows;
 const categories=groupMeetingNonPromotions(ordinary,categoryOrder),names=categories.map(g=>g.label);
 return <>
  <section id={id} className="weekly-frozen-cards" aria-label="非推广帖复盘"><header className="weekly-section-heading"><h2>非推广帖复盘</h2><span>{new Set(ordinary.filter(r=>!r.comparisonOnly).map(r=>r.contentId||r.scheduleId)).size} 篇 · {ordinary.filter(r=>!r.comparisonOnly).length} 个节点</span></header>
   <div className="weekly-non-category-list">{categories.map(group=><section className="weekly-non-category" key={group.key} data-weekly-non-category={group.key} aria-label={group.label+(names.filter(name=>name===group.label).length>1?' · '+group.subjects.join('、'):'')}>
    <header className="weekly-non-category-heading"><h3>{group.label}{names.filter(name=>name===group.label).length>1&&<small> · {group.subjects.join('、')}</small>}</h3><span>{new Set(group.rows.filter(r=>!r.comparisonOnly).map(r=>r.contentId||r.scheduleId)).size} 篇</span></header>
    <NonPromotionCards rows={group.rows} context={context.filter(r=>r.statisticsScope!=='version_cumulative')} noteIds={noteIds} postReferences={postReferences} onConclusion={onConclusion}/>
   </section>)}</div>
   {!!excluded.length&&<details className="weekly-source"><summary>本期不复盘 ({excluded.length} 项)</summary>{excluded.map(n=><p key={n.key}>{n.contentName} · {checkpointLabel(n.checkpointType)} · {n.reason}</p>)}</details>}
   {!ordinary.length&&<p className="weekly-empty">本次未选非推广节点</p>}
  </section>
  {!!continuous.length&&<section className="weekly-frozen-cards" aria-label="推广后持续复盘帖"><header className="weekly-section-heading"><h2>推广后持续复盘帖</h2><span>{new Set(continuous.filter(r=>!r.comparisonOnly).map(r=>r.scheduleId)).size} 个版本</span></header><NonPromotionCards rows={continuous} context={[...rows,...context]} noteIds={noteIds} postReferences={postReferences}/></section>}
 </>;
}
