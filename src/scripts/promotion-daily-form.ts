import {openDailyBudget} from './promotion-daily-budget';
import { beginWrite, readAgain } from './business-write';
import {saveResultUnknownMessage} from '../db/business-messages';
import {promotionHistoryImpactMessage} from './promotion-history-impact';
import {guardInitialArrangementSubmission} from './promotion-initial-arrangement';
import {openNoteId} from './promotion-note-id';
import {guardMeetingDecisionSubmission} from './meeting-decision';
import {preparePromotionEditor,registerPromotionEditor} from './promotion-editor-lifecycle';
import {readBusiness} from './business-read';
import {businessConfirm} from './business-dialog';
import {randomRequestKey,refreshPromotionSchedule} from './promotion-timeline';
import {promotionActualLabels,promotionSuccessorOptions} from '../db/promotion-successors.mjs';
import {clonePromotionBudgetChoice,promotionBudgetSubmission,syncPromotionBudgetChoice,syncPromotionBudgetData} from './promotion-budget';

type Values=Record<string,string>;
type Draft={values:Values;dirty:boolean;busy:boolean;message:string;requestKey:string;views:Set<HTMLFormElement>;success?:boolean;decisionBeforeTerminal?:string};
const documents=new WeakMap<Document,Map<string,Draft>>();
const fields=(form:HTMLFormElement)=>[...form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input[name],select[name],textarea[name]')];
const values=(form:HTMLFormElement):Values=>Object.fromEntries(fields(form).map(field=>[field.name,field.value]));
const formKey=(form:HTMLFormElement)=>form.dataset.pendingRecord!;
const metricNames=['spend','platformOpenCount','actualOpenCount','platformLeadCount','actualLeadCount'];
const cost=(spend:number,count:number)=>count>0?`¥${(spend/count).toFixed(2)}`:'—';
type StateDraft={key:string;form:HTMLFormElement;owner:HTMLFormElement;trigger:HTMLButtonElement;original:string;fingerprint:string;target:string;reason:string;saved:boolean;busy:boolean;requestKey:string};
const stateDrafts=new Map<string,StateDraft>();
const setUnsaved=()=>{document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));};
const label=(status:string)=>promotionActualLabels[status]??status;
const statusOptions=(owner:HTMLFormElement):Array<{value:string;label:string}>=>owner.dataset.statusEditOptions?JSON.parse(owner.dataset.statusEditOptions):promotionSuccessorOptions(owner.dataset.actualStatus!);
function positionBubble(state:StateDraft){
 const bubble=state.form,rect=state.trigger.getBoundingClientRect(),{width,height}=bubble.getBoundingClientRect();
 let left=rect.right+12,top=rect.top-12;
 if(left+width>innerWidth-12)left=rect.left-width-12;
 if(left<12){left=Math.max(12,Math.min(rect.left,innerWidth-width-12));top=rect.bottom+10;}
 top=Math.max(12,Math.min(top,innerHeight-height-12));
 bubble.style.left=`${left}px`;bubble.style.top=`${top}px`;
}
function hideBubble(state:StateDraft){state.form.hidden=true;state.trigger.setAttribute('aria-expanded','false');if(state.trigger.disabled)state.owner.querySelector<HTMLInputElement>('[name=spend]')?.focus({preventScroll:true});else state.trigger.focus({preventScroll:true});}
function updateBubble(state:StateDraft){
 const preview=state.form.querySelector<HTMLElement>('[data-state-preview]')!;
 preview.replaceChildren();
 const before=document.createElement('span');before.textContent=`${label(state.original)} → ${state.target?label(state.target):'请选择更新状态'}`;
 const status=document.createElement('small');status.textContent=state.saved?'已保存':'未保存';preview.append(before,status);
 state.form.dataset.dirty=String(!state.saved&&!!(state.target||state.reason));
 state.form.classList.toggle('is-saved',state.saved);
 for(const field of fields(state.form))field.disabled=state.saved||state.busy;
 state.form.dataset.actualStatus=state.owner.dataset.actualStatus??'';
 state.form.dataset.effectiveOn=(state.owner.elements.namedItem('metricDate') as HTMLInputElement).value;
 state.form.dataset.serverNow=state.owner.closest<HTMLElement>('[data-promotion-pending-body]')?.dataset.serverNow??'';
 syncPromotionBudgetData(state.form,state.owner);
 syncPromotionBudgetChoice(state.form,state.saved||state.busy);
 const again=state.form.querySelector<HTMLButtonElement>('[data-state-again]');if(again){again.hidden=!(state.saved&&statusOptions(state.owner).length);again.disabled=state.busy;}const cancel=state.form.querySelector<HTMLButtonElement>('[data-state-cancel]');if(cancel)cancel.textContent=state.saved?'关闭':'取消';
 const button=state.form.querySelector<HTMLButtonElement>('[type=submit]')!;button.disabled=state.saved||state.busy;button.textContent=state.saved?'已保存':state.busy?'正在保存…':'保存变更';
 const caption=state.trigger.querySelector<HTMLElement>('[data-state-caption]');if(caption)caption.textContent=state.saved?'修改':state.target||state.reason?'未保存':'修改';
 setUnsaved();
}
export async function openStateBubble(owner:HTMLFormElement){
 if(!await preparePromotionEditor('state'))return;
 const key=formKey(owner),trigger=owner.querySelector<HTMLButtonElement>('[data-toggle-day-state]')!;
 for(const state of stateDrafts.values())if(state.key!==key&&!state.form.hidden&&!await dismissStateBubble(state))return;
 let state=stateDrafts.get(key);
 if(state?.saved){state.form.remove();stateDrafts.delete(key);state=undefined;}
 if(state){state.owner=owner;state.trigger=trigger;if(!state.form.hidden){await dismissStateBubble(state);return;}state.form.hidden=false;trigger.setAttribute('aria-expanded',String(!state.form.hidden));if(!state.form.hidden){positionBubble(state);state.form.querySelector<HTMLSelectElement>('select')?.focus({preventScroll:true});}return;}
 const form=document.createElement('form');form.dataset.collaborationResource=`schedule:${owner.dataset.scheduleId}`;form.dataset.collaborationLabel=owner.dataset.collaborationLabel??'当日状态';form.className='business-form review-state-bubble review-day-state-bubble';form.dataset.dayStateForm=key;form.setAttribute('aria-label','修改当日状态');
 const header=document.createElement('header'),heading=document.createElement('strong'),close=document.createElement('button');heading.textContent='修改当日状态';close.type='button';close.className='review-state-close';close.setAttribute('aria-label','关闭状态气泡');close.textContent='×';header.append(heading,close);
 const body=document.createElement('div');body.className='review-bubble-body';
 const original=owner.dataset.actualStatus!,before=document.createElement('div');before.className='review-state-before';const beforeCaption=document.createElement('span'),beforeValue=document.createElement('strong');beforeCaption.textContent='原状态';beforeValue.textContent=label(original);before.append(beforeCaption,beforeValue);
 const targetLabel=document.createElement('label');targetLabel.textContent='实际状态';const select=document.createElement('select');select.name='targetStatus';select.required=true;select.setAttribute('aria-label','实际状态');select.add(new Option('请选择更新状态',''));for(const option of statusOptions(owner))select.add(new Option(option.label,option.value));targetLabel.append(select);
 const reasonLabel=document.createElement('label');reasonLabel.textContent='跟进原因';const reason=document.createElement('textarea');reason.name='reason';reason.required=true;reason.maxLength=2000;reason.rows=2;reason.setAttribute('aria-label','跟进原因');reasonLabel.append(reason);
 const preview=document.createElement('div');preview.className='review-state-preview';preview.dataset.statePreview='';
 const pair=document.createElement('div');pair.className='promotion-budget-pair';pair.append(targetLabel);const choice=clonePromotionBudgetChoice(owner);if(choice)pair.append(choice);
 const message=document.createElement('p');message.dataset.stateMessage='';message.setAttribute('role','status');body.append(before,pair,reasonLabel,preview,message);
 const footer=document.createElement('footer'),cancel=document.createElement('button'),submit=document.createElement('button');cancel.type='button';cancel.dataset.stateCancel='';cancel.className='business-action-secondary';cancel.textContent='取消';submit.type='submit';submit.className='business-action-primary';submit.textContent='保存变更';const again=document.createElement('button');again.type='button';again.className='business-action-secondary';again.dataset.stateAgain='';again.textContent='再次修改';again.hidden=true;footer.append(cancel,again,submit);form.append(header,body,footer);document.body.append(form);
 const current:StateDraft={key,form,owner,trigger,original,fingerprint:owner.dataset.fingerprint??'',target:'',reason:'',saved:false,busy:false,requestKey:randomRequestKey()};stateDrafts.set(key,current);
 again.addEventListener('click',()=>{const owner=current.owner;current.form.remove();stateDrafts.delete(key);openStateBubble(owner);});
 close.addEventListener('click',()=>void dismissStateBubble(current));
 cancel.addEventListener('click',()=>void dismissStateBubble(current));
 form.addEventListener('keydown',event=>{if(event.key==='Escape'&&!form.querySelector('[data-popover-panel]:popover-open')){event.preventDefault();event.stopPropagation();void dismissStateBubble(current);}});
 const changed=()=>{current.target=select.value;current.reason=reason.value;current.requestKey=randomRequestKey();message.textContent='';updateBubble(current);positionBubble(current);};form.addEventListener('input',changed);form.addEventListener('change',changed);
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(current.busy||current.saved||!form.reportValidity())return;
  const amounts=new FormData(form);
  const testBudget=amounts.get('testBudget')??undefined,totalBudget=amounts.get('totalBudget')??undefined;
  const write=beginWrite(form.querySelector<HTMLButtonElement>('[type=submit]')!);current.busy=true;updateBubble(current);message.textContent='';
  const payload={scheduleId:current.owner.dataset.scheduleId,reviewDate:form.dataset.effectiveOn,action:'status',targetStatus:current.target,reason:current.reason,testBudget,totalBudget,requestKey:current.requestKey,fingerprint:current.fingerprint,confirmImpact:false};
  const send=()=>fetch('/api/promotion-timeline',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  try{let response=await send(),result=await response.json();if(result.contextRequired){if(!await businessConfirm(result.message,{title:'确认当日安排',confirmLabel:'确认修改当天'})){message.textContent='';return;}Object.assign(payload,{confirmDayContext:true,contextFingerprint:result.contextFingerprint});response=await send();result=await response.json();}if(result.confirmationRequired&&await businessConfirm(promotionHistoryImpactMessage(result.impact),{title:'确认历史影响',confirmLabel:'确认更正'})){payload.confirmImpact=true;response=await send();result=await response.json();}
   if(!response.ok){message.textContent=result.message??'保存失败，输入已保留。';return;}
   write.saved();current.saved=true;message.textContent='变更已保存';form.dataset.dirty='false';updateBubble(current);
   // 仅采用本次成功写入返回的版本；后续 GET 不能替旧输入提升保存凭据。
   if(result.fingerprint&&!result.repeated)current.owner.dataset.fingerprint=result.fingerprint;
   // 指标草稿留在原节点；状态与合法的次日选项由新服务端片段同步。
   const owner=current.owner;
   await refreshPromotionSchedule(String(payload.scheduleId));current.owner=(owner.isConnected?owner:document.querySelector<HTMLFormElement>(`#daily-table [data-metric-form][data-pending-record="${CSS.escape(key)}"]`))??owner;
   current.trigger=current.owner.querySelector<HTMLButtonElement>('[data-toggle-day-state]')??trigger;current.trigger.setAttribute('aria-expanded','true');positionBubble(current);
  }catch{if(current.saved)readAgain(message,()=>refreshPromotionSchedule(String(payload.scheduleId)));else message.textContent=saveResultUnknownMessage;}finally{write.finish();current.busy=false;updateBubble(current);}
 });updateBubble(current);trigger.setAttribute('aria-expanded','true');positionBubble(current);select.focus({preventScroll:true});
}
async function dismissStateBubble(state:StateDraft){
 if(state.busy)return false;
 if(!state.saved&&(state.target||state.reason)&&!await businessConfirm('当日状态修改尚未保存，是否放弃？'))return false;
 if(!state.saved){state.target='';state.reason='';updateBubble(state);}hideBubble(state);state.form.remove();stateDrafts.delete(state.key);setUnsaved();return true;
}
registerPromotionEditor('state',async()=>{for(const state of stateDrafts.values())if(!state.form.hidden&&!await dismissStateBubble(state))return false;return true;});
window.addEventListener('keydown',event=>{if(event.key!=='Escape'||document.querySelector('dialog:modal,[data-popover-panel]:popover-open'))return;const state=[...stateDrafts.values()].find(state=>!state.form.hidden);if(!state)return;event.preventDefault();event.stopImmediatePropagation();void dismissStateBubble(state);},{capture:true});
window.addEventListener('resize',()=>{for(const state of stateDrafts.values())if(!state.form.hidden)positionBubble(state);});
window.addEventListener('scroll',()=>{for(const state of stateDrafts.values())if(!state.form.hidden)positionBubble(state);},true);
document.addEventListener('astro:before-swap',()=>{for(const state of stateDrafts.values())state.form.remove();stateDrafts.clear();});
function initialize(){
 const drafts=documents.get(document)??new Map<string,Draft>();documents.set(document,drafts);
 const refreshBatch=()=>{const button=document.querySelector<HTMLButtonElement>('[data-save-all]');if(!button)return;const forms=[...document.querySelectorAll<HTMLFormElement>('#daily-table [data-review-container="ready"] [data-metric-form]')],busy=forms.some(form=>drafts.get(formKey(form))?.busy);button.disabled=!forms.length||busy||forms.some(form=>drafts.get(formKey(form))?.success);button.textContent=`一键保存 (${forms.length})`;};
 const render=(form:HTMLFormElement,draft:Draft)=>{
  for(const field of fields(form))if(field.name in draft.values&&field.value!==draft.values[field.name])field.value=draft.values[field.name];
  const complete=metricNames.every(name=>draft.values[name]!==''&&draft.values[name]!=null&&Number.isFinite(Number(draft.values[name])));
  form.querySelector<HTMLOutputElement>('[data-open-cost]')!.textContent=complete?cost(Number(draft.values.spend),Number(draft.values.actualOpenCount)):'—';
  form.querySelector<HTMLOutputElement>('[data-lead-cost]')!.textContent=complete?cost(Number(draft.values.spend),Number(draft.values.actualLeadCount)):'—';
  const button=form.querySelector<HTMLButtonElement>('[type=submit]')!;button.disabled=draft.busy||!!draft.success||button.hasAttribute('data-lock-disabled');button.textContent=draft.success?'已完成':'完成复盘';button.toggleAttribute('data-success',!!draft.success);
  const output=form.querySelector<HTMLElement>('[data-form-message]')!;
  if(!output.querySelector('button'))output.textContent=draft.message;
  for(const field of fields(form))if(field.type!=='hidden')field.disabled=draft.busy||!!draft.success||field.hasAttribute('data-lock-disabled');for(const trigger of form.querySelectorAll<HTMLButtonElement>('[data-note-id-trigger]'))trigger.disabled=draft.busy||trigger.hasAttribute('data-lock-disabled');const stateTrigger=form.querySelector<HTMLButtonElement>('[data-toggle-day-state]');if(stateTrigger)stateTrigger.disabled=draft.busy||stateTrigger.hasAttribute('data-lock-disabled')||!statusOptions(form).length;
  syncPromotionBudgetChoice(form,draft.busy);
  const note=draft.values.platformNoteId??'',stored=!!form.dataset.noteId;
  const reference=form.querySelector<HTMLElement>('[data-reference-note-id]');if(reference)reference.textContent=note||'未填写';
  const copy=form.querySelector<HTMLButtonElement>('[data-copy-note-id]');if(copy)copy.hidden=!note;
  const edit=form.querySelector<HTMLButtonElement>('[data-note-id-trigger]');if(edit)edit.textContent=note?'修改':'补填 ID';
  const status=form.querySelector<HTMLElement>('[data-reference-note-status]');if(status)status.textContent=note&&!stored?'待保存':'';
  form.dataset.juguangSaving=String(draft.busy);form.dispatchEvent(new CustomEvent('business:juguang-render'));
  form.dataset.dirty=String(draft.dirty);
 };
 const sync=(draft:Draft)=>{for(const form of draft.views){if(!form.isConnected){draft.views.delete(form);continue;}render(form,draft);}};
 const bind=(form:HTMLFormElement)=>{
  if(form.dataset.dailyReady)return;form.dataset.dailyReady='true';
  const key=formKey(form);let draft=drafts.get(key);
  if(!draft){draft={values:values(form),dirty:form.dataset.dirty==='true',busy:false,message:'',requestKey:randomRequestKey(),views:new Set()};drafts.set(key,draft);}else{
   for(const field of form.querySelectorAll<HTMLInputElement>('input[type=hidden][name]'))if(field.name!=='platformNoteId'||field.value||!draft.values.platformNoteId)draft.values[field.name]=field.value;
   const decision=form.querySelector<HTMLSelectElement>('[data-review-decision]');if(decision&&!Array.from(decision.options).some(option=>option.value===draft!.values.reviewDecision))draft.values.reviewDecision='';
  }
  const state=draft;state.views.add(form);render(form,state);
  form.querySelector<HTMLButtonElement>('[data-note-id-trigger]')?.addEventListener('click',()=>openNoteId(form));
  form.addEventListener('business:note-id-draft',event=>{const {versionId,value}=(event as CustomEvent).detail;for(const d of drafts.values())if([...d.views].some(v=>v.dataset.versionId===versionId&&!v.dataset.noteId)){d.values.platformNoteId=value;d.dirty=true;d.message='';sync(d);}setUnsaved();});
  form.querySelector<HTMLButtonElement>('[data-toggle-day-state]')?.addEventListener('click',()=>openStateBubble(form));
  const changed=()=>{
   const next=values(form);
   if(next.reviewDecision!==state.values.reviewDecision)next.testBudget=next.totalBudget='';
   state.values=next;state.dirty=true;state.message='';document.documentElement.dataset.unsaved='true';sync(state);};
  form.addEventListener('input',changed);form.addEventListener('change',changed);
  form.addEventListener('business:juguang-preview',event=>{for(const name of (event as CustomEvent).detail.fields)state.values[name]=(form.elements.namedItem(name) as HTMLInputElement).value;sync(state);});
  form.addEventListener('business:metric-context-updated',()=>{
   const previousStatus=state.values.actualStatusSnapshot,previousDecision=state.values.reviewDecision;
   if(!state.dirty&&metricNames.every(name=>state.values[name]===''))for(const name of metricNames)state.values[name]=(form.elements.namedItem(name) as HTMLInputElement).value;
   for(const field of form.querySelectorAll<HTMLInputElement>('input[type=hidden][name]'))if(field.name!=='platformNoteId'||field.value||!state.values.platformNoteId)state.values[field.name]=field.value;
   const decision=form.querySelector<HTMLSelectElement>('[data-review-decision]');
   if(decision){const wanted=['test_discarded','formal_discarded','ended'].includes(previousStatus)?state.decisionBeforeTerminal??'':previousDecision;state.values.reviewDecision=Array.from(decision.options).some(option=>option.value===wanted)?wanted:form.dataset.actualStatus==='test_pending'?'wait_continue':'';if(!state.values.reviewDecision&&previousDecision)state.message='当日状态已更新，请重新选择次日安排。';}
   else {if(!['test_discarded','formal_discarded','ended'].includes(previousStatus))state.decisionBeforeTerminal=previousDecision;state.values.reviewDecision=(form.elements.namedItem('reviewDecision') as HTMLInputElement).value;}
   sync(state);
  });
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(state.busy||state.success||!guardInitialArrangementSubmission()||!await guardMeetingDecisionSubmission([form]))return;
   const pending=stateDrafts.get(key);if(pending&&!pending.saved&&(pending.target||pending.reason)){state.message='请先保存或取消当日状态变更。';sync(state);pending.form.hidden=false;positionBubble(pending);return;}
   const note=form.querySelector<HTMLInputElement>('[data-note-id-required]');
   if(note&&!/^[0-9a-fA-F]{24}$/.test(note.value.trim())){
    state.message='请先补填笔记 ID，数值已保留。';sync(state);openNoteId(form);return;
   }
   if(!form.reportValidity())return;
   const submitted=promotionBudgetSubmission(form,state.values);
   const write=beginWrite(form.querySelector<HTMLButtonElement>('[type=submit]')!);
   state.busy=true;state.message='';sync(state);
   try{
    const data=new FormData();for(const [name,value]of Object.entries(submitted))data.set(name,value);data.set('requestKey',state.requestKey);data.set('fingerprint',form.dataset.fingerprint??'');
    const response=await fetch('/api/promotion-daily',{method:'POST',body:data,headers:{Accept:'application/json'}});
    const result=await response.json();if(!response.ok){state.message=result.message??'保存失败，请重试。';return;}
    write.saved('已完成');state.dirty=false;state.success=true;state.message='复盘已完成';sync(state);
    // 成功态短暂留在操作位置，随后只合并相关活动的队列。
    await new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion:reduce)').matches?0:320));
    try{await refreshPromotionSchedule(form.dataset.scheduleId!);}catch{
      document.dispatchEvent(new Event('business:workflow-updated'));
      state.message='已保存，列表更新失败。';
      sync(state);
      readAgain(form.querySelector<HTMLElement>('[data-form-message]')!,async()=>{
       await refreshPromotionSchedule(form.dataset.scheduleId!);
       drafts.delete(key);pending?.form.remove();stateDrafts.delete(key);setUnsaved();refreshBatch();
      });
      return;
    }
    drafts.delete(key);pending?.form.remove();stateDrafts.delete(key);
    setUnsaved();
   }catch{state.message=saveResultUnknownMessage;}finally{write.finish();state.busy=false;sync(state);refreshBatch();}
  });
 };
 document.querySelectorAll<HTMLFormElement>('[data-metric-form]').forEach(bind);

 const batch=document.querySelector<HTMLButtonElement>('[data-save-all]');
 if(batch&&!batch.dataset.batchReady){batch.dataset.batchReady='true';batch.addEventListener('click',async()=>{
  const forms=[...document.querySelectorAll<HTMLFormElement>('#daily-table [data-review-container="ready"] [data-metric-form]')];
  if(!forms.length||forms.some(form=>drafts.get(formKey(form))?.busy||drafts.get(formKey(form))?.success))return;
  let invalid=false;
  if(!guardInitialArrangementSubmission()||!await guardMeetingDecisionSubmission(forms))return;
  for(const form of forms){const draft=drafts.get(formKey(form))!;const state=stateDrafts.get(formKey(form));
   if(state&&!state.saved&&(state.target||state.reason)){draft.message='请先保存或取消当日状态变更。';sync(draft);if(!invalid){state.form.hidden=false;positionBubble(state);}invalid=true;continue;}
   const note=draft.values.platformNoteId??'';
   if(!/^[0-9a-f]{24}$/i.test(note.trim())){draft.message='请补填笔记 ID。';sync(draft);if(!invalid){form.scrollIntoView({block:'nearest'});openNoteId(form);}invalid=true;continue;}
   const budget=form.querySelector<HTMLInputElement>('[data-daily-budget] input:enabled:required');
   if(budget&&!budget.validity.valid){
    if(!invalid)openDailyBudget(form,batch);
    invalid=true;
    continue;
   }
   if(!form.checkValidity()){draft.message='请完整填写本行指标和次日安排。';sync(draft);if(!invalid){form.scrollIntoView({block:'nearest'});form.reportValidity();}invalid=true;}
  }
  if(invalid)return;
  const rows=forms.map(form=>({...promotionBudgetSubmission(form,drafts.get(formKey(form))!.values),requestKey:drafts.get(formKey(form))!.requestKey,fingerprint:form.dataset.fingerprint}));
  const refreshSavedRows=async()=>{
    const host=document.querySelector<HTMLElement>('[data-promotion-pending-body]')!;
    const fresh=await readBusiness(host,async task=>{const res=await fetch(location.href,{cache:'no-store',signal:task.signal});if(!res.ok)throw new Error('列表更新失败');return new DOMParser().parseFromString(await res.text(),'text/html');});
    if(!fresh)throw new Error('读取已中断');
    for(const id of new Set(forms.map(form=>form.dataset.scheduleId!)))await refreshPromotionSchedule(id,fresh);
    for(const form of forms){const key=formKey(form);drafts.delete(key);stateDrafts.get(key)?.form.remove();stateDrafts.delete(key);}
    setUnsaved();refreshBatch();
   };
   const write=beginWrite(batch,'保存',forms.length);
   batch.disabled=true;for(const form of forms){const draft=drafts.get(formKey(form))!;draft.busy=true;draft.message='';sync(draft);}
  let saved=false;
  try{const response=await fetch('/api/promotion-daily/batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rows})});const result=await response.json();
   if(!response.ok){for(const form of forms){const draft=drafts.get(formKey(form))!;draft.message=result.key&&result.key!==formKey(form)?'整批未保存，输入已保留。':result.message??'整批未保存，输入已保留。';sync(draft);}const invalid=forms.find(form=>formKey(form)===result.key)??forms[0];invalid.scrollIntoView({block:'nearest'});if(String(result.message).includes('ID'))openNoteId(invalid,result.message);else invalid.querySelector<HTMLInputElement>('[name=spend]')?.focus({preventScroll:true});return;}
   saved=true;for(const form of forms){const draft=drafts.get(formKey(form))!;draft.dirty=false;draft.success=true;draft.message='复盘已完成';sync(draft);}
   write.saved();
   await new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion:reduce)').matches?0:320));
   await refreshSavedRows();
  }catch{
   if(saved){
    document.dispatchEvent(new Event('business:workflow-updated'));
    const current=forms.find(form=>form.isConnected);
    if(current)readAgain(current.querySelector<HTMLElement>('[data-form-message]')!,refreshSavedRows);
   }else for(const form of forms){const draft=drafts.get(formKey(form));if(draft){draft.message=saveResultUnknownMessage;sync(draft);}}
  }
  finally{write.finish();for(const form of forms){const draft=drafts.get(formKey(form));if(draft){draft.busy=false;sync(draft);}}refreshBatch();}
 });}
 refreshBatch();

 for(const form of document.querySelectorAll<HTMLFormElement>('[data-metric-form]:not([data-reclaim-ready])')){
  form.dataset.reclaimReady='true';
  form.addEventListener('business:edit-reclaimed',event=>(event as CustomEvent).detail.waitUntil((async()=>{
   if(form.dataset.dirty==='true')return;
   await refreshPromotionSchedule(form.dataset.scheduleId!);
  })()));
 }
 // 内容列依据实际字体测量，同时限制最大宽度，所有行使用相同锚点。
 const host=document.querySelector<HTMLElement>('[data-promotion-pending-body]');
 const measureNames=()=>{if(host?.isConnected){const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(ctx){let width=112;for(const name of host.querySelectorAll<HTMLElement>('.review-entry-identity strong')){ctx.font=getComputedStyle(name).font;width=Math.max(width,Math.ceil(ctx.measureText(name.textContent??'').width)+16);}host.style.setProperty('--review-name-width',`${Math.min(176,Math.max(112,host.clientWidth-1112),width)}px`);}}};measureNames();void document.fonts.ready.then(measureNames);if(host&&!host.dataset.nameMeasureReady){host.dataset.nameMeasureReady='true';const observer=new ResizeObserver(measureNames);observer.observe(host);document.addEventListener('astro:before-swap',()=>observer.disconnect(),{once:true});}
 document.querySelectorAll<HTMLFormElement>('[data-history-mode-form]:not([data-ready])').forEach(form=>{form.dataset.ready='true';form.addEventListener('change',()=>form.requestSubmit());});
}

document.addEventListener('astro:page-load',initialize);
document.addEventListener('business:promotion-fragment-updated',initialize);

// 真正离开视图时清理草稿；局部刷新与详情选择不会触发页面交换。
document.addEventListener('astro:before-swap',()=>documents.delete(document));

function focusRequestedReview(){const id=new URL(location.href).searchParams.get('focus');if(!id)return;const row=document.querySelector<HTMLElement>(`#daily-table [data-schedule-id="${CSS.escape(id)}"]`);if(row){row.scrollIntoView({block:'center'});row.querySelector<HTMLInputElement>('input:not([type=hidden]):not(:disabled)')?.focus({preventScroll:true});}}
document.addEventListener('astro:page-load',focusRequestedReview);focusRequestedReview();
