import type {WeeklyReportMetrics} from '../db/meeting-report-metrics';
import {businessDate} from '../scripts/business-date';
import {SparkTrend,ReportChange,reportMoney} from './ReportCharts';
export default function WeeklyResultOverview({data,versionNumber}:{data:WeeklyReportMetrics;versionNumber?:number}){
 const fields=[['posts','已登记投放帖子','篇'],['spend','本期总消耗','¥'],['actualOpenCost','实际开口成本','¥'],['actualLeadCost','实际留资成本','¥']] as const;
  const byMeeting=data.basis==='meeting';
  const previous=byMeeting?data.previous?.values:data.previous;
  return <div className="report-weekly-overview" data-trend-basis={byMeeting?'meeting':'legacy-week'}>
   <p className="report-period">{data.current.from}—{data.current.through}<span>{byMeeting
    ?data.previous&&`上次周会：${data.previous.meetingName} · ${data.previous.from}—${data.previous.through}${data.previous.values?'':' · 未保存可比的总览数据'}`
    :`较前期 ${data.previous.from}—${data.previous.through}`}</span></p>
   <div className="report-kpis" data-wide-values={fields.some(([key,,unit])=>unit==='¥'&&reportMoney(data.current[key]).length>9)||undefined}>{fields.map(([key,label,unit])=>{
    const latest=byMeeting?-1:data.weeks.findLastIndex(week=>week[key]!=null);
    const points=byMeeting?data.meetings.map(point=>({
     key:point.meetingId,from:point.from,through:point.through,value:point.values?.[key]??null,current:point.current,
     shortLabel:businessDate(point.meetingAt).slice(5),
     label:`${label} · ${point.meetingName} · ${point.current?(versionNumber==null?'本次':`V${versionNumber} · 本次`):`V${point.versionNumber}`} · ${point.from}—${point.through}`,
    })):data.weeks.map((week,index)=>({...week,value:week[key],current:index===latest,label:`${label} · ${week.from}—${week.through}`}));
    const formatted=points.map(point=>({...point,valueLabel:point.value==null?'未记录':unit==='篇'?`${point.value.toLocaleString('zh-CN')} 篇`:`${reportMoney(point.value)}${key==='actualOpenCost'||key==='actualLeadCost'?'/人':''}`}));
    return <section className={'report-kpi report-kpi-'+key} key={key}>
     <h3>{label}</h3><strong>{unit==='¥'?reportMoney(data.current[key]):data.current[key]?.toLocaleString('zh-CN')}<small>{unit==='篇'?'篇':''}</small></strong>
     {(!byMeeting||data.previous)&&<ReportChange value={data.current[key]} previous={previous?.[key]??null} unit={unit} label={byMeeting?'较上次周会':'较前期'} sense={key==='actualOpenCost'||key==='actualLeadCost'?'lower':'neutral'}/>}
     {byMeeting&&points.filter(point=>point.value!=null).length<2?<p className="report-weekly-trend-empty report-muted">暂无可比较的周会数据</p>:<SparkTrend interactive points={formatted} axis={byMeeting?'version':'date'} connectIntervals={byMeeting} label={byMeeting?`近 ${data.meetings.length} 次周例会`:'每7天汇总（旧版）'}/>}
    </section>;
   })}</div>
   {data.current.missing.length>0&&<p className="report-data-gap">已登记数据 · 待补 {new Set(data.current.missing.map(m=>m.scheduleId)).size} 篇／{data.current.missing.length} 条日度记录</p>}
  </div>;
}
