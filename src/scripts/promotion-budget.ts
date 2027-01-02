import "../styles/promotion-budget.css";
import {syncDailyBudget} from './promotion-daily-budget';
import { beginWrite } from './business-write';
import type {PromotionBudget} from '../db/promotion-budget';
import {promotionDecisionBudget,promotionBudgetStartsOn,promotionBudgetLimit} from '../db/promotion-budget-rules';
import {nextDateKey} from '../db/promotion-rules.mjs';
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
  const history=form.hasAttribute('data-history-edit-form');
  const dayState=history||form.hasAttribute('data-day-state-form');
  const correction=meeting||dayState;
  const rowStatus=form.closest<HTMLElement>('[data-timeline-row]')?.dataset.promotionStatus;
  const currentStatus=history?form.dataset.originalDayStatus:correction?form.dataset.actualStatus:value('actualStatusSnapshot')??
    (action==='next'&&next==='scaling_continue'?'scaling_paused':rowStatus);
  const target=value(history?'dayStatus':'targetStatus');
  let decision=timelineDecision;
  if(meeting) decision=currentStatus&&target&&target!==form.dataset.expectedTarget?meetingNextDecision(currentStatus,target)??undefined:undefined;
  if(dayState) decision=target===currentStatus?undefined:target==='testing'?'start_testing':target==='scaling'?'start_scaling':undefined;
  const nextDay=!!metricDate||action==='next'||action==='plan';
  const effectiveOn=correction?form.dataset.effectiveOn:day&&nextDay?nextDateKey(day):day;
  const active=form.dataset.pendingDue!=='false'&&form.dataset.editing!=='false'&&!!effectiveOn;
  const transition=active?promotionDecisionBudget(decision,currentStatus):null;
  const starting=transition?.startsStage===true&&!!effectiveOn&&effectiveOn>=promotionBudgetStartsOn;
  const entries:Record<string,number>=JSON.parse(panel.dataset.budgetEntries??'{}');
  const stored=starting?entries[transition.stage+':'+effectiveOn]:undefined;
  const testing=starting&&transition.stage==='testing';
  const scaling=starting&&transition.stage==='scaling'&&panel.dataset.wholeBudget==='true';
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
  savedTotal.querySelector('[data-budget-current-facts]')!.textContent=savedTotal.hidden?'':'整帖总预算 '+showMoney(stored!);
  const current=panel.querySelector<HTMLElement>('[data-budget-current]')!;
  current.hidden=savedTest.hidden&&savedTotal.hidden;
  panel.hidden=!showTesting&&!showTotal&&current.hidden;
  const box=panel.closest<HTMLElement>('[data-daily-budget]');
  if(box)syncDailyBudget(form,box,showTesting?'testBudget':showTotal?'totalBudget':'',locked);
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
  if(current.dataset.budgetEntries===fresh.dataset.budgetEntries && current.dataset.wholeBudget===fresh.dataset.wholeBudget)return false;
  current.dataset.wholeBudget=fresh.dataset.wholeBudget;
  current.dataset.budgetEntries=fresh.dataset.budgetEntries??'{}';
  return true;
}

function updateLimits(form:HTMLFormElement) {
  const messages:string[]=[];
  for(const line of form.querySelectorAll<HTMLElement>('[data-budget-line]')){
    const input=line.querySelector<HTMLInputElement>('input:enabled');
    const plan=input?Math.round(Number(input.value)*100):null;
    const cap=input?plan&&plan>0?promotionBudgetLimit(plan):null:Number(line.dataset.limit)||null;
    const delta=Number(line.dataset.spent)-(cap??Infinity);
    line.querySelector('[data-budget-cap]')!.textContent=cap===null?'—':showMoney(cap);
    line.querySelector<HTMLElement>('[data-over]')!.dataset.over=delta>0?'yes':'no';
    if(line.dataset.current==='yes'&&delta>=0) messages.push('已达上限，请在聚光停投。');
    if(delta>0) {
      const label=line.dataset.stage==='scaling'?'整帖':line.querySelector('[role=cell]:first-child:not(:has([data-budget-plan]))')?.textContent??'测试';
      messages.push(label+(/^V/.test(label)?' ':'')+'超支 '+showMoney(delta));
    }
  }
  form.querySelector('[data-budget-limit]')!.textContent=messages.join('　');
}

function applyBudget(form:HTMLFormElement,budget:PromotionBudget){
  form.dataset.revision=String(budget.revision);
  for(const line of form.querySelectorAll<HTMLElement>('[data-budget-line]')){
    const item=budget.lines.find(l=>l.scheduleId===line.dataset.schedule&&l.stage===line.dataset.stage&&l.startedOn===line.dataset.start);
    if(!item)continue;
    line.dataset.amount=item.planFen===null?'':String(item.planFen);
    line.dataset.limit=item.limitFen===null?'':String(item.limitFen);
    line.dataset.spent=String(item.spentFen);
    line.querySelector('[data-budget-plan]')!.textContent=item.planFen===null?'未登记':showMoney(item.planFen);
    line.querySelector('[data-over]')!.textContent=showMoney(item.spentFen);
    const input=line.querySelector('input');
    if(input&&item.planFen!==null){
      input.defaultValue=input.value=(item.planFen/100).toFixed(2);
    }
  }
  const opener=form.querySelector<HTMLButtonElement>('[data-budget-open]');
  if(opener&&!form.querySelector('[data-budget-line] input'))opener.hidden=true;
  else if(opener?.textContent==='补填')opener.textContent='修改';
  updateLimits(form);
}

