import type {PromotionBudget} from '../db/promotion-budget';
import {calculatePromotionBudget,promotionBudgetStartsOn} from '../db/promotion-budget-rules';
import {nextDateKey} from '../db/promotion-rules.mjs';
import {businessConfirm} from './business-dialog';
import {saveResultUnknownMessage} from '../db/business-messages';

const showMoney=(fen:number)=>'¥'+(fen/100).toLocaleString('zh-CN',{minimumFractionDigits:2});

export function syncPromotionBudgetChoice(form:HTMLFormElement) {
  const panel=form.querySelector<HTMLElement>('[data-promotion-budget-choice]');
  if (!panel) return;
  const action=form.elements.namedItem('action') as HTMLInputElement|null;
  const next=form.elements.namedItem('nextDecision') as HTMLInputElement|null;
  const day=(form.elements.namedItem('reviewDate') as HTMLInputElement|null)?.value;
  const effective=action?.value==='start_testing'||action?.value==='start_scaling'?action.value:next?.value;
  const effectiveOn=day&&['next','plan'].includes(action?.value??'')?nextDateKey(day):day;
  const active=form.dataset.pendingDue!=='false';
  const testing=active&&['start_testing','restart_testing','test_continue'].includes(effective??'');
  const scaling=active&&['start_scaling','scaling_continue'].includes(effective??'');
  const {testPlan,testCap,scaleCap,totalCap,totalRemainder}=panel.dataset;
  const showTesting=testing&&!testPlan&&Boolean(effectiveOn&&effectiveOn>=promotionBudgetStartsOn);
  const showScaling=scaling&&!scaleCap;
  const testInput=panel.querySelector<HTMLInputElement>('input[name=testBudget]')!;
  const scaleInput=panel.querySelector<HTMLInputElement>('input[name=scaleBudget]')!;
  testInput.disabled=!showTesting;
  testInput.required=showTesting;
  scaleInput.disabled=!showScaling;
  panel.querySelector<HTMLElement>('[data-budget-testing]')!.hidden=!showTesting;
  panel.querySelector<HTMLElement>('[data-budget-scaling]')!.hidden=!showScaling;
  const typedPlan=showTesting&&testInput.validity.valid?Math.round(testInput.valueAsNumber*100):null;
  const previewCap=typedPlan===null?null:calculatePromotionBudget(
    {testPlanFen:typedPlan,scaleCapFen:null,totalCapFen:null},{testSpentFen:0,scaleSpentFen:0,totalSpentFen:0},
  ).testCapFen;
  const details=testing
    ? [['测试预算',testPlan],['测试上限',previewCap===null?testCap:String(previewCap)],['整帖预算',totalCap]]
    : scaling ? [['放量预算',scaleCap],['整帖余额',totalRemainder]] : [];
  const facts=details.filter(([,value])=>value).map(([label,value])=>{
    const item=document.createElement('span');
    item.textContent=label+' '+showMoney(Number(value));
    return item;
  });
  const current=panel.querySelector<HTMLElement>('[data-budget-current]')!;
  panel.hidden=!showTesting&&!showScaling&&!facts.length;
  current.hidden=!facts.length;
  current.replaceChildren(...facts);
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
          choice.dataset.testCap=String(budget.testCapFen??'');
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
