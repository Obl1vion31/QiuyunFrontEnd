import {saveResultUnknownMessage,readableOperationError} from '../db/business-messages';
import {delayFields,delayMeta,type DelayDay} from './schedule-delay';
import {createRecordDisclosure} from './business-record-disclosure';
import {dailyDelayPeriods} from '../db/schedule-delay-periods';
import {createDailyDelayEditor,type DailyReasonDraft} from './daily-delay-editor';
import {businessConfirm} from './business-dialog';
import {appendBusinessHistory,historyViewState,mergeInspectorHistory} from './schedule-business-history';
import type {ScheduleBusinessEvent} from '../db/schedule-business-history';
import type {ScheduleExecutionEvent as ExecutionEntry} from '../db/schedule-history';
import {setPublicationNote,updatePublicationNote} from './publication-note-identity';
import type {PublicationNoteIdentity} from '../db/note-identity-rules';
import type {ScheduleHistoryGroups} from '../db/schedule-history';
import '../styles/schedule-history.css';
import type {PublicationMomentsConfirmation} from '../db/schema';
import './promotion-timeline';
import './schedule-approvals';
import {appendChangeDiff} from './business-change-diff';
import {mayOperate} from './business-permissions';
import { businessDateTime } from './business-date';
import { getInspector } from './business-inspector';
import { beginBusinessRead } from './business-read';
import { extractPublicationLink } from '../db/publication-link.mjs';
import { publicationLabels } from '../db/publication-rules.mjs';
import { isDelayed, delayResponsibilityLabels } from '../db/schedule-rules.mjs';
type Application = { id: string; status: string; originalPlannedPublishAt: string; requestedPublishAt: string; reason: string; requestedByLabel: string; decisionReason: string | null; decidedByLabel: string | null };
type Reservation={history:Array<{status:string;actorLabel:string;at:string;reason:string|null}>;id:string;scheduledPublishAt:string;status:string;planRevision:number;requestedByLabel:string;decidedByLabel:string|null;decisionReason:string|null};
type ChangeProposal={key:string;name:string;title:string;requestedBy:string;reason:string;endpoint:string;scheduleId:string|null;diff:Array<{label:string;before:string;after:string}>};
type Workflow = {noteIdentity:PublicationNoteIdentity;historyGroups:ScheduleHistoryGroups;historyEvents:ScheduleBusinessEvent[];delayLabel:string;changeProposals?:ChangeProposal[];registrationState:'pending'|'missing'|'registered';requiresPlanApproval:boolean;allowEmptyPublicationLink:boolean;publicationState:keyof typeof publicationLabels;publicationReservations:Reservation[];publicationHistory:Array<{revision:number;before:{actualPublishAt:string|null;publicationUrl:string|null;momentsConfirmation?:PublicationMomentsConfirmation};after:{actualPublishAt:string;publicationUrl:string|null;momentsConfirmation?:PublicationMomentsConfirmation};changedByLabel:string;reason:string|null;createdAt:string}>; schedule: { executionHistory?:ExecutionEntry[]; id: string; planRevision: number;publicationRevision:number;publicationUrl:string|null; delayThresholdHours:number; plannedPublishAt: string; actualPublishAt: string | null }; overdueDays: number; days: DelayDay[]; applications: Application[]; history: Array<{ revision: number; plannedPublishAt: string; newPlannedPublishAt: string; reason: string; changedByLabel: string }> };
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node;
};
const timeLabel = businessDateTime;
const hidden = (form: HTMLElement, name: string, value: string) => {
  const input = element('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input);
};
const textField = (form: HTMLElement, name: string, labelText: string, multiline = true) => {
  const label = element('label', labelText); const control = multiline ? element('textarea') : element('input');
  control.name = name; control.required = true; control.maxLength = 500; label.append(control); form.append(label); return control;
};
async function getWorkflow(id: string, signal?: AbortSignal) {
  const response = await fetch(`/api/operations-content/${id}/workflow`, { cache: 'no-store', signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || '读取失败，请重试。');
  return result as Workflow;
}
function bindForm(form: HTMLFormElement, endpoint: string, onSaved: () => void, method = 'POST') {
  const output = element('output'); output.setAttribute('role', 'alert'); form.append(output);
  form.addEventListener('input', () => { form.dataset.dirty = 'true'; document.documentElement.dataset.unsaved = 'true'; });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!; button.disabled = true; form.inert=true; output.textContent = '正在保存…';
    try {
      const response = await fetch(endpoint, { method, body: new FormData(form), headers: { Accept: 'application/json' } });
      const result = await response.json();
      if (!response.ok) {
        const messages: string[] = [];
        for (const [name, errors] of Object.entries(result.fields ?? {})) {
          const control = form.elements.namedItem(name);
          if (control instanceof HTMLElement) control.setAttribute('aria-invalid','true');
          messages.push(...(errors as string[]));
        }
        output.textContent = messages.join('；') || result.message || '保存失败。'; return;
      }
      form.dataset.dirty = 'false';
      const pane=form.closest<HTMLElement>('[data-inspector]');
      const otherDrafts=pane?.querySelector('form[data-dirty=true]');
      if(pane&&otherDrafts){pane.dataset.dirty='true';document.documentElement.dataset.unsaved='true';}
      else if(pane)getInspector(pane).setClean(); else document.documentElement.dataset.unsaved = 'false';
      if(response.status===202){
        if(otherDrafts){output.textContent=result.message??'已提交管理员审核。';document.dispatchEvent(new Event('business:workflow-updated'));}
        else if(pane?.hasAttribute('data-inspector-contained'))document.dispatchEvent(new CustomEvent('business:schedule-execution-saved',{detail:{id:pane.dataset.selectedId,pending:true}}));
        else location.reload();
        return;
      }
      document.dispatchEvent(new Event('business:workflow-updated')); onSaved();
      if(pane?.hasAttribute('data-inspector-contained')&&otherDrafts)document.dispatchEvent(new CustomEvent('business:schedule-execution-saved',{detail:{id:pane.dataset.selectedId,preserveInputs:true}}));
    } catch { output.textContent = saveResultUnknownMessage; }
    finally { button.disabled = false; form.inert=false; }
  });
}
function submitButton(form: HTMLElement, text: string) { const button = element('button', text); button.type = 'submit'; button.className = 'business-action-primary'; form.append(button); }
let lifecycle: AbortController | undefined;
function initialize() {
  lifecycle?.abort(); lifecycle = new AbortController(); const signal = lifecycle.signal;
  const panel = document.querySelector<HTMLElement>('[data-schedule-workflow]');
  const publication = document.querySelector<HTMLFormElement>('#publication-form');
  if (!panel || !publication) return;
  let stopLoading=()=>{};let stopPublicationRead=()=>{};
  let panelToken = 0; let publicationId = ''; let publicationToken = 0;
  const isAdmin = document.querySelector<HTMLElement>('[data-user-role]')?.dataset.userRole === 'admin';
  const reload = () => {if(panel?.closest('[data-inspector-contained]'))document.dispatchEvent(new CustomEvent('business:schedule-execution-saved',{detail:{id:panel.dataset.scheduleId}}));else{document.documentElement.dataset.unsaved='false';location.reload();}};
  type ReasonDraft = DailyReasonDraft;
  let stopDelayEditor=()=>{};
  document.addEventListener('business:schedule-approval-decided',event=>{const id=(event as CustomEvent).detail?.id;if(id&&panel?.dataset.scheduleId===id)void showPanel(id);},{signal});
  async function showPanel(id: string, priorDrafts?:Map<string,ReasonDraft>) {
    const token = ++panelToken;
    const historyHost = document.querySelector<HTMLElement>('[data-schedule-workflow-history]')!;
    const switched = panel!.dataset.loadedScheduleId !== id;
    const historyState=switched?undefined:historyViewState(historyHost);
    const delayHost=document.querySelector<HTMLElement>('[data-schedule-delay]')!;
    const delayOpen=switched?false:delayHost.querySelector<HTMLDetailsElement>('[data-schedule-delay-fold]')?.open??false;
    const delayExpanded=new Set(switched?[]:[...delayHost.querySelectorAll<HTMLDetailsElement>('details[data-delay-key][open]')].map(d=>d.dataset.delayKey!));
    const retained = priorDrafts ?? new Map<string,ReasonDraft>();
    if(panel!.dataset.scheduleId===id)for(const form of delayHost.querySelectorAll<HTMLFormElement>('form[data-dirty=true]')){
      const raw=form.querySelector<HTMLInputElement>('[name=dailyReasons]')?.value;
      if(raw)for(const value of JSON.parse(raw) as DailyReasonDraft[])retained.set(value.planRevision+':'+value.dayNumber,value);
    }
    stopDelayEditor();
    panel!.dataset.scheduleId = id; panel!.dataset.ready = 'false'; panel!.hidden = true;
    stopLoading();
    historyHost.replaceChildren(element('h3','业务历史'));historyHost.hidden=false;
    panel!.replaceChildren();delayHost.replaceChildren();delayHost.hidden=true;
    const pane=panel!.closest<HTMLElement>('[data-inspector]')!;
    const read=beginBusinessRead(historyHost,{signal,label:'正在读取历史记录…',isCurrent:()=>token===panelToken&&pane.dataset.selectedId===id});
    historyHost.setAttribute('aria-busy','true');
    const cleanup=read.finish;stopLoading=read.cancel;
    if(retained.size)panel!.dispatchEvent(new Event('input',{bubbles:true}));
    try {
      const [workflow,timelineResponse] = await Promise.all([getWorkflow(id,read.signal),fetch(`/api/operations-content/${id}/promotion-timeline`,{cache:'no-store',signal:read.signal})]);
      const timelineHtml=timelineResponse.ok?await timelineResponse.text():'';
      if (!read.isCurrent()) return;
      historyHost.replaceChildren();
      const timelineHost=document.querySelector<HTMLElement>('[data-promotion-state-history]');
      const timelineDocument=new DOMParser().parseFromString(timelineHtml,'text/html');
      const promotionEvents=JSON.parse(timelineDocument.querySelector('[data-promotion-history]')?.textContent??'[]');
      if(timelineHost){
        timelineHost.replaceChildren();
        const timeline=timelineDocument.querySelector('.promotion-timeline');
        if(timeline?.querySelector('form')){timelineHost.append(element('h3','推广安排'),timeline);}
        timelineHost.hidden=!timelineHost.childElementCount;
        document.dispatchEvent(new CustomEvent('business:promotion-fragment-updated'));
      }
      panel!.replaceChildren();
      const resultLabel = workflow.schedule.actualPublishAt
        ? isDelayed(new Date(workflow.schedule.plannedPublishAt),new Date(workflow.schedule.actualPublishAt),workflow.schedule.delayThresholdHours) ? '延期发布' : '按时发布'
        : workflow.registrationState === 'missing' ? '尚未登记' : '待发布';
      document.dispatchEvent(new CustomEvent('business:publication-context',{detail:{...workflow,publicationLabel:publicationLabels[workflow.publicationState],completionLabel:resultLabel}}));
      const stateNode=document.querySelector<HTMLElement>('[data-inspector-completion]'); if(stateNode)stateNode.textContent=resultLabel;
      const completionRow=document.querySelector<HTMLElement>('[data-inspector-completion-row]');if(completionRow)completionRow.hidden=workflow.registrationState==='missing';
      const pending = workflow.days.filter(day => !day.saved && !day.archived);
      if(switched){const reference=document.querySelector<HTMLDetailsElement>('.inspector-reference');if(reference)reference.open=workflow.registrationState!=='missing'&&!pending.length;}
      if (workflow.registrationState === 'missing') {
        const warning=element('p','尚未登记');warning.className='workflow-registration-warning';warning.setAttribute('role','status');panel!.append(warning);
      }
      const delayLabel=document.querySelector<HTMLElement>('[data-inspector-delay-label]');if(delayLabel){delayLabel.textContent=workflow.delayLabel;delayLabel.hidden=!workflow.delayLabel;}
      const periods=dailyDelayPeriods(new Date(workflow.schedule.plannedPublishAt),new Date(workflow.schedule.actualPublishAt??Date.now()),new Date());
      const boundaries=workflow.days.filter(day=>day.saved&&!periods.some(period=>period.dayNumber===day.dayNumber));
      delayHost.hidden=!periods.length&&!boundaries.length;
      if(!delayHost.hidden){
        const fold=createRecordDisclosure('延期说明',periods.length,delayOpen);fold.dataset.scheduleDelayFold='';
        const body=element('div');body.className='delay-fold-body';fold.append(body);delayHost.append(fold);
        const summary=element('div');summary.className='daily-delay-intro';summary.append(element('small','每行一个延期时段'));body.append(summary);
        const readOnly=element('div');body.append(readOnly);
        const readEditor=createDailyDelayEditor(readOnly,periods,workflow.days,{planRevision:workflow.schedule.planRevision,readOnly:true});
        let editEditor:ReturnType<typeof createDailyDelayEditor>|undefined;
        stopDelayEditor=()=>{readEditor.destroy();editEditor?.destroy();};
        if(periods.length&&mayOperate('schedule.reason')){
          const edit=element('button',workflow.days.some(day=>!day.saved||day.saved.responsibility==='unknown')?'填写说明':'编辑说明');edit.type='button';edit.className='delay-edit';summary.append(edit);
          const form=element('form');form.className='workflow-form business-form';form.noValidate=true;form.hidden=true;
          const help=element('p','点选原因；按住上下拖动可连续选择多天，备注逐天填写。');help.className='daily-delay-help';form.append(help);
          const editorHost=element('div');form.append(editorHost);editEditor=createDailyDelayEditor(editorHost,periods,workflow.days,{planRevision:workflow.schedule.planRevision,drafts:retained});
          hidden(form,'dailyReasons','[]');const payload=form.querySelector<HTMLInputElement>('[name=dailyReasons]')!;
          const sync=()=>{payload.value=JSON.stringify(editEditor!.values());};form.addEventListener('input',sync);sync();
          form.addEventListener('submit',event=>{sync();if(!editEditor!.validate()){event.preventDefault();event.stopImmediatePropagation();}},{capture:true});
          const actions=element('div');actions.className='daily-delay-actions';const cancel=element('button','取消');cancel.type='button';cancel.className='business-action-secondary';actions.append(cancel);submitButton(actions,'保存说明');form.append(actions);
          bindForm(form,'/api/operations-content/'+id+'/delay-reasons',()=>showPanel(id));body.append(form);
          const setEditing=(active:boolean)=>{form.hidden=!active;readOnly.hidden=active;edit.hidden=active;};
          edit.addEventListener('click',()=>{setEditing(true);form.querySelector<HTMLInputElement>('input[type=radio]')?.focus({preventScroll:true});});
          cancel.addEventListener('click',async()=>{
            if(form.dataset.dirty==='true'&&!await businessConfirm('放弃本次延期说明修改？',{title:'放弃修改',confirmLabel:'放弃修改',cancelLabel:'继续编辑'}))return;
            form.dataset.dirty='false';const pane=panel!.closest<HTMLElement>('[data-inspector]')!;if(!pane.querySelector('form[data-dirty=true]'))getInspector(pane).setClean();void showPanel(id,new Map());
          });
          if(retained.size){form.dataset.dirty='true';setEditing(true);}
        }
        if(boundaries.length){const original=element('details');original.className='daily-delay-boundaries';original.append(element('summary','原始边界说明 ('+boundaries.length+')'));original.append(element('p','以下记录位于发布时刻的边界，保留原文，不另计一天。'));for(const day of boundaries){original.append(element('strong',businessDateTime(day.dueAt)),delayFields(day.saved!),delayMeta(day.saved!));}body.append(original);}
      }
      for(const request of workflow.changeProposals??[]){
        if(!request.key.startsWith('proposal:'))continue;
        const section=element('section');section.className='workflow-application';section.append(element('h4','待审核修改'),element('p',`${request.title} · ${request.requestedBy}`));
        if(request.reason)section.append(element('p',request.reason));
        appendChangeDiff(section,request.diff);
        if(isAdmin){const form=element('form');form.className='workflow-form business-form';form.dataset.scheduleApproval=request.endpoint;form.dataset.scheduleId=id;form.dataset.approvalKey=request.key;
          const label=element('label','审核说明');const reason=element('textarea');reason.name='reason';reason.maxLength=500;label.append(reason);form.append(label);const actions=element('div');actions.className='business-action-group';
          for(const [value,text] of [['approve','通过'],['reject','驳回']]){const button=element('button',text);button.type='submit';button.name='action';button.value=value;button.className=value==='approve'?'business-action-primary':'business-action-secondary';actions.append(button);}const output=element('output');output.setAttribute('role','alert');form.append(actions,output);section.append(form);
        }panel!.append(section);
      }
      const applicationLabels:Record<string,string>={pending:'待审批',approved:'已同意',rejected:'已驳回',obsolete:'已失效'};
      for(const application of [...workflow.applications].reverse()){
        const row=element('section');row.className='workflow-application';
        row.append(element('p',`${applicationLabels[application.status]} · ${application.requestedByLabel}`));
        appendChangeDiff(row,[{label:'应发时间',before:timeLabel(application.originalPlannedPublishAt),after:timeLabel(application.requestedPublishAt)}]);
        row.append(element('p',application.reason));
        if(application.decisionReason)row.append(element('small',`${application.decidedByLabel||'系统'}：${application.decisionReason}`));
        if(application.status==='pending'){
          if(isAdmin)for(const action of ['approve','reject']){
            const form=element('form');form.className='workflow-form business-form';hidden(form,'action',action);
            if(action==='reject')textField(form,'reason','驳回说明');submitButton(form,action==='approve'?'同意调整排期':'驳回申请');
            if(action==='reject')form.querySelector('button')!.className='business-action-secondary';
            bindForm(form,`/api/operations-content/${id}/change-requests/${application.id}`,reload,'PATCH');row.append(form);
          }
          panel!.append(row);
        }
      }
      appendBusinessHistory(historyHost,mergeInspectorHistory(workflow.historyEvents,promotionEvents),{state:historyState});
      if(panel!.childElementCount){panel!.prepend(element('h3','待处理'));panel!.hidden=false;}
      panel!.dataset.loadedScheduleId=id;panel!.dataset.ready='true';
      if(retained.size)(panel!.querySelector('form[data-dirty=true]')??delayHost.querySelector('form[data-dirty=true]'))?.dispatchEvent(new Event('input',{bubbles:true}));
    } catch(error){
      if(!read.isCurrent())return;
      const message=element('p',`业务历史读取失败。${readableOperationError(error,'请重试。')}`);message.className='schedule-history-status';message.setAttribute('role','alert');
      historyHost.replaceChildren(element('h3','业务历史'),message);
      const button=element('button','重新读取');button.type='button';button.className='business-action-secondary';button.addEventListener('click',()=>showPanel(id,retained));historyHost.append(button);
    } finally {if(token===panelToken)cleanup();}
  }
  const linkControl=publication.elements.namedItem('publicationUrl') as HTMLTextAreaElement;
  const preview=publication.querySelector<HTMLOutputElement>('[data-publication-link-preview]')!;
  const validateLink=()=>{
    const value=linkControl.value.trim();
    const result=extractPublicationLink(value);
    linkControl.setCustomValidity(value?result.error:'');
    const message=value?result.error:'';
    if(preview.textContent!==message)preview.textContent=message;
    preview.dataset.invalid=String(Boolean(value&&result.error));
    updatePublicationNote(publication!);
  };
  linkControl.addEventListener('input',validateLink,{signal});
  document.addEventListener('business:publication-opened',validateLink,{signal});
  let publicationWorkflow:Workflow|undefined;
  let publicationEditor:ReturnType<typeof createDailyDelayEditor>|undefined;
  let publicationDrafts=new Map<string,DailyReasonDraft>();
  let renderedActual='';
  const delayHost=publication.querySelector<HTMLElement>('[data-publication-delay]')!;
  const actualValue=()=>{const control=publication!.elements.namedItem('actualPublishAt') as HTMLInputElement;return control?.disabled?'':String(control?.value??'');};
  const renderPublicationDelay=(force=false)=>{
    if(!publicationWorkflow)return;
    const raw=actualValue();const actual=new Date(raw?raw+':00+08:00':publicationWorkflow.schedule.actualPublishAt??'');
    const periods=dailyDelayPeriods(new Date(publicationWorkflow.schedule.plannedPublishAt),actual,new Date());
    const key=raw+':'+periods.length;if(!force&&key===renderedActual&&publicationEditor)return;
    for(const value of publicationEditor?.values()??[])publicationDrafts.set(value.planRevision+':'+value.dayNumber,value);
    publicationEditor?.destroy();publicationEditor=undefined;renderedActual=key;delayHost.replaceChildren();
    delayHost.hidden=!periods.length;
    if(!periods.length)return;
    const intro=element('div');intro.className='daily-delay-intro';intro.append(element('h3','逐日延期说明'),element('span','共 '+periods.length+' 天'));delayHost.append(intro);
    const help=element('p','点选原因；按住上下拖动可连续选择多天，备注逐天填写。');help.className='daily-delay-help';delayHost.append(help);
    if(!mayOperate('schedule.reason')){const help=element('p','当前账号暂不能修改延期说明；缺少说明时，请联系管理员补充后再登记。');help.className='daily-delay-help';delayHost.append(help);}
    publicationEditor=createDailyDelayEditor(delayHost,periods,publicationWorkflow.days,{readOnly:!mayOperate('schedule.reason'),planRevision:publicationWorkflow.schedule.planRevision,drafts:publicationDrafts,required:!publicationWorkflow.schedule.actualPublishAt||actual.getTime()!==new Date(publicationWorkflow.schedule.actualPublishAt).getTime()});
  };
  const host = publication.querySelector<HTMLElement>('[data-publication-context]')!;
  const publicationMessage = publication.querySelector<HTMLElement>('[data-publication-message]')!;
  const retryPublication = publication.querySelector<HTMLButtonElement>('[data-publication-retry]')!;
  async function showPublication() {
    if (!publicationId) return;
    const token = ++publicationToken;
    publication!.dataset.publicationReady = 'false';
    retryPublication.hidden = true;
    stopPublicationRead();
    const read=beginBusinessRead(host,{label:'正在读取发布资料…',signal,isCurrent:()=>token===publicationToken});
    stopPublicationRead=read.cancel;
    try {
      const workflow = await getWorkflow(publicationId,read.signal);
      if (!read.isCurrent()) return;
      setPublicationNote(publication!,workflow.noteIdentity);
      const initialDelayLoad=!publicationWorkflow;publicationWorkflow=workflow;renderedActual='';renderPublicationDelay();
      if(initialDelayLoad){const fields=(publicationEditor?.values()??[]).flatMap(value=>['responsibility','reason'].map(name=>'delay:'+value.planRevision+':'+value.dayNumber+':'+name));publication!.dispatchEvent(new CustomEvent('business:form-rebase',{detail:{fields}}));}
      publication!.dataset.publicationReady = 'true';
      if (publicationMessage.textContent === '正在读取发布资料，请稍后保存。') publicationMessage.textContent = '';
    } catch (error) {
      if (!read.isCurrent()) return;
      publicationMessage.textContent = readableOperationError(error,'发布资料读取失败，请重试。');
      retryPublication.hidden = false;
    } finally {read.finish();}
  }
  retryPublication.addEventListener('click',()=>{
    publicationMessage.textContent = '';
    void showPublication();
  },{signal});
  document.addEventListener('business:inspector-selection',event=>{if(!(event as CustomEvent).detail.id){++panelToken;stopLoading();}},{signal});
  signal.addEventListener('abort',()=>{stopLoading();stopPublicationRead();stopDelayEditor();publicationEditor?.destroy();},{once:true});
  document.addEventListener('business:schedule-selected', event => showPanel((event as CustomEvent).detail.id), { signal });
  document.addEventListener('business:review-plan-history-updated',event=>{const id=(event as CustomEvent).detail.id;if(panel?.dataset.scheduleId===id)void showPanel(id);},{signal});
  document.addEventListener('business:schedule-panel-view',event=>{if((event as CustomEvent).detail.view!=='detail'){++panelToken;stopLoading();}if((event as CustomEvent).detail.view!=='publication'){++publicationToken;stopPublicationRead();}},{signal});
  document.addEventListener('business:schedule-detail-resumed',()=>{if(panel?.dataset.scheduleId&&panel.dataset.ready!=='true')void showPanel(panel.dataset.scheduleId);},{signal});
  document.addEventListener('business:publication-opened', event => {
    const priorFields=(publicationEditor?.values()??[]).flatMap(value=>['responsibility','reason'].map(name=>'delay:'+value.planRevision+':'+value.dayNumber+':'+name));
    publicationId = (event as CustomEvent).detail.id;publicationWorkflow=undefined;publicationEditor?.destroy();publicationEditor=undefined;publicationDrafts=new Map();renderedActual='';delayHost.replaceChildren();delayHost.hidden=true;
    publication!.dispatchEvent(new CustomEvent('business:form-rebase',{detail:{fields:priorFields}}));
    void showPublication();
  }, { signal });
  publication.addEventListener('input', event => {
    if(['linkScope','linkEffectiveOn'].includes((event.target as HTMLInputElement).name))updatePublicationNote(publication!);
    if(['actualPublishAt','actualPublishDate','actualPublishTime','correctTime'].includes((event.target as HTMLInputElement).name))queueMicrotask(renderPublicationDelay);
  }, { signal });
  document.addEventListener('business:publication-note-refresh',()=>{void showPublication();},{signal});
  publication.addEventListener('submit', event => {
    validateLink();
    renderPublicationDelay(true);
    if(publicationEditor&&!publicationEditor.validate()){event.preventDefault();event.stopImmediatePropagation();return;}
    const payload=publication!.querySelector<HTMLInputElement>('[name=dailyReasons]')!;
    payload.value=JSON.stringify((publicationEditor?.changedValues()??[]).filter(value=>value.responsibility&&value.reason));
    if (publication!.dataset.publicationReady !== 'true') {
      event.preventDefault(); event.stopImmediatePropagation();
      if (retryPublication.hidden) publicationMessage.textContent = '正在读取发布资料，请稍后保存。';
      else retryPublication.focus();
      return;
    }
    const moments=publication!.querySelector<HTMLElement>('[data-publication-moments]')!;
    const missing=[...moments.querySelectorAll<HTMLInputElement>('input')].find(control=>control.required&&!control.checked);
    if(missing){moments.querySelector<HTMLElement>('[data-publication-moments-error]')!.textContent='请确认朋友圈及对应需求均已发送。';missing.focus();event.preventDefault();event.stopImmediatePropagation();return;}
    if (!publication!.reportValidity()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  }, { capture: true, signal });
  const initialId = document.querySelector<HTMLElement>('#schedule-panel [data-inspector]')?.dataset.selectedId;
  if (initialId) showPanel(initialId);
}
document.addEventListener('astro:page-load', initialize);