function initializeBudgetEditors() {
  document.querySelectorAll<HTMLFormElement>('[data-promotion-budget-form]:not([data-budget-ready])').forEach(form=>{
    form.dataset.budgetReady='true';
    updateLimits(form);
    const opener=form.querySelector<HTMLButtonElement>('[data-budget-open]');
    if(!opener)return;
    const panel=form.closest<HTMLElement>('[data-promotion-budget-panel]')!;
    const output=form.querySelector('output')!;
    const scope=form.querySelector<HTMLSelectElement>('[name=scope]');
    const reason=form.querySelector<HTMLInputElement>('[name=reason]');
    const inputs=()=>[...form.querySelectorAll<HTMLInputElement>('[data-budget-line] input')];
    const dirty=(value:boolean)=>{
      if(value)form.dataset.dirty='true';else delete form.dataset.dirty;
      const inspector=form.closest<HTMLElement>('[data-inspector]');
      if(inspector)inspector.dataset.dirty=String(value||!!inspector.querySelector('form[data-dirty=true]'));
      document.documentElement.dataset.unsaved=String(value||!!document.querySelector('form[data-dirty=true]'));
    };
    const editor=(editing:boolean)=>{
      form.toggleAttribute('data-editing',editing);
      for(const input of inputs()){
        input.disabled=!editing||(scope?.value==='adjust'&&input.closest('[data-current=no]')!==null);
        if(input.disabled)input.value=input.defaultValue;
      }
      if(reason)reason.disabled=!editing;
      updateLimits(form);
    };
    function close(){
      form.reset();editor(false);dirty(false);output.textContent='';
      if(!opener!.hidden)opener!.focus({preventScroll:true});
    }
    opener.addEventListener('click',()=>{
      output.textContent='';editor(true);inputs().find(i=>!i.disabled)?.focus();
    });
    form.querySelector('[data-budget-cancel]')!.addEventListener('click',close);
    scope?.addEventListener('change',()=>editor(true));
    form.addEventListener('input',()=>{dirty(true);updateLimits(form);output.textContent='';});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(form.dataset.saving||!form.hasAttribute('data-editing')||!form.reportValidity())return;
      const changes=inputs().filter(i=>!i.disabled&&i.value!==i.defaultValue).map(input=>{
        const {schedule:scheduleId,stage,start:startedOn}=input.closest<HTMLElement>('[data-budget-line]')!.dataset;
        return {scheduleId,stage,startedOn,amount:input.value};
      });
      form.dataset.error='true';
      if(!changes.length||changes.some(c=>!(Number(c.amount)>0))){output.textContent='请填写要修改的预算，金额须大于 0。';return;}
      const missing=changes.length===1&&inputs().some(i=>i.value!==i.defaultValue&&!i.disabled&&i.closest('[data-current=yes][data-amount=""]'));
      const action=missing?'set_missing':scope?.value??'correct';
      if(!missing&&!reason?.value.trim()){output.textContent='请填写更正原因。';reason?.focus();return;}
      const payload={scheduleId:form.dataset.schedule,revision:Number(form.dataset.revision),action,reason:reason?.value,
        ...(action==='correct'?{changes}:{[changes[0].stage==='testing'?'testBudget':'totalBudget']:changes[0].amount})};
      const submit=form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      form.dataset.saving='true';
      if(action==='correct'&&!await businessConfirm('将按更正后的预算重算未确认绩效，已确认月份保持不变。',{title:'更正预算',confirmLabel:'确认更正'})){
        delete form.dataset.saving;return;
      }
      const write=beginWrite(submit,'保存');
      form.inert=true;
      try{
        const response=await fetch('/api/promotion-budget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if(!response.ok){output.textContent=result.message??'无法保存预算，请重试。';return;}
        const budget:PromotionBudget=result.budget;
        // 同一原帖的其他版本也可能已经有缓存的详情模板。
        for(const template of document.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')){
          const cached=template.content.querySelector<HTMLFormElement>('[data-budget-content="'+budget.contentId+'"] form');
          if(cached)applyBudget(cached,budget);
        }
        applyBudget(form,budget);
        const row=panel.closest('[data-timeline-row]');
        row?.querySelectorAll<HTMLElement>('[data-promotion-budget-choice]').forEach(choice=>{
          choice.dataset.budgetEntries=JSON.stringify(budget.entries);
          const parent=choice.closest('form');if(parent)syncPromotionBudgetChoice(parent);
        });
        close();delete form.dataset.error;output.textContent='预算已保存。';
      }catch{output.textContent=saveResultUnknownMessage;}
      finally{write.finish();delete form.dataset.saving;form.inert=false;if(!form.hasAttribute('data-editing')&&!opener.hidden)opener.focus({preventScroll:true});}
    });
  });
}
initializeBudgetEditors();
for(const event of ['astro:page-load','business:inspector-render','business:promotion-fragment-updated'])
  document.addEventListener(event,initializeBudgetEditors);
