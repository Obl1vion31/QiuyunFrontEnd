import React from 'react';
import type {PlanContent,PlanItem,PlanGroup} from '../db/monthly-plan-types';
import {monthlyAssignmentDescription,monthWeeks,compactPlanItems} from '../db/monthly-plan-types';
import type {MonthlyPlanView} from '../db/monthly-plans';
import {businessDateTime} from '../scripts/business-date';
import WeeklyCardDetails from './WeeklyCardDetails';

type Progress=MonthlyPlanView['items'][number];
type Candidate={id:string;name:string;plannedAt:string;actualAt:string|null};
const identity=(item:PlanItem)=>item.scheduleId??item.id;
export function deletedSource(group: PlanGroup, deleted?: string[]) {
 return group.id.startsWith('booking:deleted:') || !!(group.annualPlanId && deleted?.includes(group.annualPlanId));
}
function AnnualSource({month,group,deleted}:{month:string;group:PlanGroup;deleted?:string[]}) {
 if (deletedSource(group, deleted)) return <span className="annual-source-deleted">原规划已删除</span>;
 return group.annualPlanId && <a href={'/business/annual-plan?year='+month.slice(0,4)+'&row='+group.annualPlanId} target="_blank" rel="noreferrer">年度来源 V{group.annualVersion} ↗</a>;
}
export function MonthlyPlanChipEvidence({month,group,deleted,item,schedule,known,addition,children}:{
 month:string;group:PlanGroup;deleted?:string[];item?:PlanItem;schedule?:Candidate|null;known?:Progress;addition?:boolean;children?:React.ReactNode;
}){
 const scheduleId=item?.scheduleId??schedule?.id;
 const reason=group.id.startsWith('carry:')?'':group.reason;
 return <div className="monthly-chip-evidence">
  {addition&&<p>追加计划</p>}
  {schedule&&<p>应发 {businessDateTime(schedule.plannedAt)}</p>}
  {schedule?.actualAt&&<p>已登记 {businessDateTime(schedule.actualAt)}</p>}
  {scheduleId&&<a href={'/business/operations-schedule?display=ledger&row='+scheduleId} target="_blank" rel="noreferrer">原排期 ↗</a>}
  {known?.pending&&<p>已提交待审</p>}
  {known?.status==='rejected'&&<p>驳回待处理</p>}
  {known?.crossWeek&&<p>跨Week安排</p>}
  {known?.deadline&&!known.submittedAt&&<p>落实截止 {businessDateTime(known.deadline)}</p>}
  {known?.submittedAt&&<p>{known.timely?'已按时提交':'已逾时提交'}</p>}
  {known?.overdue&&<p>落实已超48小时</p>}
  {deletedSource(group,deleted)&&item?.booking&&<p>{group.name}</p>}
  <AnnualSource month={month} group={group} deleted={deleted}/>
  {group.note&&<p className="monthly-plan-dates">{group.note}</p>}
  {reason&&<p>{reason}</p>}
  {known?.reason&&known.reason!==reason&&<p>{known.reason}</p>}
  {children}
 </div>;
}
export default function MonthlyPlanSummary({month,content,deleted,execution,candidates=[],progressKnown=true,showEmptyWeeks=true,cards=false}:{month:string;content:PlanContent;deleted?:string[];execution?:Progress[];candidates?:Candidate[];progressKnown?:boolean;showEmptyWeeks?:boolean;cards?:boolean}){
 const separate=new Set(execution?.filter(item=>item.submittedAt||item.pending||item.schedule||item.history?.length).map(item=>item.id));
 const progress=new Map(execution?.map(item=>[item.id,item]));
 function record(item:PlanItem){
  const known=item.scheduleId?execution?.find(e=>e.scheduleId===item.scheduleId):progress.get(item.id);
  // 旧封存名额可能重复，具体排期身份及冻结候选优先，不串到另一篇帖子。
  const schedule=item.scheduleId?(known?.schedule?.id===item.scheduleId?known.schedule:candidates.find(c=>c.id===item.scheduleId)):known?.schedule;
  const registered=schedule?!!schedule.actualAt:item.scheduleId||!progressKnown?null:false;
  return {item,known,schedule,registered};
 }
 const weeks:[number|null,string,string][]=[...monthWeeks(month).map(w=>[w.week,w.from,w.through] as [number,string,string]),...(content.items.some(i=>!i.week)?[[null,'',''] as [null,string,string]]:[])];
 return <div className={cards?'monthly-plan-summary monthly-plan-board monthly-plan-read-board':'monthly-plan-summary'} data-monthly-plan-summary>
  {content.groups.filter(g=>deletedSource(g,deleted)&&!content.items.some(i=>i.groupId===g.id)).map(g=>
   <div className="monthly-deleted-source" key={g.id}><strong>{g.name}</strong><span>{g.quantity==null?'数量待定':g.quantity+' 篇'}</span><AnnualSource month={month} group={g} deleted={deleted}/></div>)}
  {weeks.filter(([week])=>showEmptyWeeks||content.items.some(item=>item.week===week)).map(([week,from,through])=>{
   const items=content.items.filter(item=>item.week===week);
   const groups=content.groups.filter(group=>items.some(item=>item.groupId===group.id));
   return <section className={cards?'monthly-week':'monthly-plan-week-summary'} key={week??'unassigned'}>
    <header><h3>{week?`Week ${week}`:'待分配'}</h3>{week&&<time>{cards?from.slice(5)+' 至 '+through.slice(5):from+'—'+through}</time>}{cards&&<b>{items.length}篇</b>}</header>
    <div className={cards?'monthly-week-items':'monthly-plan-projects'}>{groups.flatMap<{group:PlanGroup;itemId:string|null;itemIds?:string[]}>(group=>cards?compactPlanItems(items.filter(item=>item.groupId===group.id),separate).map(chunk=>({group,itemId:chunk[0].id,itemIds:chunk.map(identity)})):[{group,itemId:null}]).map(({group,itemId,itemIds})=>{
     const rows=items.filter(item=>item.groupId===group.id&&(!itemIds||itemIds.includes(identity(item)))).map(record),unknown=rows.some(r=>r.registered===null),pending=rows.filter(r=>r.registered===false).length;
     if(cards){
      const {item,known,schedule}=rows[0],name=schedule?.name??(item.booking?item.booking.publishOn.slice(5)+' '+item.booking.title:group.name);
      const kind=item.booking?'占位':item.kind==='carry'?'遗留':item.kind==='existing'?'指定':'新';
      return <div className="monthly-plan-chip" data-plan-project={group.id} key={identity(item)} data-plan-count={rows.length}>
       <WeeklyCardDetails readOnly fitContent boundary=".monthly-week" label={kind+' '+name} triggerContent={<><span className="monthly-chip-name"><span className="monthly-plan-kind" data-kind={item.kind}>{kind}</span><span className="monthly-chip-title">{name}</span>{deletedSource(group,deleted)&&<span className="annual-source-deleted">原规划已删除</span>}</span>{rows.length>1&&<b>×{rows.length}</b>}</>}>
        <div className="monthly-plan-chip-detail">
         <strong>{name}</strong>
         <MonthlyPlanChipEvidence deleted={deleted} month={month} group={group} item={item} schedule={schedule} known={known}>
          {!!known?.history?.length&&<details><summary>调整记录 ({known.history.length})</summary>{known.history.map((h,i)=><p key={i}>{businessDateTime(h.at)} · {monthlyAssignmentDescription(h)}</p>)}</details>}
         </MonthlyPlanChipEvidence>
        </div>
       </WeeklyCardDetails>
      </div>;
     }
     return <details key={itemId??group.id} className="monthly-plan-project" data-plan-project={group.id}>
      <summary><strong>{cards?(rows[0].schedule?.name??`${group.name} · ${content.items.filter(i=>i.groupId===group.id).findIndex(i=>i.id===itemId)+1}`):group.name}</strong>{deletedSource(group,deleted)&&<span className="annual-source-deleted">原规划已删除</span>}<span>{cards?(rows[0].item.kind==='carry'?'上月遗留':rows[0].item.kind==='existing'?'已有排期':'本月新做'):<>计划 <b>{rows.length}</b> 篇</>}</span><span>{cards?(unknown?'登记未记录':pending?'尚未登记':'已登记'):<>未登记 <b>{unknown?'—':pending}</b> 篇</>}</span><span className="monthly-plan-details-action">查看详情</span></summary>
      <div className="monthly-plan-project-detail">
       {(group.note||group.reason||group.annualPlanId)&&<div className="monthly-plan-source-detail"><AnnualSource month={month} group={group} deleted={deleted}/>{group.note&&<p>{group.note}</p>}{group.reason&&<p>{group.reason}</p>}</div>}
       <div className="monthly-table-scroll"><table><thead><tr><th>具体帖子</th><th>应发时间</th><th>发布登记</th><th>落实情况</th></tr></thead><tbody>{rows.map(({item,known,schedule,registered})=><tr key={identity(item)}>
        <td>{schedule?.name??(item.booking&&item.booking.publishOn+' '+item.booking.title)??`${group.name} · 名额 ${content.items.filter(i=>i.groupId===group.id).findIndex(i=>i.id===item.id)+1}`}{(schedule?.id||item.scheduleId)&&<a className="monthly-record-link" href={`/business/operations-schedule?display=ledger&row=${schedule?.id??item.scheduleId}`} target="_blank" rel="noreferrer">原排期 ↗</a>}{item.kind!=='new'&&<small className="monthly-deadline">{item.kind==='carry'?'上月遗留':'已有排期'}</small>}</td>
        <td>{schedule?businessDateTime(schedule.plannedAt):item.scheduleId?'未记录':'尚未排期'}</td>
        <td>{schedule?.actualAt?businessDateTime(schedule.actualAt):registered===null?'未记录':'尚未登记'}</td>
        <td>{known?.pending?'已提交待审':known?.status==='rejected'?'驳回待处理':known?.status==='scheduled'?'已排期':schedule?'已排期':item.scheduleId?'未记录':'待落实'}{known?.crossWeek&&<small className="monthly-deadline">跨Week安排</small>}{known?.submittedAt&&<small className="monthly-deadline">{known.timely?'已按时提交':'已逾时提交'}</small>}{known?.overdue&&<small className="monthly-deadline">落实已超48小时</small>}{known?.deadline&&<small className="monthly-deadline">落实截止 {businessDateTime(known.deadline)}</small>}{known?.reason&&<p>{known.reason}</p>}{!!known?.history?.length&&<details><summary>调整记录 ({known.history.length})</summary>{known.history.map((h,i)=><p key={i}>{businessDateTime(h.at)} · {monthlyAssignmentDescription(h)}</p>)}</details>}</td>
       </tr>)}</tbody></table></div>
      </div>
     </details>;
    })}{!groups.length&&!cards&&<p className="monthly-plan-empty">暂无安排</p>}</div>
   </section>;
  })}
 </div>;
}
