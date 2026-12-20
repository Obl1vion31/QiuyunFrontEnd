import { courseName } from '../data/course-names';
import type {MonthlyWorkspace} from '../db/monthly-workspace';
import type {PrivateCounts} from '../db/monthly-plan-types';
import {privateCostChange,privateFields,samePrivateCostBasis,followupKey,type PrivateSourceReference} from '../db/monthly-private-sources';
import '../styles/private-sources.css';
import type {ReactNode} from 'react';

export type PrivateView=MonthlyWorkspace['privateData'];
export const privateMoney=(value:number|null|undefined)=>value==null?'—':'¥'+value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const count=(value:number|null)=>value===null?'—':value.toLocaleString('zh-CN');
export function PrivateCostChange({value,previous,sense='lower'}:{value:number|null;previous:number|null;sense?:'neutral'|'lower'|'higher'}){
 const change=privateCostChange(value,previous);if(!change)return null;
 const sign=change.amount>0?'+':change.amount<0?'−':'';
 return <span className="ps-change" data-metric-sense={sense} data-direction={change.amount>0?'up':change.amount<0?'down':'same'} aria-label={'较上月'+(change.amount===0?'持平':change.amount>0?'增加':'减少')+privateMoney(Math.abs(change.amount))+(change.percent===null?'':'，'+Math.abs(change.percent)+'%')}>
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><path d={change.amount>0?'M8 13V3m-4 4 4-4 4 4':change.amount<0?'M8 3v10m-4-4 4 4 4-4':'M3 8h10'}/></svg>
  <span>{change.amount===0?'持平':sign+privateMoney(Math.abs(change.amount))}</span>{change.percent!==null&&change.amount!==0&&<span>{'('+sign+Math.abs(change.percent).toFixed(1)+'%)'}</span>}
 </span>;
}
export function PromotionPrivateTotals({value,previous}:{value:PrivateView;previous?:PrivateView}){
 const valid=!!value.sourceData,prior=previous?.sourceData&&samePrivateCostBasis(value,previous)?previous:undefined;
 const fields=[{label:'推广总消耗',value:value.totalSpend,previous:previous?.sourceData?previous.totalSpend:null},...privateFields.map((key,i)=>({label:['私域增加成本','课程意向成本','成交成本'][i],value:valid?value.totalCosts[key]:null,previous:prior?.totalCosts[key]??null}))];
 return <dl className="ps-totals" aria-label="推广来源成本总计">{fields.map((field,index)=><div key={field.label}><dt>{field.label}</dt><dd><strong>{privateMoney(field.value)}</strong></dd><dd className="ps-total-change"><PrivateCostChange value={field.value} previous={field.previous} sense={index===0?'neutral':'lower'}/></dd></div>)}</dl>;
}
function CostCells({spend,counts,costs,previous,compareCosts=true}:{spend:number|null;counts:PrivateCounts;costs:PrivateCounts;previous?:{spend:number|null;costs:PrivateCounts};compareCosts?:boolean}){
 return <><td><div className="ps-value"><strong>{privateMoney(spend)}</strong></div><PrivateCostChange value={spend} previous={previous?.spend??null} sense="neutral"/></td>{privateFields.map(key=><td key={key}><div className="ps-value"><strong>{privateMoney(costs[key])}</strong><span className="ps-basis">{count(counts[key])} 人</span></div><PrivateCostChange value={costs[key]} previous={compareCosts?previous?.costs[key]??null:null}/></td>)}</>;
}
export function SourceFollowupOriginal({month,field,reference}:{month:string;field:'consulted'|'converted';reference?:PrivateSourceReference}){
 const label=Number(month.slice(5))+'月';
 return <small className="ps-reference-value">{reference&&(reference.status==='recorded'||reference[field]===0)?label+'原有 '+(reference[field]===null?'未填写':count(reference[field])+' 人'):label+(reference?.status==='unassigned'?'原有未填写':'未登记')}</small>;
}
export function PrivateSourceResults({value,previous,summaryOnly=false,collapsible=false}:{value:PrivateView;previous?:PrivateView;summaryOnly?:boolean;collapsible?:boolean}){
 if(!value.sourceData)return null;
 const prior=previous?.sourceData?previous:undefined;
 const monthly=value.sourceData.schemaVersion===3?value.sourceData:null;
 const purposeName=(subject:string,demand:string)=>value.purposeCatalog?.[subject]?.find(p=>p.id===demand)?.name??demand;
 return <div className="private-source-results" data-private-format="sources">
  {!summaryOnly&&<PromotionPrivateTotals value={value} previous={prior}/>}
  <SourceGroup title={monthly?'推广帖来源':'推广来源'} collapsible={collapsible} caption={value.unmapped>0?privateMoney(value.unmapped)+' 待归类':monthly?'本月推广成本 · 往月后续单列':prior?'成本变化较上月':collapsible?'':'按学科与推广大类归集'}>
   <div className="ps-table-scroll" role="region" aria-label="推广来源成本明细" tabIndex={0}><table className="ps-promotion-table"><thead><tr><th scope="col">学科／推广大类</th><th scope="col">实际消耗</th><th scope="col">私域增加成本</th><th scope="col">课程意向成本</th><th scope="col">成交成本</th></tr></thead>
    {value.subjects.map(subject=>{const old=prior?.subjects.find(s=>s.id===subject.id);return <tbody key={subject.id} className="ps-subject"><tr className="ps-subtotal"><th scope="row">{courseName(subject.name)}<span>学科小计</span></th><CostCells spend={subject.spend} counts={subject.counts} costs={subject.costs} previous={old} compareCosts={!prior||samePrivateCostBasis(value,prior)}/></tr>{subject.demands.map(demand=><tr key={demand.demand} data-source-key={subject.id+':'+demand.demand}><th scope="row">{demand.label}</th><CostCells {...demand} previous={old?.demands.find(d=>d.demand===demand.demand)} compareCosts={!prior||samePrivateCostBasis(value,prior)}/></tr>)}</tbody>;})}
    {!value.subjects.length&&<tbody><tr><td colSpan={5} className="ps-empty">本月尚无推广来源记录</td></tr></tbody>}
   </table></div>
   {monthly&&monthly.followups.length>0&&<section className="ps-followup-results"><h4>往月推广后续</h4><div className="ps-table-scroll" role="region" aria-label="往月推广后续人数" tabIndex={0}><table className="ps-followup-table"><thead><tr><th>来源月份</th><th>学科</th><th>推广大类</th><th>新增课程意向</th><th>新增成交</th></tr></thead><tbody>{[...monthly.followups].sort((a,b)=>b.sourceMonth.localeCompare(a.sourceMonth)).map(row=><tr key={followupKey(row)} data-followup-key={followupKey(row)}><th>{row.sourceMonth}</th><td>{sourceSubjectName(row.subjectId,value)}</td><td>{purposeName(row.subjectId,row.demand)}</td><td>{count(row.consulted)}<SourceFollowupOriginal month={row.sourceMonth} field="consulted" reference={value.followupReferences?.find(ref=>followupKey(ref)===followupKey(row))}/></td><td>{count(row.converted)}<SourceFollowupOriginal month={row.sourceMonth} field="converted" reference={value.followupReferences?.find(ref=>followupKey(ref)===followupKey(row))}/></td></tr>)}</tbody></table></div></section>}
   {monthly&&monthly.unassigned.length>0&&<section className="ps-followup-results"><h4>原有人数记录</h4><div className="ps-table-scroll"><table className="ps-pending-table"><thead><tr><th>来源</th><th>原课程意向</th><th>原成交</th></tr></thead><tbody>{monthly.unassigned.map(row=><tr key={row.subjectId+':'+row.demand}><th>{sourceSubjectName(row.subjectId,value)} · {purposeName(row.subjectId,row.demand)}</th><td>{count(row.consulted)}</td><td>{count(row.converted)}</td></tr>)}</tbody></table></div></section>}
  </SourceGroup>
  <SourceGroup title={monthly?'非推广帖来源':'非推广来源'} collapsible={collapsible}><div className="ps-table-scroll" role="region" aria-label="非推广来源人数明细" tabIndex={0}><table className="ps-organic-table"><thead><tr><th scope="col">学科</th><th scope="col">细分来源</th><th scope="col">私域增加</th><th scope="col">课程意向</th><th scope="col">成交</th></tr></thead><tbody>{value.sourceData.nonPromotion.map(row=><tr key={row.id} data-organic-id={row.id}><th scope="row">{sourceSubjectName(row.subjectId,value)}</th><td>{row.source}</td>{privateFields.map(key=><td key={key} title={'kind' in row&&row.kind==='renewal'&&key==='added'?'老客续费不增加私域人数':undefined}>{count(row[key])}</td>)}</tr>)}{!value.sourceData.nonPromotion.length&&<tr><td colSpan={5} className="ps-empty">本月尚无非推广来源记录</td></tr>}</tbody></table></div></SourceGroup>
  {monthly?.legacyRecord&&<details className="ps-legacy"><summary>原有人数记录</summary><div className="ps-table-scroll"><table><thead><tr><th>记录</th><th>私域增加</th><th>课程意向</th><th>成交</th></tr></thead><tbody><tr><th>原已登记总数</th>{privateFields.map(field=><td key={field}>{count(monthly.legacyRecord!.total[field])}</td>)}</tr>{monthly.legacyRecord.rows.map((row,index)=><tr key={index}><th>{sourceSubjectName(row.subjectId,value)} · {row.demand==='total'?'学科合计':purposeName(row.subjectId,row.demand)}</th>{privateFields.map(field=><td key={field}>{count(row[field])}</td>)}</tr>)}</tbody></table></div></details>}
  {value.sourceData.note&&<p className="monthly-note">{value.sourceData.note}</p>}
 </div>;
}
function SourceGroup({title,caption,collapsible,children}:{title:string;caption?:string;collapsible:boolean;children:ReactNode}){
 const heading=<><h3>{title}</h3>{caption&&<span>{caption}</span>}</>;
 return collapsible?<details className="ps-group ps-disclosure" aria-label={title}><summary>{heading}</summary>{children}</details>:<section className="ps-group" aria-label={title}><header>{heading}</header>{children}</section>;
}
function sourceSubjectName(id:string,value:PrivateView){return courseName(value.subjectNames?.[id]??value.subjects.find(s=>s.id===id)?.name??id);}
