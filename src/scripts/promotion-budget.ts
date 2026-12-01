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
  const currentStatus=correction?form.dataset.actualStatus:value('actualStatusSnapshot');
  const target=value('targetStatus');
  let decision=timelineDecision;
  if(meeting) decision=currentStatus&&target&&target!==form.dataset.expectedTarget?meetingNextDecision(currentStatus,target)??undefined:undefined;
  if(dayState) decision=target===currentStatus?undefined:target==='testing'?'start_testing':target==='scaling'?'start_scaling':undefined;
  const nextDay=!!metricDate||action==='next'||action==='plan';
  const effectiveOn=correction?form.dataset.effectiveOn:day&&nextDay?nextDateKey(day):day;
  const now=form.dataset.serverNow??form.closest<HTMLElement>('[data-promotion-pending-body]')?.dataset.serverNow;
  const today=shanghaiDateKey(now?new Date(now):new Date());
  const firstEditableDay=dayState?previousDateKey(today):today;
  const active=form.dataset.pendingDue!=='false'&&form.dataset.editing!=='false'&&!!effectiveOn&&
    (!(metricDate||correction)||effectiveOn>=firstEditableDay)&&(!dayState||effectiveOn>=promotionBudgetStartsOn);
  const status=currentStatus??(!meeting&&decision==='scaling_continue'?'scaling_paused':undefined);
  const transition=active?promotionDecisionBudget(decision,status):null;
  const testing=transition?.stage==='testing'&&transition.canSetBudget;
  const scaling=transition?.stage==='scaling'&&transition.canSetBudget;
  const {testPlan,scaleCap,totalCap,totalRemainder}=panel.dataset;
  const showTesting=testing&&!testPlan&&!!effectiveOn&&effectiveOn>=promotionBudgetStartsOn;
  const showScaling=scaling&&!scaleCap;
  const testInput=panel.querySelector<HTMLInputElement>('input[name=testBudget]')!;
  const scaleInput=panel.querySelector<HTMLInputElement>('input[name=scaleBudget]')!;
  testInput.disabled=!showTesting||locked||testInput.hasAttribute('data-lock-disabled');
  testInput.required=showTesting;
  scaleInput.disabled=!showScaling||locked||scaleInput.hasAttribute('data-lock-disabled');
  panel.querySelector<HTMLElement>('[data-budget-testing]')!.hidden=!showTesting;
  panel.querySelector<HTMLElement>('[data-budget-scaling]')!.hidden=!showScaling;
  const savedTest=panel.querySelector<HTMLElement>('[data-budget-saved-test]')!;
  savedTest.hidden=!(testing&&testPlan);
  savedTest.querySelector('[data-budget-saved-test-value]')!.textContent=savedTest.hidden?'':'测试预算 '+showMoney(Number(testPlan));
  const details=testing?[['整帖预算',totalCap]]:scaling?[['放量预算',scaleCap],['整帖余额',totalRemainder]]:[];
  const facts=details.filter(([,amount])=>amount).map(([label,amount])=>{
    const item=document.createElement('span');
    item.textContent=label+' '+showMoney(Number(amount));
    return item;
  });
  const current=panel.querySelector<HTMLElement>('[data-budget-current]')!;
  current.hidden=savedTest.hidden&&!facts.length;
  current.querySelector('[data-budget-current-facts]')!.replaceChildren(...facts);
  panel.hidden=!showTesting&&!showScaling&&current.hidden;
}

export function promotionBudgetSubmission(form:HTMLFormElement, values:Record<string,string>) {
  const result={...values};
  for (const name of ['testBudget','scaleBudget']) {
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
  let changed=false;
  for (const key of ['testPlan','scaleCap','totalCap','totalRemainder']) {
    if (current.dataset[key]===fresh.dataset[key]) continue;
    current.dataset[key]=fresh.dataset[key]??'';
    changed=true;
  }
  return changed;
}

function initializeBudgetEditors() {
  document.querySelectorAll<HTMLFormElement>('[data-promotion-budget-form]:not([data-budget-ready])').forEach(form=>{
    form.dataset.budgetReady='true';
    const output=form.querySelector('output')!;
    form.addEventListener('input',()=>{
      form.dataset.dirty='true';
      document.documentElement.dataset.unsaved='true';
      const inspector=form.closest<HTMLElement>('[data-inspector]');
      if (inspector) inspector.dataset.dirty='true';
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if (form.dataset.saving || !form.reportValidity()) return;
      if (!await businessConfirm('确认批准这组额度？同一原帖的各版与复测共用此预算。',{title:'确认投放预算',confirmLabel:'确认额度'})) return;
      const submit=form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      const payload={...Object.fromEntries(new FormData(form)),scheduleId:form.dataset.schedule,revision:Number(form.dataset.revision)};
      form.dataset.saving='true';
      submit.disabled=true;
      try {
        const response=await fetch('/api/promotion-budget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if (!response.ok) { output.textContent=result.message??'无法确认额度，请重试。'; return; }
        const budget:PromotionBudget=result.budget;
        form.dataset.revision=String(budget.revision);
        const panel=form.closest<HTMLElement>('[data-promotion-budget-panel]')!;
        panel.querySelectorAll<HTMLElement>('[data-budget-value]').forEach(node=>{
          const value=budget[node.dataset.budgetValue as keyof PromotionBudget];
          node.textContent=value===null?node.dataset.budgetEmpty??'—':showMoney(value);
          node.toggleAttribute('data-budget-exceeded',value!==null&&value<0);
        });
        panel.querySelector<HTMLElement>('[data-budget-limit]')!.hidden=![budget.testRemainingFen,budget.scaleRemainingFen,budget.totalRemainingFen].some(value=>value!==null&&value<=0);
        for (const [name,key] of [['testBudget','testPlanFen'],['scaleBudget','scaleCapFen'],['totalBudget','totalCapFen']] as const) {
          const control=form.elements.namedItem(name) as HTMLInputElement|null;
          if (control) control.value=budget[key]===null?'':(budget[key]/100).toFixed(2);
        }
        const scope=panel.closest('[data-timeline-row]');
        scope?.querySelectorAll<HTMLElement>('[data-promotion-budget-choice]').forEach(choice=>{
          choice.dataset.testPlan=String(budget.testPlanFen??'');
          choice.dataset.scaleCap=String(budget.scaleCapFen??'');
          choice.dataset.totalCap=String(budget.totalCapFen??'');
          choice.dataset.totalRemainder=String(budget.totalRemainingFen??'');
          const owningForm=choice.closest('form');
          if (owningForm) syncPromotionBudgetChoice(owningForm);
        });
        (form.elements.namedItem('reason') as HTMLTextAreaElement).value='';
        delete form.dataset.dirty;
        const inspector=form.closest<HTMLElement>('[data-inspector]');
        if (inspector&&!inspector.querySelector('form[data-dirty=true]')) inspector.dataset.dirty='false';
        document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));
        output.textContent='预算已确认。';
      } catch { output.textContent=saveResultUnknownMessage; }
      finally { delete form.dataset.saving;submit.disabled=false; }
    });
  });
}
initializeBudgetEditors();
for(const event of ['astro:page-load','business:inspector-render','business:promotion-fragment-updated'])
  document.addEventListener(event,initializeBudgetEditors);
