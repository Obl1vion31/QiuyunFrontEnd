import {WeeklyPostNotice,focusPostTask,useWeeklyEditor,PostMark} from './WeeklyPostNotice';
import {postTasks,decisionCards,postLabel,cardLabel,type WeeklyReview} from '../db/weekly-post';
import { beginWrite } from '../scripts/business-write';
import {unchangedContentMessage,saveResultUnknownMessage,weeklyDeadlineMessage,frozenStatisticsMessage,staleRecordMessage,operationUnavailableMessage,readableOperationError} from '../db/business-messages';
import type {PromotionMeetingHistories} from '../db/meeting-promotion-history';
import {navigate} from 'astro:transitions/client';
import {useEffect,useRef,useState} from 'react';
import WeeklyMeetingPresentation from './WeeklyMeetingPresentation';
import {discussionFromDraft,meetingDiscussionKey} from '../db/meeting-discussion-values';
import {meetingFinalizationIssue} from '../db/meeting-finalization';
import {meetingArrangementsExpired} from '../db/meeting-version-rules';
import type {WeeklyMeetingDraft} from '../db/schema';
import type {WeeklyPostReference} from '../db/meeting-note-ids';
import '../styles/meeting-weekly.css';
export default function BusinessMeetingDiscussion({postReview,snapshot,draft:initial,sourceVersionId,draftVersionId,targetVersionNumber,versionDraft=false,meeting,postReferences,promotionHistories,promotionHistoryError,canEdit=true,effectiveOn,expired:initialExpired=false,rollback,sealedTextOnly=false,canFinalizePost}:{postReview?:WeeklyReview;sealedTextOnly?:boolean;canFinalizePost:boolean;snapshot:any;draft:WeeklyMeetingDraft;sourceVersionId:string;draftVersionId?:string;targetVersionNumber:number;versionDraft?:boolean;meeting:{id:string;updatedAt:string;currentVersionNumber:number};postReferences:Record<string,WeeklyPostReference>;promotionHistories?:PromotionMeetingHistories;promotionHistoryError?:string;canEdit?:boolean;effectiveOn:string;expired?:boolean;rollback?:{allowed:boolean;versions:number[];arrangements:number;reason?:string}}){
 const [draft,setDraft]=useState(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(false),[editing,setEditing]=useState(false),[expired,setExpired]=useState(initialExpired),[backgroundSaving,setBackgroundSaving]=useState(false),[saveTick,setSaveTick]=useState(0);
 const live=useRef(draft),writing=useRef(false),activeDraftId=useRef(draftVersionId);
 const workingDraft=versionDraft||!!activeDraftId.current;
 const baseline=useRef(initial),stamp=useRef(meeting.updatedAt),host=useRef<HTMLDivElement>(null);
 const baselineKey=meetingDiscussionKey(baseline.current),hasChanges=meetingDiscussionKey(draft)!==baselineKey;
 useEffect(()=>{document.dispatchEvent(new Event('business:editing-scope-change'));},[editing]);
 const [checked,setChecked]=useState(postReview);
 const review=checked&&{...checked,due:expired,tasks:postTasks(draft,snapshot.generated.promotions??[],effectiveOn,checked.checks)};
 const recheck=async()=>{
  if(writing.current)return;
  writing.current=true;setBusy(true);setError(false);setMessage('正在核对最新日报…');
  try{
   const response=await fetch('/api/meeting-reviews/'+meeting.id+'?postCheck=1',{cache:'no-store'});
   if(!response.ok)throw new Error();
   const {review:latest}=await response.json();
   if(!latest||latest.stamp!==stamp.current){setStale(true);setMessage('这场会议已有更新，当前输入已保留。');return;}
   if(latest.failed)throw new Error();
   setChecked(latest);setMessage('已重新核对日报，当前填写内容已保留。');
  }catch{setError(true);setMessage('未能读取最新日报，请稍后重新检查。');}
  finally{writing.current=false;setBusy(false);}
 };
 const [stale,setStale]=useState(false);
 useWeeklyEditor(meeting.id,stamp.current,effectiveOn,!!review&&editing&&canEdit,isStale=>{
  setStale(isStale);setError(true);setMessage(isStale?'会议已有新版本，当前输入已保留。':'未能确认编辑状态，请及时保存草稿。');
 });
 const changed=(next:WeeklyMeetingDraft)=>{live.current=next;setDraft(next);setError(false);setMessage('');document.documentElement.dataset.unsaved=String(meetingDiscussionKey(next)!==baselineKey);};
 useEffect(()=>{
  const reclaim=(event:Event)=>(event as CustomEvent).detail.waitUntil((async()=>{
   const response=await fetch(`/api/meeting-reviews/${meeting.id}`,{cache:'no-store'});const result=await response.json();if(!response.ok)throw new Error(result.message);
   if(result.meeting.updatedAt!==stamp.current){
    if(meetingDiscussionKey(live.current)!==meetingDiscussionKey(baseline.current))throw new Error('会议已有新的保存内容，当前输入已保留。请核对后重新打开会议。');
    baseline.current=result.meeting.draftSnapshot;live.current=baseline.current;stamp.current=result.meeting.updatedAt;setDraft(baseline.current);
   }
  })());
  host.current!.addEventListener('business:edit-reclaimed',reclaim);
  const controls=document.querySelector('[data-meeting-mode]');
  const switchMode=async(event:Event)=>{
   const target=event.target as HTMLInputElement;if(target.type!=='radio')return;
   const next=target.value==='edit';
   if(writing.current||next&&!canEdit){target.checked=false;return;}
   if(!next&&document.documentElement.dataset.unsaved==='true'&&!await window.businessConfirm('未保存的修改将被放弃。',{title:'退出编辑',confirmLabel:'放弃修改',cancelLabel:'继续编辑'})){(controls?.querySelector('[value="edit"]') as HTMLInputElement).checked=true;return;}
   if(!next){live.current=baseline.current;setDraft(baseline.current);document.documentElement.dataset.unsaved='false';}
   setEditing(next);setMessage('');
  };
  controls?.addEventListener('change',switchMode);
  const update=()=>setExpired(!snapshot.generated.monthly&&meetingArrangementsExpired(effectiveOn));
  const timer=setInterval(update,1000);update();
  if((versionDraft||new URL(location.href).searchParams.get('mode')==='edit')&&canEdit){setEditing(true);const radio=controls?.querySelector('[value="edit"]') as HTMLInputElement;if(radio)radio.checked=true;}
  return ()=>{host.current?.removeEventListener('business:edit-reclaimed',reclaim);controls?.removeEventListener('change',switchMode);clearInterval(timer);};
 },[]);
 const save=async(stage?:'pre'|'post',background=false,button?:HTMLButtonElement)=>{
  if(host.current?.dataset.staleWrite==='true'){setError(true);setMessage(staleRecordMessage("这场会议"));return false;}
  if(writing.current||stale)return false;
  if(stage==='post'&&review?.tasks.length){focusPostTask(review.tasks[0]);return false;}
  const modified=meetingDiscussionKey(live.current)!==baselineKey;
  if(!modified&&(!stage||!workingDraft&&!(stage==='post'&&snapshot.finalizationStage==='pre'))){setMessage(unchangedContentMessage);return;}
  if(stage&&!sealedTextOnly){const issue=meetingFinalizationIssue(live.current,stage,[],snapshot.generated.monthly?.layoutVersion===2||!!live.current.monthlyRefreshFingerprint);if(issue){setError(true);setMessage(issue.message);if(issue.target.kind==='conclusion'){const label=({coreConclusion:'核心结论',nextAction:'下一步行动'})[issue.target.field];(document.querySelector(`button[aria-label="修改${label}"]`) as HTMLButtonElement)?.click();}return;}}
  let write:ReturnType<typeof beginWrite>|undefined;writing.current=true;setError(false);setMessage('');
  try{
   if(sealedTextOnly){
    if(button)write=beginWrite(button);setBusy(true);const current=live.current;
    const response=await fetch('/api/meeting-reviews/'+meeting.id,{method:'PATCH',headers:{'Content-Type':'application/json','X-Business-Feedback':'local'},body:JSON.stringify({action:'revise_sealed_text',sourceVersionId,expectedUpdatedAt:stamp.current,coreConclusion:current.coreConclusion,nextAction:current.nextAction})});
    const result=await response.json();if(!response.ok)throw new Error(result.message);
    document.documentElement.dataset.unsaved='false';const top=window.scrollY,href='?meeting='+meeting.id+'&version='+result.versionNumber;write?.navigate('文字修订已保存',href);await navigate(href,{history:'replace'});window.scrollTo({top,behavior:'instant'});return true;
   }
   if(stage||!activeDraftId.current){
    const title=stage?`${stage==='post'&&snapshot.generated.monthly?'确认预排期':(stage==='pre'?'会前':'会后')+'定稿'} V${targetVersionNumber}`:`建立 V${targetVersionNumber} 草稿`;
    const proposed=review&&stage==='post'?decisionCards(snapshot.generated.promotions??[]).filter(c=>!review.checks[c.campaignId]?.closed).map(c=>cardLabel(c)+' · '+postLabel(live.current.promotionDecisions?.[c.campaignId])):[];
    const detail=review&&stage==='post'?(proposed.length?'从 '+effectiveOn+' 起执行以下安排。\n'+proposed.join('\n'):'本场没有新增的次日安排。')+'\n\n原会前版本和已登记的日报保留。':stage==='pre'?'将保存本版会前材料，拟议安排暂不执行。':stage==='post'?(snapshot.generated.monthly?'将确认本版预排期，员工随后在排期页落实并提交管理员核对；核对完成前月例会尚未最终封存。':expired?'将保存本次文字修订；既有安排及生效日期保持不变。':'将保存本版会后材料，并按原生效日期执行安排。'):`将建立 V${targetVersionNumber} 草稿，原 V${snapshot.versionNumber} 保留；草稿不会执行安排和事项。`;
    if(!await window.businessConfirm(detail,{title:review&&stage==='post'?'确认'+title:title,confirmLabel:review&&stage==='post'?'确认定稿':stage?(stage==='post'&&snapshot.generated.monthly?'确认预排期':`确认${stage==='pre'?'会前':'会后'}定稿`):'确认保存草稿',cancelLabel:review&&stage==='post'?'再看看':'继续编辑'}))return;
   }
   if(background)setBackgroundSaving(true);else {if(button)write=beginWrite(button,stage?(stage==='post'&&snapshot.generated.monthly?'确认':'定稿'):'保存');setBusy(true);}
   const savingDraft=live.current,values=discussionFromDraft(savingDraft);
   values.promotionInputs=Object.fromEntries(Object.entries(values.promotionInputs).filter(([key])=>snapshot.generated.promotions.some((c:any)=>c.key===key)));
   values.promotionDecisions=Object.fromEntries(Object.entries(values.promotionDecisions).filter(([key])=>snapshot.generated.promotions.some((c:any)=>c.campaignId===key&&!c.testCycleEndedOn)));
   const response=await fetch(`/api/meeting-reviews/${meeting.id}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-Business-Feedback':'local'},body:JSON.stringify({action:stage?'finalize_version_draft':'save_version_draft',stage,sourceVersionId,draftVersionId:activeDraftId.current,expectedUpdatedAt:stamp.current,discussion:values})});
   const result=await response.json().catch(()=>null);
   if(!response.ok){if(response.status===409&&review)setStale(true);throw new Error(result?.message||operationUnavailableMessage('保存会议内容'));}
   if(background){activeDraftId.current=result.versionId;baseline.current=savingDraft;stamp.current=result.updatedAt;document.documentElement.dataset.unsaved=String(meetingDiscussionKey(live.current)!==meetingDiscussionKey(savingDraft));setMessage('草稿已保存');if(meetingDiscussionKey(live.current)!==meetingDiscussionKey(savingDraft))setSaveTick(v=>v+1);return true;}document.documentElement.dataset.unsaved='false';const href=stage?`?meeting=${meeting.id}&version=${result.versionNumber}`:'/business/meeting-review';write?.navigate(!stage?'草稿已保存':stage==='pre'?'会前已定稿':snapshot.generated.monthly?'预排期已确认':'会后已定稿',href);location.assign(href);
  }catch(e){setError(true);setMessage(readableOperationError(e,saveResultUnknownMessage));return false;}finally{write?.finish();writing.current=false;setBusy(false);setBackgroundSaving(false);}
 };
 useEffect(()=>{if(sealedTextOnly||!activeDraftId.current||snapshot.generated.monthly?.layoutVersion!==2||!hasChanges||!editing)return;const timer=setTimeout(()=>void save(undefined,true),1000);return()=>clearTimeout(timer);},[draft,editing,saveTick]);
 const restore=async(button:HTMLButtonElement)=>{
  if(!rollback?.allowed||expired||writing.current)return;
  if(!await window.businessConfirm(`将从 V${snapshot.versionNumber??''} 恢复材料；V${rollback.versions.join('、V')} 将失效，并撤销 ${rollback.arrangements} 项未生效安排。恢复后必须重新确认并会后定稿。`,{title:'恢复历史版本',confirmLabel:'恢复到此版本',cancelLabel:'取消'}))return;
  const write=beginWrite(button,'恢复');writing.current=true;setBusy(true);setError(false);
  try{const res=await fetch(`/api/meeting-reviews/${meeting.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'rollback_version',sourceVersionId,expectedUpdatedAt:stamp.current,confirmed:true})}),result=await res.json();if(!res.ok)throw new Error(result.message||'回溯失败');const href=`?meeting=${meeting.id}&version=${result.versionNumber}&mode=edit`;write.navigate('例会版本已恢复',href);location.assign(href);}catch(e){setError(true);setMessage(readableOperationError(e,'回溯失败，请重试'));}finally{write?.finish();writing.current=false;setBusy(false);setBackgroundSaving(false);}
 };
 const rollbackControl=rollback&&<div className="weekly-rollback"><span title={expired?weeklyDeadlineMessage(effectiveOn,'restore'):rollback.reason}><button type="button" className="business-action-secondary" disabled={busy||expired||!rollback.allowed} onClick={e=>void restore(e.currentTarget)}>恢复到此版本</button></span><small>{expired?weeklyDeadlineMessage(effectiveOn,'restore'):rollback.reason??'恢复后需要重新完成会后定稿'}</small><output role={error?'alert':'status'}>{message}</output></div>;
 return <div ref={host} className="weekly-discussion-host business-form" data-collaboration-resource={`meeting:${meeting.id}`} data-collaboration-label={snapshot.meeting?.name??'例会'} data-collaboration-active={String(editing&&canEdit)}>{!canEdit&&rollbackControl}
 {stale&&<section className="wk-message warn"><PostMark tone="warn"/><div className="wk-notice-core"><div><h3>这场会议已有更新</h3><p>当前输入已保留，请先核对最新版本。</p></div><a className="wk-btn outline" href={'?meeting='+meeting.id} target="_blank" rel="noreferrer">查看最新版 ↗</a></div></section>}
 {review&&!stale&&<WeeklyPostNotice review={review} recheck={recheck} editing={editing} draft={draft} change={changed} busy={busy}/>}
 {snapshot.postMethod&&!versionDraft&&!editing&&<section className="wk-message good"><PostMark tone="good"/><div className="wk-notice-core"><div><h3>{snapshot.postMethod==='automatic'?'自动定稿':snapshot.postMethod==='completed'?'补齐后定稿':'手动定稿'} · 会后 V{snapshot.versionNumber}</h3><p>{snapshot.generated.meetingDecisions?.length?'推广安排从 '+effectiveOn+' 起生效，原日报和后续记录保留。':'本场没有新增的次日安排。'}</p></div><a className="wk-btn outline" href="/business/daily-promotion-review">查看推广复盘</a></div></section>}
 <fieldset className="weekly-fields" disabled={busy}><WeeklyMeetingPresentation snapshot={{...snapshot,draft}} versionDraft={versionDraft} postReferences={postReferences} promotionHistories={promotionHistories} promotionHistoryError={promotionHistoryError} discussion={editing&&canEdit} sealedTextOnly={sealedTextOnly} arrangementsLocked={expired&&!review} effectiveOn={effectiveOn} onChange={changed} onPlanConfirm={async next=>{changed(next);return (await save(undefined,true))===true;}}/></fieldset>{editing&&canEdit&&sealedTextOnly?<footer className="weekly-report-actions"><output role={error?'alert':'status'}>{message||'仅修订核心结论与下一步行动'}</output><button type="button" className="business-action-primary" disabled={busy||!hasChanges} onClick={e=>void save(undefined,false,e.currentTarget)}>保存文字修订</button></footer>:editing&&canEdit?<footer className="weekly-report-actions"><output role={error?'alert':'status'} data-error={error||undefined}>{message||(review?(review.tasks.length?'还需处理 '+review.tasks.length+' 项':hasChanges?'修改未保存':expired?'内容已齐，可完成定稿':'可提前手动定稿'):expired&&snapshot.finalizationStage==='pre'&&!snapshot.generated.monthly?weeklyDeadlineMessage(effectiveOn,'post'):`V${targetVersionNumber} · ${hasChanges?'有未保存修改':versionDraft?'草稿已保存':'内容未变'} · ${frozenStatisticsMessage}`)}</output><button type="button" className="business-action-secondary" disabled={stale||busy||backgroundSaving||!hasChanges} onClick={e=>void save(undefined,false,e.currentTarget)}>保存草稿</button>{snapshot.finalizationStage==='pre'&&!(review&&expired)&&<button type="button" className="business-action-secondary" disabled={busy||backgroundSaving||!hasChanges&&!workingDraft} onClick={e=>void save('pre',false,e.currentTarget)}>会前定稿 V{targetVersionNumber}</button>}<button type="button" className="business-action-primary" disabled={stale||!!review?.failed||!!review?.tasks.length||!canFinalizePost||busy||backgroundSaving||!hasChanges&&!workingDraft&&snapshot.finalizationStage!=='pre'||!review&&snapshot.finalizationStage==='pre'&&expired&&!snapshot.generated.monthly} title={!review&&snapshot.finalizationStage==='pre'&&!snapshot.generated.monthly?expired?weeklyDeadlineMessage(effectiveOn,'post'):`会后定稿截止：${effectiveOn} 05:00（北京时间）`:undefined} onClick={e=>void save('post',false,e.currentTarget)}>{review&&expired?'保存并完成会后定稿':(snapshot.generated.monthly?'确认预排期':'会后定稿')+' V'+targetVersionNumber}</button></footer>:null}</div>;
}
