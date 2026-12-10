import type {DailyDelayPeriod} from '../db/schedule-delay-periods';
import type {DelayDay} from './schedule-delay';
import {businessDateTime} from './business-date';
import {bindDelayCauseDrag,delayCauseOptions as dailyCauseOptions} from './delay-cause-drag';
import '../styles/daily-delay-editor.css';

export type DailyReasonDraft={planRevision:number;dayNumber:number;responsibility:string;reason:string;expectedUpdatedAt:string|null;expectedHistoryLength?:number};
export {delayCauseOptions as dailyCauseOptions} from './delay-cause-drag';
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
let sequence=0;
export function createDailyDelayEditor(host:HTMLElement,periods:DailyDelayPeriod[],days:DelayDay[],options:{readOnly?:boolean;required?:boolean;drafts?:Map<string,DailyReasonDraft>;planRevision:number}):{values:()=>DailyReasonDraft[];changedValues:()=>DailyReasonDraft[];validate:()=>boolean;destroy:()=>void}{
 const scope='delay-editor-'+(++sequence),life=new AbortController(),signal=life.signal;
 host.closest('form')?.addEventListener('formdata',event=>{const data=(event as FormDataEvent).formData;for(const key of [...data.keys()])if(key.startsWith(scope+'-'))data.delete(key);},{signal});
 const table=el('table');table.className='daily-delay-table';table.dataset.dailyDelayTable='';
 const caption=el('caption','逐日延期说明');caption.className='sr-only';table.append(caption);
 const cols=el('colgroup');for(const name of ['period','cause','cause','cause-other','note']){const col=el('col');col.className='daily-delay-col-'+name;cols.append(col);}table.append(cols);
 const head=el('thead'),headRow=el('tr');for(const label of ['延期时段',...dailyCauseOptions.map(o=>o[1]),'当日备注'+(options.readOnly?'':' *')]){const th=el('th',label);th.scope='col';headRow.append(th);}head.append(headRow);table.append(head);
 const body=el('tbody');table.append(body);
 const items=periods.map((period,index)=>{
  const day=days.find(d=>d.planRevision===options.planRevision&&d.dayNumber===period.dayNumber),saved=day?.saved;
  const draft=options.drafts?.get(options.planRevision+':'+period.dayNumber);
  const selected=draft?.responsibility??(saved?.responsibility==='unknown'?'':saved?.responsibility??'');
  const reason=draft?.reason??(saved?.responsibility==='unknown'?'':saved?.reason??'');
  const row=el('tr');row.dataset.delayDay=String(period.dayNumber);row.dataset.dayNumber=String(period.dayNumber);row.dataset.planRevision=String(options.planRevision);body.append(row);
  const when=el('th');when.scope='row';when.className='daily-delay-period';
  when.append(el('strong','第 '+period.dayNumber+' 天'));
  for(const at of [period.from,period.through]){const time=el('time',businessDateTime(at));time.dateTime=at;when.append(time);}row.append(when);
  const inputs:HTMLInputElement[]=[];
  for(const[value,labelText]of dailyCauseOptions){
   const cell=el('td');cell.dataset.delayCause=value;cell.dataset.delayIndex=String(index);
   const label=el('label');label.className='daily-delay-choice';label.title=labelText+' · 第'+period.dayNumber+'天';
   const input=el('input');input.type='radio';input.name=scope+'-'+period.dayNumber;input.value=value;input.checked=selected===value;input.required=!options.readOnly&&options.required!==false;input.disabled=!!options.readOnly;input.setAttribute('aria-label','第'+period.dayNumber+'天，'+labelText);
   label.append(input);cell.append(label);row.append(cell);inputs.push(input);
  }
  const noteCell=el('td');noteCell.className='daily-delay-note';row.append(noteCell);
  const note=el('textarea');note.name=scope+'-note-'+period.dayNumber;note.rows=2;note.maxLength=500;note.required=!options.readOnly&&options.required!==false;note.value=reason;note.setAttribute('aria-label','第'+period.dayNumber+'天延期说明');note.placeholder='填写当天延期情况';
  if(options.readOnly){const text=el('p',reason||'未填写');noteCell.append(text);if(saved?.source!=='historical'&&saved?.changedByName){const meta=el('small',saved.changedByName+' · '+businessDateTime(saved.updatedAt));noteCell.append(meta);}}
  else noteCell.append(note);
  const paint=()=>inputs.forEach(input=>{input.closest('td')!.dataset.selected=String(input.checked);});paint();
  inputs.forEach(input=>input.addEventListener('change',paint,{signal}));
  return {period,inputs,note,paint,saved,originalCause:saved?.responsibility==='unknown'?'':saved?.responsibility??'',originalReason:saved?.responsibility==='unknown'?'':saved?.reason??''};
 });
 const wrap=el('div');wrap.className='daily-delay-table-wrap';wrap.append(table);host.append(wrap);
 const status=el('p');status.className='daily-delay-selection';status.setAttribute('role','status');host.append(status);
 const dirty=()=>host.dispatchEvent(new Event('input',{bubbles:true}));
 let stopDrag: (() => void) | undefined;
 if(!options.readOnly){
  let before: string[] = [];
  stopDrag = bindDelayCauseDrag(table, {
   onStart() {
    before = items.map(item => item.inputs.find(input => input.checked)?.value ?? '');
   },
   onRange(first,last,cause) {
    items.forEach((item,index) => {
     const inRange = index >= first && index <= last;
     const value = inRange ? cause : before[index];
     item.inputs.forEach(input => {
      input.checked = input.value === value;
      input.closest('td')!.classList.toggle('is-range', inRange && input.checked);
     });
     item.paint();
    });
    const causeLabel = dailyCauseOptions.find(([value]) => value === cause)![1];
    status.textContent='第 '+items[first].period.dayNumber+'—'+items[last].period.dayNumber+' 天 · '+causeLabel+'，备注保持原样';
    dirty();
   },
   onFinish() {
    table.querySelectorAll('.is-range').forEach(node => node.classList.remove('is-range'));
   },
  });
  table.addEventListener('keydown',event=>{if(!event.shiftKey||!['ArrowDown','ArrowUp'].includes(event.key))return;const input=event.target as HTMLInputElement;if(input.type!=='radio')return;
   const index=items.findIndex(item=>item.inputs.includes(input)),next=index+(event.key==='ArrowDown'?1:-1);if(next<0||next>=items.length)return;event.preventDefault();
   items[next].inputs.forEach(node=>node.checked=node.value===input.value);items[next].paint();items[next].inputs.find(node=>node.checked)!.focus();dirty();
  },{signal});
 }
 const values=()=>items.map(item=>({planRevision:options.planRevision,dayNumber:item.period.dayNumber,responsibility:item.inputs.find(input=>input.checked)?.value??'',reason:item.note.value.trim(),expectedUpdatedAt:item.saved?.updatedAt??null,...(item.saved?{expectedHistoryLength:item.saved.history.length}:{})}));
 return {values,changedValues:()=>values().filter((value,index)=>value.responsibility!==items[index].originalCause||value.reason!==items[index].originalReason),validate:()=>{
  if(options.readOnly)return true;
  let first:HTMLInputElement|HTMLTextAreaElement|undefined;
  for(const item of items){const cause=item.inputs.find(input=>input.checked)?.value??'',reason=item.note.value.trim();const required=options.required!==false||cause!==item.originalCause||reason!==item.originalReason;
   const target=item.inputs.find(input=>input.checked)??item.inputs[0];item.inputs.forEach(input=>input.setCustomValidity(''));item.note.setCustomValidity('');
   if(required&&!cause){target.setCustomValidity('请选择第'+item.period.dayNumber+'天的延期原因。');first??=target;}
   if(required&&!reason){item.note.setCustomValidity('请填写第'+item.period.dayNumber+'天的延期备注。');first??=item.note;}
  }
  if(first){first.focus();first.reportValidity();return false;}return true;
 },destroy:()=>{stopDrag?.();life.abort();}};
}
