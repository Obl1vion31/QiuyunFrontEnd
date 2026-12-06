import WeeklyCardDetails from './WeeklyCardDetails';
import {promotionHistoryHref,promotionHistoryStage,type PromotionMeetingHistoryEntry} from '../db/meeting-promotion-history';

const money=(value:number|null)=>value==null?'—':`¥${value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const ExternalArrow=()=> <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 12 12 4M5 4h7v7"/></svg>;

function HistoryCost({entry,kind}:{entry:PromotionMeetingHistoryEntry;kind:'Open'|'Lead'}){
 const cost=entry[`actual${kind}Cost`],count=entry[`actual${kind}Count`],label=kind==='Open'?'开口':'留资';
 return <span className="weekly-history-cost">{money(cost)}{cost==null&&<WeeklyCardDetails variant="info" label={`${label}成本说明`}><p>{count===0?`该统计区间实际${label}人数为 0，无法计算每人${label}成本。`:`该次周会未保存可计算的${label}成本。`}</p></WeeklyCardDetails>}</span>;
}

export function PreviousPromotionReview({entry}:{entry:PromotionMeetingHistoryEntry}){
 return <div className="weekly-previous-review" data-previous-promotion-review>
  <div><p><strong>上次复盘</strong><span>{promotionHistoryStage(entry)}{entry.from&&entry.through?` · ${entry.from}—${entry.through}`:''}</span></p>
   <p className="weekly-previous-costs"><span>开口 {money(entry.actualOpenCost)}{entry.actualOpenCost!=null?'/人':''}</span><span>留资 {money(entry.actualLeadCost)}{entry.actualLeadCost!=null?'/人':''}</span></p></div>
  <a href={promotionHistoryHref(entry)} target="_blank" rel="noopener noreferrer" aria-label={`查看上次周会：${entry.meetingName}，会议 V${entry.meetingVersionNumber}`}><span>{entry.meetingName} <ExternalArrow/></span><small>会议 V{entry.meetingVersionNumber} · 内容 V{entry.versionNumber}</small></a>
 </div>;
}

export default function PromotionMeetingHistory({entries,error}:{entries:PromotionMeetingHistoryEntry[];error?:string}){
 return <section className="weekly-promotion-history" aria-label="本帖历次周会复盘">
  <header><h4>本帖历次周会复盘</h4>{!error&&entries.length>0&&<span>{new Set(entries.map(entry=>entry.meetingId)).size} 次</span>}</header>
  {error?<p role="alert" className="weekly-history-error">{error}</p>:entries.length===0?<p className="weekly-history-empty">暂无往期周会复盘</p>:
   <div className="weekly-history-scroll" role="region" aria-label="本帖历次周会复盘表格" tabIndex={0}>
    <table className="weekly-history-table"><caption className="weekly-visually-hidden">本帖各内容版本在往期周会保存的复盘结果</caption>
     <colgroup><col className="weekly-history-meeting-col"/><col className="weekly-history-version-col"/><col className="weekly-history-range-col"/><col/><col/></colgroup>
     <thead><tr><th scope="col">周会</th><th scope="col">内容版本<small>阶段</small></th><th scope="col">统计区间</th><th scope="col">开口成本<small>元/人</small></th><th scope="col">留资成本<small>元/人</small></th></tr></thead>
     <tbody>{entries.map(entry=><tr key={entry.key} data-promotion-history-row={entry.key}>
      <th scope="row"><a href={promotionHistoryHref(entry)} target="_blank" rel="noopener noreferrer" aria-label={`查看${entry.meetingName}，会议 V${entry.meetingVersionNumber} 原记录`}>{entry.meetingName} <ExternalArrow/></a><small>会议 V{entry.meetingVersionNumber}</small></th>
      <td><span>内容 V{entry.versionNumber}</span><small>{promotionHistoryStage(entry)}</small></td>
      <td className="weekly-history-range">{entry.from&&entry.through?<><time dateTime={entry.from}>{entry.from}</time><span>至 <time dateTime={entry.through}>{entry.through}</time></span></>:<span>未记录区间</span>}</td>
      <td><HistoryCost entry={entry} kind="Open"/></td><td><HistoryCost entry={entry} kind="Lead"/></td>
     </tr>)}</tbody>
    </table>
   </div>}
 </section>;
}
