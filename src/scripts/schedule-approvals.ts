import { beginWrite } from './business-write';
import {saveResultUnknownMessage} from '../db/business-messages';
import {getInspector} from './business-inspector';
const decisionLabels = {approved:'已通过',rejected:'已驳回',obsolete:'已失效'};
function setDecision(status:HTMLElement|null|undefined, state:keyof typeof decisionLabels){
 if(!status)return;
 status.dataset.approvalState=state;
 status.textContent=decisionLabels[state];
}
function initialize(){
 const pane=document.querySelector<HTMLElement>('[data-schedule-approval-inspector]');
 if(pane&&!pane.dataset.approvalReady){pane.dataset.approvalReady='true';const first=document.querySelector<HTMLElement>('[data-approval-item]');if(first&&!new URL(location.href).searchParams.has('request'))getInspector(pane).open(first.dataset.approvalItem!,first);}
}
document.addEventListener('submit',async event=>{
 const form=event.target as HTMLFormElement;if(!form.matches('[data-schedule-approval]'))return;
 event.preventDefault();const action=(event as SubmitEvent).submitter?.getAttribute('value');if(!action)return;
 const output=form.querySelector<HTMLOutputElement>('output')!;
 const input=form.elements.namedItem('reason') as HTMLTextAreaElement;
 const reason=input.value.trim();
 if(action==='reject'&&!reason){output.textContent='请填写驳回说明。';input.setAttribute('aria-invalid','true');input.focus();return;}
 input.removeAttribute('aria-invalid');
 const buttons=[...form.querySelectorAll<HTMLButtonElement>('button')];
 const write=beginWrite((event as SubmitEvent).submitter as HTMLButtonElement,action==='approve'?'通过':'驳回');
 buttons.forEach(button=>button.disabled=true);input.readOnly=true;output.textContent='';
 try{const legacy=form.dataset.scheduleApproval!.includes('/change-requests/');const response=await fetch(form.dataset.scheduleApproval!,{method:'PATCH',headers:legacy?{}:{'Content-Type':'application/json'},body:legacy?new URLSearchParams({action,reason}):JSON.stringify({action,reason})});const result=await response.json();
  if(!response.ok&&result.status!=='obsolete'){output.textContent=result.message??'审核失败，请刷新后核对。';return;}
  const state:keyof typeof decisionLabels = result.status==='obsolete'?'obsolete'
   : result.status==='approved'||result.status==='rejected'?result.status
   : action==='approve'?'approved':'rejected';
  output.textContent=state==='obsolete'&&result.message?`${decisionLabels[state]}：${result.message}`:decisionLabels[state];
  write.finish();
  form.querySelector('.business-action-group')?.setAttribute('hidden','');
  const pane=form.closest<HTMLElement>('[data-inspector]');if(pane)getInspector(pane).setClean();
  const note=input.closest<HTMLElement>('[data-approval-review-note]');if(note)note.hidden=true;
  setDecision(pane?.querySelector<HTMLElement>('[data-approval-detail-status]'),state);
  const key=CSS.escape(form.dataset.approvalKey??'');
  const template=document.querySelector<HTMLTemplateElement>(`template[data-inspector-template="${key}"]`);
  if(template){
   template.content.querySelector('form')?.replaceWith(form.cloneNode(true));
   template.content.querySelector('[data-approval-review-note]')?.setAttribute('hidden','');
   setDecision(template.content.querySelector<HTMLElement>('[data-approval-detail-status]'),state);
  }
  const item=document.querySelector<HTMLElement>(`[data-approval-item="${key}"]`);
  if(item){
   item.dataset.processed='true';
   setDecision(item.querySelector<HTMLElement>('[data-approval-item-status]'),state);
  }
  const queue=document.querySelector('[data-schedule-approval-queue]');
  if(queue){
   const remaining=String(queue.querySelectorAll('[data-approval-item]:not([data-processed])').length);
   document.querySelectorAll('[data-approval-queue-count],[data-approval-nav-count]').forEach(count=>{count.textContent=remaining;});
  }
  document.dispatchEvent(new CustomEvent('business:workflow-updated'));document.dispatchEvent(new CustomEvent('business:schedule-approval-decided',{detail:{id:form.dataset.scheduleId}}));
 }catch{output.textContent=saveResultUnknownMessage;}finally{write.finish();buttons.forEach(button=>button.disabled=false);input.readOnly=false;}
},true);
document.addEventListener('astro:page-load',initialize);
