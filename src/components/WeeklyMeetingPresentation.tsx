import type {PromotionMeetingHistories} from '../db/meeting-promotion-history';
import {readableOperationError} from '../db/business-messages';
import ScheduleExecutionSummary from './ScheduleExecutionSummary';
import WeeklyResultOverview from './WeeklyResultOverview';
import {useReportMotion} from './ReportCharts';
import '../styles/report-presentation.css';
import MonthlyCoreResults from './MonthlyCoreResults';
import MonthlyPlanReference from './MonthlyPlanReference';
import MonthlyMeetingSections,{PlanExecutionSummary} from './MonthlyMeetingSections';
import MeetingIssueBoard from './MeetingIssueBoard';
import MonthlyMeetingIssues from './MonthlyMeetingIssues';
import {withFrozenRateComparisons} from '../db/meeting-rate-comparison';
import {DiscussionText} from './MeetingDiscussionText';
import {useRef,useState,useEffect,type ReactNode} from 'react';
import {PromotionCards,NonPromotionSections} from './WeeklyReviewCards';
import type {WeeklyPostReference} from '../db/meeting-note-ids';
import type {WeeklyMeetingDraft} from '../db/schema';
export default function WeeklyMeetingPresentation({snapshot,postReferences={},promotionHistories,promotionHistoryError,discussion,onChange,onPlanConfirm,arrangementsLocked=false,effectiveOn,fullEditing=false,versionDraft=false,planEditing,promotionSection,nonPromotionSection,sealedTextOnly=false}:{snapshot:any;sealedTextOnly?:boolean;postReferences?:Record<string,WeeklyPostReference>;promotionHistories?:PromotionMeetingHistories;promotionHistoryError?:string;discussion?:boolean;arrangementsLocked?:boolean;effectiveOn?:string;onChange?:(draft:WeeklyMeetingDraft)=>void;onPlanConfirm?:(draft:WeeklyMeetingDraft)=>Promise<boolean>;fullEditing?:boolean;versionDraft?:boolean;planEditing?:boolean;promotionSection?:ReactNode;nonPromotionSection?:ReactNode}){
 snapshot=withFrozenRateComparisons(snapshot);
 if(effectiveOn)snapshot={...snapshot,decisionEffectiveOn:effectiveOn};
 const {generated={},draft={},meeting={}}=snapshot,summary=generated.summary??{},stage=snapshot.finalizationStage;
 const reportRoot=useRef<HTMLElement>(null);useReportMotion(reportRoot,generated.fingerprint??meeting.id??'frozen');
 const [monthlyPreview,setMonthlyPreview]=useState(generated.monthly);
 const [monthlyError,setMonthlyError]=useState(''),[monthlyBusy,setMonthlyBusy]=useState(false);
 useEffect(()=>setMonthlyPreview(generated.monthly),[generated.monthly?.fingerprint]);
 async function loadLegacyMonthly(){setMonthlyBusy(true);setMonthlyError('');try{const response=await fetch(`/api/meeting-reviews/${meeting.id}/monthly-material`),result=await response.json();if(!response.ok)throw new Error(result.message);setMonthlyPreview(result.monthly);onChange?.({...draft,monthlyRefreshFingerprint:result.monthly.fingerprint});}catch(e){setMonthlyError(readableOperationError(e));}finally{setMonthlyBusy(false);}}
 const update=(key:string,value:any)=>onChange?.({...draft,[key]:value});
 const decisions={...Object.fromEntries((generated.meetingDecisions??[]).map((d:any)=>[d.campaignId,d.action==='restart_testing'?'restart_testing':d.targetStatus])),...draft.promotionDecisions};
 const money=(value:any)=>value==null?'—':`¥${Number(value).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
 const editable=!sealedTextOnly&&(discussion||fullEditing);
 const monthly=monthlyPreview?.layoutVersion===2;
 const writing=(field:string,label:string)=>fullEditing?<textarea aria-label={label} data-meeting-field={field} rows={2} value={draft[field]??''} onChange={e=>update(field,e.target.value)}/>:<DiscussionText label={label} value={draft[field]??''} onChange={discussion?value=>update(field,value):undefined}/>;
 return <article ref={reportRoot} className={`weekly-frozen${editable?' weekly-discussion business-form':''}`} data-meeting-snapshot data-weekly-snapshot>
  <section className="weekly-paper weekly-results" data-print-long={(draft.coreConclusion?.length??0)+(draft.nextAction?.length??0)>800?'true':undefined} aria-label="本期结果">
   {!monthly&&<header><h2>本期结果</h2><span className={`weekly-final-stage ${stage==='post'?'post':''}`}>{stage==='pre'?'会前':stage==='post'?'会后':'历史'}{versionDraft?' · 草稿':'定稿'}</span></header>}
   {monthly?<MonthlyCoreResults core={monthlyPreview.core} embedded/>:generated.reportMetrics?<WeeklyResultOverview data={generated.reportMetrics} versionNumber={snapshot.versionNumber}/>:<><div className="weekly-summary"><div><span>{generated.monthly?'可复盘阶段帖子':'实际跑量帖子'}</span><strong>{summary.posts??'—'}<small>篇</small></strong></div><div><span>{generated.monthly?'阶段卡消耗':'本期总消耗'}</span><strong>{money(summary.spend)}</strong></div><div><span>{generated.monthly?'阶段实际开口成本':'实际开口成本'}</span><strong>{money(summary.actualOpenCost)}</strong></div><div><span>{generated.monthly?'阶段实际留资成本':'实际留资成本'}</span><strong>{money(summary.actualLeadCost)}</strong></div></div>
   </>}
   <div className="weekly-takeaways"><div className="weekly-core-conclusion"><h3>核心结论</h3>{writing('coreConclusion','核心结论')}</div><div className="weekly-next-action"><h3>下一步行动</h3>{writing('nextAction','下一步行动')}</div></div>
  </section>
  {!monthlyPreview&&meeting.meetingType==='monthly'&&editable&&<section className="monthly-section"><button type="button" disabled={monthlyBusy} onClick={()=>void loadLegacyMonthly()}>{monthlyBusy?'正在读取…':'更新月度材料'}</button>{monthlyError&&<p role="alert">{monthlyError}</p>}</section>}
  {monthlyPreview&&<MonthlyMeetingSections monthly={monthlyPreview} onMaterialChange={setMonthlyPreview} draft={draft} editable={!!editable} onChange={onChange} onPlanConfirm={onPlanConfirm} allowRefresh={!!discussion&&!fullEditing} meetingId={meeting.id}/>}
  {generated.scheduleComparison?<ScheduleExecutionSummary value={generated.scheduleComparison} weekly/>:editable&&stage==='pre'&&draft.monthlyPlanReference?<MonthlyPlanReference key={draft.monthlyPlanReference.id} reference={draft.monthlyPlanReference} frozen={generated.monthlyPlanExecution} onChange={reference=>update('monthlyPlanReference',reference)}/>:generated.monthlyPlanExecution&&<PlanExecutionSummary plan={generated.monthlyPlanExecution}/>}
  {!monthly&&(promotionSection??<section className="weekly-frozen-cards" aria-label="推广帖阶段复盘"><header className="weekly-section-heading"><h2>推广帖阶段复盘</h2><span>{generated.promotions?.length??0} 个阶段</span></header>
   <PromotionCards rows={generated.promotions??[]} inputs={draft.promotionInputs??{}} decisions={decisions} effectiveOn={snapshot.decisionEffectiveOn} decisionStage={stage} postReferences={postReferences} promotionHistories={promotionHistories} promotionHistoryError={promotionHistoryError} readonly arrangementsLocked={arrangementsLocked} discussion={discussion} onInput={(key,field,value)=>update('promotionInputs',{...draft.promotionInputs,[key]:{...draft.promotionInputs[key],[field]:value}})} onDecision={(key,value)=>update('promotionDecisions',{...draft.promotionDecisions,[key]:value})}/>
   {!generated.promotions?.length&&<p className="weekly-empty">本次未选推广阶段</p>}
  </section>)}
  {!monthly&&(nonPromotionSection??<NonPromotionSections categoryOrder={generated.nonPromotionCategoryOrder} rows={(generated.nonPromotions??[]).map((r:any)=>({...r,conclusion:draft.nonPromotionNotes?.[r.key]??r.conclusion}))} postReferences={postReferences} excluded={generated.excludedNonPromotions??[]} readonly onConclusion={discussion?(key,value)=>update('nonPromotionNotes',{...draft.nonPromotionNotes,[key]:value}):undefined}/>)}
  {monthlyPreview&&<MonthlyMeetingSections part="planning" monthly={snapshot.monthlyPlanLiveState?{...monthlyPreview,plan:{...monthlyPreview.plan,...snapshot.monthlyPlanLiveState}}:monthlyPreview} draft={draft} editable={!sealedTextOnly&&(planEditing??!!editable)} onChange={onChange} onPlanConfirm={onPlanConfirm}/>}
  {monthlyPreview?<MonthlyMeetingIssues monthly={monthlyPreview} draft={draft} editable={!!editable} onChange={onChange}/>:<MeetingIssueBoard issues={draft.issues} editable={!!editable} onChange={issues=>update('issues',issues)}/>}
  {!!(draft.temporaryNotes||draft.temporaryLinks?.length||generated.attachments?.length)&&<section className="weekly-paper"><header><h2>历史补充材料</h2></header><p>{draft.temporaryNotes}</p>{draft.temporaryLinks?.map((l:any)=><p key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{l.label||l.url}</a></p>)}<div className="weekly-images">{generated.attachments?.map((a:any)=>a.mimeType==='application/pdf'?<a key={a.id} href={`/api/meeting-attachments/${a.id}`}>{a.name}</a>:<a key={a.id} href={`/api/meeting-attachments/${a.id}`}><img src={a.dataUrl??`/api/meeting-attachments/${a.id}`} alt={a.name}/></a>)}</div></section>}
  <div className="weekly-frozen-links"><a href={`/business/operations-schedule?month=${meeting.periodStart?.slice(0,7)}`}>查看内容发布排期 ↗</a></div>
 </article>;
}
