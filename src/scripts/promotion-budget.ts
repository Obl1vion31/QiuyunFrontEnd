import type {PromotionBudget} from '../db/promotion-budget';
import {businessConfirm} from './business-dialog';
import {nextDateKey} from '../db/promotion-rules.mjs';
import {saveResultUnknownMessage} from '../db/business-messages';

const showMoney=(fen:number)=>'¥'+(fen/100).toLocaleString('zh-CN',{minimumFractionDigits:2});

export function syncPromotionBudgetChoice(form:HTMLFormElement) {
  const panel=form.querySelector<HTMLElement>('[data-promotion-budget-choice]');
  if (!panel) return;
  const action=(form.elements.namedItem('action') as HTMLInputElement|null)?.value;
  const next=(form.elements.namedItem('nextDecision') as HTMLInputElement|null)?.value;
  const effective=action==='start_testing'||action==='start_scaling'?action:next;
  const active=form.dataset.pendingDue!=='false';
  const testing=active&&['start_testing','restart_testing','test_continue'].includes(effective??'');
  const scaling=active&&['start_scaling','scaling_continue'].includes(effective??'');
  const showTesting=testing&&!panel.dataset.testPlan;
  const showScaling=scaling&&!panel.dataset.scaleCap;
  const test=panel.querySelector<HTMLInputElement>('input[name=testBudget]')!;
  const scale=panel.querySelector<HTMLInputElement>('input[name=scaleBudget]')!;
  const current=panel.querySelector<HTMLElement>('[data-budget-current]')!;
  const existing=testing?panel.dataset.testPlan:scaling?panel.dataset.scaleCap:'';
  panel.hidden=!testing&&!scaling;
  panel.querySelector<HTMLElement>('[data-budget-testing]')!.hidden=!showTesting;
  panel.querySelector<HTMLElement>('[data-budget-scaling]')!.hidden=!showScaling;
  test.disabled=!showTesting;
  scale.disabled=!showScaling;
  const date=(form.elements.namedItem('reviewDate') as HTMLInputElement|null)?.value ?? '';
  const startsOn=action==='start_testing'||action==='start_scaling'||!date?date:nextDateKey(date);
  test.required=showTesting&&startsOn>=(panel.dataset.startsOn??'');
  current.hidden=!existing&&!panel.dataset.totalRemainder;
  current.textContent=[
    ...(existing?[testing?'沿用测试计划 '+showMoney(Number(existing)):'沿用放量预算 '+showMoney(Number(existing))]:[]),
    ...(panel.dataset.totalRemainder?[ '整帖余额 '+showMoney(Number(panel.dataset.totalRemainder))]:[]),
  ].join(' · ');
  const hint=panel.querySelector<HTMLElement>('[data-budget-testing-hint]')!;
  const fen=Math.round(Number(test.value)*100);
  hint.textContent=fen>0?'测试上限 '+showMoney(Math.floor(fen*120/100)):'测试上限为计划预算的 120%。';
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
