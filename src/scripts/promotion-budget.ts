import { beginWrite } from './business-write';
import type {PromotionBudget} from '../db/promotion-budget';
import {promotionDecisionBudget,promotionBudgetStartsOn} from '../db/promotion-budget-rules';
import {nextDateKey,previousDateKey,shanghaiDateKey} from '../db/promotion-rules.mjs';
import {meetingNextDecision} from '../db/meeting-decision-rules.mjs';
import {businessConfirm} from './business-dialog';
import {saveResultUnknownMessage} from '../db/business-messages';

const showMoney=(fen:number)=>'¥'+(fen/100).toLocaleString('zh-CN',{minimumFractionDigits:2});

export function syncPromotionBudgetChoice(form:HTMLFormElement, locked=false) {
  const panel=form.querySelector<HTMLElement>('[data-promotion-budget-choice]');
  if (!panel) return;
  const value=(name:string)=>(form.elements.namedItem(name) as HTMLInputElement|null)?.value;
  const metricDate=value('metricDate'),day=metricDate??value('reviewDate');
  const action=value('action');
  const next=metricDate?value('reviewDecision'):value('nextDecision');
  const timelineDecision=action==='start_testing'||action==='start_scaling'?action:next;
  const meeting=form.hasAttribute('data-meeting-change-form');
  const dayState=form.hasAttribute('data-day-state-form');
  const correction=meeting||dayState;
  const waitRange=form.hasAttribute('data-wait-range-form');
  const rowStatus=form.closest<HTMLElement>('[data-timeline-row]')?.dataset.promotionStatus;
  const currentStatus=correction||waitRange?form.dataset.actualStatus:value('actualStatusSnapshot')??
    (action==='next'&&next==='scaling_continue'?'scaling_paused':rowStatus);
  const target=value('targetStatus');
  let decision=timelineDecision;
  if(meeting) decision=currentStatus&&target&&target!==form.dataset.expectedTarget?meetingNextDecision(currentStatus,target)??undefined:undefined;
  if(dayState) decision=target===currentStatus?undefined:target==='testing'?'start_testing':target==='scaling'?'start_scaling':undefined;
  const nextDay=!!metricDate||action==='next'||action==='plan';
  const effectiveOn=waitRange?value('nextEffectiveOn'):correction?form.dataset.effectiveOn:day&&nextDay?nextDateKey(day):day;
  const now=form.dataset.serverNow??form.closest<HTMLElement>('[data-promotion-pending-body]')?.dataset.serverNow;
  const today=shanghaiDateKey(now?new Date(now):new Date());
  const firstEditableDay=dayState?previousDateKey(today):today;
  const active=form.dataset.pendingDue!=='false'&&form.dataset.editing!=='false'&&!!effectiveOn&&
    (!(metricDate||correction||waitRange)||effectiveOn>=firstEditableDay)&&(!dayState||effectiveOn>=promotionBudgetStartsOn);
  const transition=active?promotionDecisionBudget(decision,currentStatus):null;
  const starting=transition?.startsStage===true&&!!effectiveOn&&effectiveOn>=promotionBudgetStartsOn;
  const entries:Record<string,number>=JSON.parse(panel.dataset.budgetEntries??'{}');
  const stored=starting?entries[transition.stage+':'+effectiveOn]:undefined;
  const testing=starting&&transition.stage==='testing';
  const scaling=starting&&transition.stage==='scaling';
  const showTesting=testing&&stored===undefined;
  const showTotal=scaling&&stored===undefined;
  for (const [name,selector,show] of [
    ['testBudget','[data-budget-testing]',showTesting],['totalBudget','[data-budget-total]',showTotal],
  ] as const) {
    const field=panel.querySelector<HTMLElement>(selector)!;
    const input=field.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
    input.disabled=!show||locked||input.hasAttribute('data-lock-disabled');
    input.required=show;
    field.hidden=!show;
  }
  panel.querySelector<HTMLElement>('.promotion-budget-inputs')!.hidden=!showTesting&&!showTotal;
  const savedTest=panel.querySelector<HTMLElement>('[data-budget-saved-test]')!;
  const savedTotal=panel.querySelector<HTMLElement>('[data-budget-saved-total]')!;
  savedTest.hidden=!testing||stored===undefined;
  savedTotal.hidden=!scaling||stored===undefined;
  savedTest.querySelector('[data-budget-saved-test-value]')!.textContent=savedTest.hidden?'':'测试预算 '+showMoney(stored!);
  savedTotal.querySelector('[data-budget-current-facts]')!.textContent=savedTotal.hidden?'':'整帖预算 '+showMoney(stored!);
  const current=panel.querySelector<HTMLElement>('[data-budget-current]')!;
  current.hidden=savedTest.hidden&&savedTotal.hidden;
  panel.hidden=!showTesting&&!showTotal&&current.hidden;
}

export function promotionBudgetSubmission(form:HTMLFormElement, values:Record<string,string>) {
  const result={...values};
  for (const name of ['testBudget','totalBudget']) {
    const input=form.elements.namedItem(name) as HTMLInputElement|null;
    if (!input||input.disabled) delete result[name];
  }
  return result;
}

function budgetChoice(scope:ParentNode) {
  return scope.querySelector<HTMLElement>('[data-promotion-budget-choice]')??
    scope.querySelector<HTMLTemplateElement>('[data-promotion-budget-template]')?.content.querySelector<HTMLElement>('[data-promotion-budget-choice]');
}

