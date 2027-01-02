import { beginWrite } from './business-write';
import {saveResultUnknownMessage,readableOperationError} from '../db/business-messages';
import {prepareJuguangResidual} from './juguang-residual';
import {readBusiness} from './business-read';
import {randomRequestKey,refreshPromotionSchedule,retryReviewList} from './promotion-timeline';
import {businessConfirm} from './business-dialog';
import {queueJuguangRead} from './juguang-daily';
import type {JuguangMetricPreview} from '../integrations/juguang-metric-types';
type Candidate={campaignId:string;scheduleId:string;contentName:string;versionNumber:number;startedOn:string;endedOn:string;sourceStageStartedOn:string;earliestDate:string;latestDate:string};
function initialize(){
 const editor=document.querySelector<HTMLElement>('[data-residual-editor]');if(!editor||editor.dataset.ready)return;editor.dataset.ready='true';
 const search=editor.querySelector<HTMLFormElement>('[data-residual-search]')!,choices=editor.querySelector<HTMLFormElement>('[data-residual-candidates]')!,rows=editor.querySelector<HTMLElement>('[data-residual-rows]')!,select=choices.elements.namedItem('campaignId') as HTMLSelectElement,date=choices.elements.namedItem('metricDate') as HTMLInputElement,message=search.querySelector('output')!;
 let candidates:Candidate[]=[];
 document.querySelector('[data-residual-trigger]')?.addEventListener('click',()=>{editor.hidden=false;search.querySelector('input')?.focus({preventScroll:true});});
 editor.querySelector('[data-residual-close]')?.addEventListener('click',async()=>{if(editor.querySelector('form[data-dirty=true]')&&!await businessConfirm('补录内容尚未保存，是否放弃？'))return;rows.querySelectorAll('[data-residual-form]').forEach(row=>row.remove());editor.hidden=true;document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));document.querySelector<HTMLElement>('[data-residual-trigger]')?.focus({preventScroll:true});});
 search.addEventListener('submit',async event=>{
  event.preventDefault();if(!search.reportValidity())return;const button=search.querySelector<HTMLButtonElement>('[type=submit]')!;button.disabled=true;message.textContent='';choices.hidden=true;
  try{const result=await readBusiness(editor,async read=>{const response=await fetch(`/api/promotion-daily?noteId=${encodeURIComponent(String(new FormData(search).get('noteId')))}`,{signal:read.signal,cache:'no-store'}),result=await response.json();if(!response.ok)throw new Error(result.message??'查询失败');return result;});
   if(!result)return;candidates=result.residualCandidates;select.replaceChildren(new Option('请选择活动及版本',''));for(const item of candidates)select.add(new Option(`${item.contentName} · V${item.versionNumber} · ${item.startedOn} — ${item.endedOn}`,item.campaignId));choices.hidden=!candidates.length;message.textContent=candidates.length?'':'未找到已测试淘汰的活动，请核对笔记 ID。';
  }catch(error){message.textContent=readableOperationError(error,'查询失败，请重试。');}finally{button.disabled=false;}
 });
 select.addEventListener('change',()=>{const candidate=candidates.find(item=>item.campaignId===select.value);date.min=candidate?.earliestDate??'';date.max=candidate?.latestDate??'';date.value='';});
 choices.addEventListener('submit',async event=>{
  event.preventDefault();if(!choices.reportValidity())return;const candidate=candidates.find(item=>item.campaignId===select.value);if(!candidate)return;
  const selectedNoteId=String(new FormData(search).get('noteId')).trim().toLowerCase();
  const metricDate=date.value,key=`${candidate.campaignId}:${metricDate}`;if(document.querySelector(`[data-residual-key="${CSS.escape(key)}"]`)){message.textContent='该日期已有补录行。';return;}
  const choose=choices.querySelector<HTMLButtonElement>('[type=submit]')!;if(choose.disabled)return;choose.disabled=true;let fingerprint:string;
  try{
   const result=await readBusiness(choices,async read=>{const query=new URLSearchParams({noteId:selectedNoteId,campaignId:candidate.campaignId,metricDate}),response=await fetch('/api/promotion-daily?'+query,{signal:read.signal,cache:'no-store'}),result=await response.json();if(!response.ok)throw new Error(result.message??'读取失败，请重试。');return result;},{isCurrent:()=>!editor.hidden&&!choices.hidden&&select.value===candidate.campaignId&&date.value===metricDate});
   if(!result)return;fingerprint=result.fingerprint;
  }catch(error){message.textContent=readableOperationError(error,'读取失败，请重试。');return;}finally{choose.disabled=false;}
  addRow(candidate,metricDate,selectedNoteId,fingerprint,rows);
 });
 function addRow(candidate:Candidate,metricDate:string,selectedNoteId:string,fingerprint:string,rows:HTMLElement,preview?:JuguangMetricPreview){
  const key=candidate.campaignId+':'+metricDate;
  const template=editor!.querySelector<HTMLTemplateElement>('[data-residual-template]')!,form=template.content.firstElementChild!.cloneNode(true) as HTMLFormElement;
  form.dataset.residualKey=key;for(const [name,value]of Object.entries({campaignId:candidate.campaignId,metricDate,sourceStageStartedOn:candidate.sourceStageStartedOn}))(form.elements.namedItem(name) as HTMLInputElement).value=value;
  form.querySelector('[data-residual-name]')!.textContent=candidate.contentName;form.querySelector('[data-residual-version]')!.textContent=`V${candidate.versionNumber}`;const time=form.querySelector('time')!;time.dateTime=metricDate;time.textContent=`${Number(metricDate.slice(5,7))}月${Number(metricDate.slice(8))}日`;
  prepareJuguangResidual(form,editor!,candidate.campaignId,metricDate,selectedNoteId);
  const requestKey=randomRequestKey(),feedback=form.querySelector<HTMLElement>('[data-form-message]')!,submit=form.querySelector<HTMLButtonElement>('[type=submit]')!;let busy=false;
  if(preview){
   form.dataset.initialPreview=JSON.stringify(preview);
   // 只更新同一条残留的版本号。保存前服务端还会复核来源、日期和活动。
   form.addEventListener('business:residual-refresh',event=>{
    const next=(event as CustomEvent).detail;
    if(next.noteId===selectedNoteId&&next.preview.source.mappingFingerprint===preview.source.mappingFingerprint)fingerprint=next.fingerprint;
    else feedback.textContent='发布链接已变更，原输入已保留，请核对后重新读取。';
   });
   submit.textContent='保存';
  }
  const updateCost=()=>{const values=Object.fromEntries(new FormData(form)),complete=['spend','platformOpenCount','actualOpenCount','platformLeadCount','actualLeadCount'].every(name=>values[name]!==''),spend=Number(values.spend);for(const [selector,name]of [['[data-open-cost]','actualOpenCount'],['[data-lead-cost]','actualLeadCount']])form.querySelector(selector)!.textContent=complete&&Number(values[name])>0?`¥${(spend/Number(values[name])).toFixed(2)}`:'—';};
  form.addEventListener('input',()=>{form.dataset.dirty='true';document.documentElement.dataset.unsaved='true';updateCost();});form.addEventListener('business:juguang-preview',updateCost);
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(busy||submit.hasAttribute('data-success')||!form.reportValidity())return;busy=true;form.dataset.juguangSaving='true';form.dispatchEvent(new Event('business:juguang-render'));const write=beginWrite(submit,'补录');submit.disabled=true;feedback.textContent='';
   try{const data=new FormData(form);data.set('requestKey',requestKey);data.set('fingerprint',fingerprint);data.set('platformNoteId',selectedNoteId);const response=await fetch('/api/promotion-daily',{method:'POST',body:data,headers:{Accept:'application/json'}}),result=await response.json();if(!response.ok){feedback.textContent=result.message??'补录失败，输入已保留。';return;}
    const label=preview?'已保存':'已补录';
    write.saved(label);form.dataset.dirty='false';form.dataset.juguangPending='false';submit.textContent=label;submit.dataset.success='';
    for(const field of form.querySelectorAll<HTMLInputElement>('input'))field.disabled=true;
    document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));
    await refreshPromotionSchedule(candidate.scheduleId);
   }catch{
    const saved=submit.hasAttribute('data-success');
    if(saved)retryReviewList(form,()=>refreshPromotionSchedule(candidate.scheduleId));
    else feedback.textContent=saveResultUnknownMessage;
   }finally{write.finish();busy=false;form.dataset.juguangSaving=String(submit.hasAttribute('data-success'));form.dispatchEvent(new Event('business:juguang-render'));if(!submit.hasAttribute('data-success')){submit.disabled=false;submit.textContent=preview?'保存':'完成补录';}}
  });rows.hidden=false;rows.append(form);document.dispatchEvent(new Event('business:juguang-form-added'));if(!preview){form.querySelector<HTMLInputElement>('[name=spend]')?.focus({preventScroll:true});message.textContent='';}
 }
 const host=document.querySelector<HTMLElement>('[data-auto-residual]');
 if(!host)return;
 const automatic=host.querySelector<HTMLElement>('[data-auto-rows]')!,warning=host.querySelector<HTMLElement>('[data-residual-warning]')!;
 const empty=document.querySelector<HTMLElement>('[data-review-empty]');
 const retry=warning.querySelector('button')!,summary=warning.querySelector('strong')!,hint=warning.querySelector('span')!;
 let generation=0;
 async function scan(){
  const id=++generation;
  let date=host!.dataset.through!;
  let retried=false;
  if(!warning.hidden){
   warning.dataset.checking='true';retry.disabled=true;
   summary.textContent='正在核对淘汰后的消耗…';hint.textContent='';
  }
  const found=new Set<string>();
  try{
   while(date&&host!.isConnected&&id===generation){
    const result=await queueJuguangRead(async()=>{
     if(!host!.isConnected||id!==generation)return null;
     const res=await fetch('/api/promotion-daily/juguang-preview?residual=1&date='+date,{cache:'no-store',headers:{'X-Business-Feedback':'local'}});
     const value=await res.json();
     if(!res.ok){
      if(value.code==='JUGUANG_BUSY')return 'busy' as const;
      throw new Error(value.message);
     }
     return value as {next:string|null;items:Array<{candidate:Candidate;date:string;noteId:string;fingerprint:string;preview:JuguangMetricPreview}>};
    });
    if(!result||!host!.isConnected||id!==generation)return;
    if(result==='busy'){
     if(retried)throw new Error('聚光正忙，暂时无法核对淘汰后的消耗。');
     // 退回队列外等待，给正常的逐帖读取让路。只重试被占用的这一天。
     retried=true;await new Promise(resolve=>setTimeout(resolve,1000));continue;
    }
    for(const item of result.items){
     const key=item.candidate.campaignId+':'+item.date;
     found.add(key);
     const old=document.querySelector<HTMLFormElement>('[data-residual-key="'+CSS.escape(key)+'"]');
     if(old&&(old.dataset.juguangSaving==='true'||!automatic.contains(old)))continue;
     if(old?.dataset.dirty==='true'){
      old.dispatchEvent(new CustomEvent('business:residual-refresh',{detail:item}));
      continue;
     }
     old?.remove();
     addRow(item.candidate,item.date,item.noteId,item.fingerprint,automatic,item.preview);
     if(empty)empty.hidden=true;
    }
    date=result.next??'';
   }
   if(id!==generation||!host!.isConnected)return;
   warning.hidden=true;
   for(const row of automatic.querySelectorAll<HTMLFormElement>('[data-residual-form]')){
    if(found.has(row.dataset.residualKey!))continue;
    if(row.dataset.dirty==='true'){row.querySelector('[data-form-message]')!.textContent='安排已变化，输入已保留，请核对投放日期。';continue;}
    row.remove();
   }
  }catch(error){
    if(!host!.isConnected||id!==generation)return;
    warning.hidden=false;
    summary.textContent=readableOperationError(error,'暂时无法核对淘汰后的消耗，请稍后重试。');
    hint.textContent='可以继续填写下方复盘。';
  }finally{
   if(id===generation&&host!.isConnected){
    delete warning.dataset.checking;retry.disabled=false;
    automatic.hidden=!automatic.querySelector('[data-residual-form]');
    if(empty)empty.hidden=!automatic.hidden||!warning.hidden||!!document.querySelector('[data-review-container=ready] [data-review-record]');
   }
  }
 }
 retry.addEventListener('click',scan);
 const refresh=()=>{if(host.isConnected)void scan();else document.removeEventListener('business:promotion-fragment-updated',refresh);};
 document.addEventListener('business:promotion-fragment-updated',refresh);
 document.addEventListener('astro:before-swap',()=>document.removeEventListener('business:promotion-fragment-updated',refresh),{once:true});
 setTimeout(refresh,0);
}
document.addEventListener('astro:page-load',initialize);initialize();
