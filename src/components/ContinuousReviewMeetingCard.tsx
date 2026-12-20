import { courseName } from '../data/course-names';
import type {WeeklyNonPromotionCard} from '../db/meeting-weekly-material';
import type {WeeklyPostReference} from '../db/meeting-note-ids';
import CardTitle from './WeeklyCardTitle';

type Row=WeeklyNonPromotionCard&{comparisonOnly?:boolean};
const count=(value:number|null|undefined)=>value==null?'—':value.toLocaleString('zh-CN');
const rate=(value:number|null|undefined)=>value==null?'—':value.toFixed(2)+'%';
const duration=(value:number|null|undefined)=>value==null?'—':value+' 秒';
function Facts({row}:{row:Row}){
 return <dl className="weekly-continuous-metrics"><div><dt>累计阅读量</dt><dd>{count(row.readCount)}</dd></div><div><dt>累计总曝光量</dt><dd>{count(row.exposureCount)}</dd></div><div><dt>点击率</dt><dd>{rate(row.clickRate)}</dd></div><div><dt>平均阅读时长</dt><dd>{duration(row.averageReadDurationSeconds)}</dd></div></dl>;
}
export function ContinuousReviewMeetingCard({rows,context=[],reference}:{rows:Row[];context?:WeeklyNonPromotionCard[];reference?:WeeklyPostReference}){
 const candidates=rows.filter(r=>!r.comparisonOnly&&!r.placeholder),latest=[...(candidates.length?candidates:rows)].sort((a,b)=>(b.recordedThrough??b.dueOn??'').localeCompare(a.recordedThrough??a.dueOn??'')||a.key.localeCompare(b.key))[0];
 if(!latest)return null;
 const history=[...new Map([...rows,...context].filter(r=>r.scheduleId===latest.scheduleId&&r.key!==latest.key&&!r.placeholder&&!r.skipped&&r.recordedThrough).map(r=>[r.key,r])).values()].sort((a,b)=>b.recordedThrough!.localeCompare(a.recordedThrough!));
 return <article className="weekly-stage-card weekly-non-card weekly-continuous-card" data-weekly-continuous={latest.scheduleId}>
  <header><div><CardTitle name={latest.contentName} version={latest.versionNumber} reference={reference}/><small>{latest.subjectName&&`${courseName(latest.subjectName)} · `}推广后持续复盘帖</small></div></header>
  <p className="weekly-continuous-range">累计区间 {latest.statisticsFrom} 至 {latest.recordedThrough??latest.dueOn}</p>
  {latest.placeholder?<p>这次复盘尚未填写。</p>:<Facts row={latest}/>}
  {!!history.length&&<details className="weekly-record-details"><summary>往期记录 ({history.length})</summary><div className="weekly-record-evidence">{history.map(r=><section key={r.key}><h4>{r.statisticsScope==='version_cumulative'?'累计结果':'旧口径 · 只读'} · 截至 {r.recordedThrough}</h4><p>{r.statisticsFrom&&r.statisticsFrom+' 至 '}{r.recordedThrough}</p>{r.statisticsScope==='version_cumulative'?<Facts row={r}/>:<p>阅读量 {count(r.readCount)} · 曝光量 {count(r.exposureCount)} · 点击率 {rate(r.clickRate)} · 3 秒阅读率 {rate(r.threeSecondReadRate)}</p>}</section>)}</div></details>}
  <a href={'/business/non-promotion-review?view=history&row='+encodeURIComponent(latest.key)} target="_blank" rel="noreferrer">查看原始复盘 ↗</a>
 </article>;
}