export function clonePromotionBudgetChoice(source:HTMLFormElement) {
  const choice=budgetChoice(source)?.cloneNode(true) as HTMLElement|undefined;
  if(!choice)return;
  const suffix=crypto.randomUUID();
  for(const node of choice.querySelectorAll<HTMLElement>('[id]')){
    const previousId=node.id;
    node.id=previousId+'-'+suffix;
    choice.querySelectorAll<HTMLElement>(`[for="${CSS.escape(previousId)}"],[aria-describedby="${CSS.escape(previousId)}"]`).forEach(element=>{
      if(element.hasAttribute('for'))element.setAttribute('for',node.id);
      if(element.hasAttribute('aria-describedby'))element.setAttribute('aria-describedby',node.id);
    });
  }
  choice.querySelectorAll<HTMLInputElement>('input').forEach(input=>{input.value='';});
  choice.querySelectorAll('[data-popover-trigger]').forEach(trigger=>trigger.setAttribute('aria-expanded','false'));
  choice.hidden=true;
  return choice;
}

export function syncPromotionBudgetData(form:HTMLFormElement, source:ParentNode) {
  const current=budgetChoice(form),fresh=budgetChoice(source);
  if (!current||!fresh) return false;
  if(current.dataset.budgetEntries===fresh.dataset.budgetEntries)return false;
  current.dataset.budgetEntries=fresh.dataset.budgetEntries??'{}';
  return true;
}

function initializeBudgetEditors() {
  document.querySelectorAll<HTMLFormElement>('[data-promotion-budget-form]:not([data-budget-ready])').forEach(form=>{
    form.dataset.budgetReady='true';
    const output=form.querySelector('output')!;
    const action=(form.elements.namedItem('action') as HTMLInputElement).value;
    let complete=false;
    form.addEventListener('input',()=>{
      form.dataset.dirty='true';
      document.documentElement.dataset.unsaved='true';
      const inspector=form.closest<HTMLElement>('[data-inspector]');
      if (inspector) inspector.dataset.dirty='true';
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if (form.dataset.saving || !form.reportValidity()) return;
      if (action==='adjust'&&!await businessConfirm('此更正会更新当前阶段适用的预算。',{title:'确认投放预算',confirmLabel:'确认额度'})) return;
      const submit=form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      const payload={...Object.fromEntries(new FormData(form)),scheduleId:form.dataset.schedule,revision:Number(form.dataset.revision)};
      form.dataset.saving='true';
      const write=beginWrite(submit,'确认');
      submit.disabled=true;
      try {
        const response=await fetch('/api/promotion-budget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if (!response.ok) { output.textContent=result.message??'无法确认额度，请重试。'; return; }
        const budget:PromotionBudget=result.budget;
        form.dataset.revision=String(budget.revision);
        const panel=form.closest<HTMLElement>('[data-promotion-budget-panel]')!;
        panel.querySelectorAll<HTMLElement>('[data-budget-value]').forEach(node=>{
          const key=node.dataset.budgetValue as keyof PromotionBudget;
          const value=budget[key]??(key==='totalPlanFen'?budget.referencePlanFen:key==='totalCapFen'?budget.referenceTotalFen:null);
          node.textContent=typeof value==='number'?showMoney(value):'—';
          const item=node.closest('div')!;
          if(key!=='roundSpentFen')item.hidden=typeof value!=='number';
        });
        panel.querySelector<HTMLElement>('[data-budget-limit]')!.hidden=![budget.testRemainingFen,budget.totalRemainingFen].some(value=>value!==null&&value<=0);
        for (const [name,key] of [['testBudget','testPlanFen'],['totalBudget','totalPlanFen']] as const) {
          const control=form.elements.namedItem(name) as HTMLInputElement|null;
          if (!control) continue;
          control.value=budget[key]===null?'':(budget[key]/100).toFixed(2);
          if (action==='set_missing'&&budget[key]!==null) {
            control.disabled=true;
            control.closest<HTMLElement>('[data-budget-setup-field]')!.hidden=true;
          }
        }
        const scope=panel.closest('[data-timeline-row]');
        scope?.querySelectorAll<HTMLElement>('[data-promotion-budget-choice]').forEach(choice=>{
          choice.dataset.budgetEntries=JSON.stringify(budget.entries);
          const owningForm=choice.closest('form');
          if (owningForm) syncPromotionBudgetChoice(owningForm);
        });
        for (const editor of panel.querySelectorAll<HTMLFormElement>('[data-promotion-budget-form]')) editor.dataset.revision=String(budget.revision);
        const reason=form.elements.namedItem('reason') as HTMLTextAreaElement|null;
        if (reason) reason.value='';
        delete form.dataset.dirty;
        const inspector=form.closest<HTMLElement>('[data-inspector]');
        if (inspector&&!inspector.querySelector('form[data-dirty=true]')) inspector.dataset.dirty='false';
        document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));
        complete=action==='set_missing';
        output.textContent=action==='reference'?'原约定已保存。':'预算已保存。';
      } catch { output.textContent=saveResultUnknownMessage; }
      finally { write.finish();delete form.dataset.saving;submit.disabled=complete; }
    });
  });
}
initializeBudgetEditors();
for(const event of ['astro:page-load','business:inspector-render','business:promotion-fragment-updated'])
  document.addEventListener(event,initializeBudgetEditors);
