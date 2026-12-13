import { beginWrite } from './business-write';
import {saveResultUnknownMessage,readableOperationError} from '../db/business-messages';
import {businessConfirm} from './business-dialog';
import {getInspector} from './business-inspector';
import {trackFormChanges} from './form-changes';
import {readBusiness} from './business-read';
import {refreshPromotionSchedule,randomRequestKey} from './promotion-timeline';
import {noteIdPeriodsLabel} from '../db/note-identity-rules';

function initialize(){
 document.querySelectorAll<HTMLFormElement>('[data-note-identity-form]:not([data-note-ready])').forEach(form=>{
  form.dataset.noteReady='true';const pane=form.closest<HTMLElement>('[data-inspector]')!,message=form.querySelector<HTMLOutputElement>('[data-note-identity-message]')!,button=form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  let busy=false,saved=false,requestKey=randomRequestKey(),oldPeriods='';
  const changes=trackFormChanges(form,()=>{if(changes.dirty)pane.dataset.dirty='true';else if(!pane.querySelector('form[data-dirty=true]'))getInspector(pane).setClean();});
  form.addEventListener('input',()=>{if(!saved)requestKey=randomRequestKey();});
  const preview=async()=>{
   const q=new URLSearchParams({versionId:field('versionId').value,effectiveOn:field('effectiveOn').value});
   const result=await readBusiness(form,async read=>{const res=await fetch(form.action+'?'+q,{cache:'no-store',signal:read.signal});const body=await res.json();if(!res.ok)throw new Error(body.message);return body;});
   if(!result||!form.isConnected)return;field('expectedFingerprint').value=result.fingerprint;form.closest('[data-note-identity]')!.querySelector('[data-current-note-id]')!.textContent=result.platformNoteId??'未填写';oldPeriods=noteIdPeriodsLabel(result.periods);
  };
  form.addEventListener('business:note-edit',()=>{void preview().catch(error=>{if(form.isConnected)message.textContent=readableOperationError(error,'暂时无法读取笔记归属，请稍后重试。');});});
  const refresh=async()=>{
   const selected=pane.dataset.selectedId,top=pane.querySelector<HTMLElement>('[data-inspector-body]')?.scrollTop??0;
   await refreshPromotionSchedule(form.dataset.scheduleId!,undefined,true);
   if(pane.dataset.selectedId!==selected||pane.hidden)return;
   const next=pane.querySelector<HTMLFormElement>('[data-note-identity-form]');
   for(let ancestor:HTMLElement|null=next;ancestor&&ancestor!==pane;ancestor=ancestor.parentElement)if(ancestor instanceof HTMLDetailsElement)ancestor.open=true;
   const identity=next?.closest('[data-note-identity]');
   if(identity){const feedback=document.createElement('output');feedback.setAttribute('role','status');feedback.textContent='笔记 ID 已更正。';identity.append(feedback);}
   identity?.querySelector<HTMLElement>('[data-note-edit]')?.focus({preventScroll:true});
   const body=pane.querySelector<HTMLElement>('[data-inspector-body]');if(body)body.scrollTop=top;
  };
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(busy)return;
   if(saved){busy=true;try{await refresh();}catch{message.textContent='已保存，展示更新失败。请重新读取。';}finally{busy=false;}return;}
   if(!form.reportValidity())return;
   busy=true;button.disabled=true;
   try{await preview();}catch(error){message.textContent=readableOperationError(error,'读取更正范围失败，请重试。');busy=false;button.disabled=false;return;}
   const data=new FormData(form),value=String(data.get('platformNoteId')).trim().toLowerCase(),from=String(data.get('effectiveOn'));
   const range=data.get('scope')==='version'?'本版本全部阶段':`${from} 起（包含当天）及之后`;
   if(!await businessConfirm(`V${form.dataset.versionNumber} · ${range}\n原记录：${oldPeriods||form.closest('[data-note-identity]')!.querySelector('[data-current-note-id]')!.textContent}\n新 ID：${value}\n\n此范围内原有的后续 ID 切换将被替换，其他版本保持。`,{title:'确认笔记 ID 更正',confirmLabel:'确认更正',cancelLabel:'继续编辑'})){busy=false;button.disabled=false;return;}
   if(!form.isConnected){busy=false;button.disabled=false;return;}message.textContent='';
   data.set('platformNoteId',value);data.set('requestKey',requestKey);data.set('confirmed','true');const write=beginWrite(button,'更正');
   try{
    const response=await fetch(form.action,{method:'POST',body:data,headers:{Accept:'application/json'}}),result=await response.json();
    if(!response.ok){message.textContent=result.message??'更正失败，输入已保留。';if(result.code==='NOTE_ID_CHANGED'){await preview();requestKey=randomRequestKey();}return;}
    write.saved('已更正');saved=true;changes.capture();if(!pane.querySelector('form[data-dirty=true]'))getInspector(pane).setClean();
    try{await refresh();}catch{message.textContent='已保存，展示更新失败。请重新读取。';button.textContent='重新读取';for(const control of form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input:not([type=hidden]),[data-note-cancel]'))control.disabled=true;}
   }catch{message.textContent=saveResultUnknownMessage;}
   finally{write.finish();busy=false;button.disabled=false;}
  });
 });
}
document.addEventListener('astro:page-load',initialize);document.addEventListener('business:inspector-render',initialize);document.addEventListener('business:promotion-fragment-updated',initialize);initialize();
