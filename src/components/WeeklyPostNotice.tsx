import {useEffect,useState} from 'react';
import {postDate,postLabel,reviewSummary,weeklyCutoff,type PostTask,type WeeklyReview} from '../db/weekly-post';
import type {WeeklyMeetingDraft} from '../db/schema';
import '../styles/weekly-post.css';

export function PostMark({tone}:{tone:string}){
 return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
 {tone==='conflict'?<path d="M12 3 1.8 20h20.4ZM12 9v4m0 3v.2"/>:<><circle cx="12" cy="12" r="9"/><path d={tone==='good'?'m8 12 3 3 5-6':tone==='info'?'M12 7v5l3 2':'M12 11v5m0-9v.1'}/></>}</svg>;
}
export function DailyWeeklyNotice({reviews}:{reviews:WeeklyReview[]}){
 const [more,setMore]=useState(false);
 return <section className={'wk-message wk-daily '+reviewSummary(reviews[0]).tone}><PostMark tone={reviewSummary(reviews[0]).tone}/><div className="wk-notice-body">
 {reviews.slice(0,more?reviews.length:1).map(review=>{
  const {status,action,copy}=reviewSummary(review);
  return <div key={review.meetingId} className="wk-notice-core"><div><h3>{review.name}<span>{status}</span></h3><p>{copy}</p></div><a className="wk-btn solid" href={'/business/meeting-review?meeting='+review.meetingId+(review.busy?'':'&mode=edit')}>{action}</a></div>;
 })}
 {reviews.length>1&&<button type="button" className="wk-btn text" aria-expanded={more} onClick={()=>setMore(!more)}>{more?'收起其他周会':'另有 '+(reviews.length-1)+' 场待处理'}</button>}</div></section>;
}
export function focusPostTask(task:PostTask){
 const field=task.kind==='text'?document.querySelector(task.key==='nextAction'?'.weekly-next-action':'.weekly-core-conclusion'):null;
 field?.querySelector('button')?.click();
 requestAnimationFrame(()=>{
  const el=field?.querySelector('textarea')??(task.card?document.getElementById('discussion-next-'+task.card.key):document.querySelector<HTMLElement>('[data-issue-problem]'));
  if(!el)return;
  el.focus({preventScroll:true});
  const host=field??el.closest('.weekly-promotion-arrangement')??el;
  host.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});
  host.classList.add('wk-pin-point');setTimeout(()=>host.classList.remove('wk-pin-point'),1700);
 });
}
export function WeeklyPostNotice({review,draft,editing,change,busy,recheck}:{recheck:()=>void;review:WeeklyReview;draft:WeeklyMeetingDraft;editing:boolean;change:(draft:WeeklyMeetingDraft)=>void;busy:boolean}){
 const {tasks,effectiveOn,due}=review;
 const missing=tasks.filter(t=>t.kind==='choice');
 const conflict=tasks.some(t=>t.kind==='different'||t.kind==='source');
 const edited=(key:string,value:string)=>change({...draft,promotionDecisions:{...draft.promotionDecisions,[key]:value} as WeeklyMeetingDraft['promotionDecisions']});
 const date=postDate(effectiveOn);
 useEffect(()=>{
  if(!editing)return;
  for(const el of document.querySelectorAll('[id^="discussion-next-"]'))el.setAttribute('aria-invalid',String(tasks.some(t=>t.card&&el.id==='discussion-next-'+t.card.key)));
 },[editing,tasks]);
 if(review.failed)return <section className="wk-message warn"><PostMark tone="warn"/><div className="wk-notice-core"><h3>未能核对最新记录，推广安排保持原样。</h3><button className="wk-btn solid" type="button" disabled={busy} onClick={recheck}>重新检查</button></div></section>;
 if(!tasks.length)return <section className={'wk-message '+(due?'good':'info')}><PostMark tone={due?'good':'info'}/><div className="wk-notice-core"><div><h3>{due?'内容已齐，可以完成定稿':date+' 05:00 自动会后定稿'}</h3><p>{due?'按原生效日 '+effectiveOn+' 执行，保留原日报和后续记录。':'请在此之前保存修改。已手动定稿的周会不会再次执行。'}</p></div>{!editing&&<a className="wk-btn solid" href={'?meeting='+review.meetingId+'&mode=edit'}>{due?'完成定稿':'进入讨论'}</a>}</div></section>;
 return <section className={'wk-panel '+(conflict?'conflict':'warn')} aria-label="定稿前需要处理">
  <header><PostMark tone={conflict?'conflict':'warn'}/><h2>{!due?'定稿前还缺 '+tasks.length+' 项':conflict?'请先核对安排':'还差 '+tasks.length+' 项，周会尚未定稿'}</h2><span>{due?'本场安排均未生效':date+' 05:00 检查'}</span>
   {editing&&conflict&&<button type="button" className="wk-btn outline" disabled={busy} onClick={recheck}>{busy?'正在核对…':'重新核对日报'}</button>}
   {!editing&&<a className="wk-btn solid" href={'?meeting='+review.meetingId+'&mode=edit'}>{conflict?'去核对':'去补充'}</a>}</header>
  {tasks.map(t=>{
   const href='/business/daily-promotion-review?campaign='+encodeURIComponent(t.card?.campaignId??'')+(t.kind==='source'&&t.check?.date?'':'&view=history&from='+(t.check?.date??effectiveOn)+'&to='+effectiveOn);
   return t.kind==='different'?<div className="wk-compare" key={t.key}>
    <div className="wk-compare-who"><strong>{t.label}</strong><span>生效日 {effectiveOn}</span></div>
    <div><span>周会拟议</span><b>{postLabel(draft.promotionDecisions?.[t.key])}</b></div>
    <div><span>日报已存</span><b>{postLabel(t.check?.daily)}</b></div>
    {editing&&<div className="wk-compare-ops"><button type="button" className="wk-btn outline" disabled={busy} onClick={()=>edited(t.key,t.check!.daily!)}>沿用日报安排</button><a className="wk-btn text" href={href} target="_blank" rel="noreferrer">去更正日报 ↗</a></div>}
   </div>:<div key={t.key} className="wk-item"><strong>{t.label}</strong><span>{t.why}</span>
    {editing&&(t.kind==='source'?<a className="wk-btn text" href={href} target="_blank" rel="noreferrer">{t.check?.date?'去补录':'去核对'} ↗</a>:<button type="button" className="wk-btn text" onClick={()=>focusPostTask(t)}>{t.kind==='choice'?'选择安排':'填写'}</button>)}</div>;
  })}
  {editing&&!!missing.length&&<div className="wk-preserve"><span>只填写空白项，已选安排保持不变。</span>
   <button type="button" className="wk-btn outline" disabled={busy} onClick={()=>change({...draft,promotionDecisions:{...draft.promotionDecisions,...Object.fromEntries(missing.map(t=>[t.key,t.card!.currentStatus??t.card!.stageType]))}})}>{missing.length===1?'维持当前状态':'未选的全部维持当前状态'}</button></div>}
 </section>;
}

export function useWeeklyEditor(id:string,stamp:string,date:string,editing:boolean,onError:(stale:boolean)=>void){
 useEffect(()=>{
  if(!editing)return;
  const tab=crypto.randomUUID(),cutoff=weeklyCutoff(date);
  let started=false,stopped=false,last=0;
  const send=async(active:boolean)=>{
   if(!active&&!started)return;
   started=active;
   try{
    const response=await fetch('/api/meeting-reviews/'+id+'/editing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tab,active,stamp}),keepalive:!active});
    if(active&&!response.ok&&!stopped)onError(response.status===409);
   }catch{if(active&&!stopped)onError(false);}
  };
  const tick=()=>{
   const now=Date.now();
   if(now>=cutoff-300000&&now<cutoff+7200000&&now-last>=40000){last=now;void send(true);}
  };
  const leave=()=>{void send(false);};
  tick();const timer=setInterval(tick,5000);
  window.addEventListener('pagehide',leave);
  return ()=>{stopped=true;clearInterval(timer);window.removeEventListener('pagehide',leave);leave();};
 },[id,stamp,date,editing]);
}
