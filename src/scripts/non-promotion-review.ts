import { beginWrite, nextReceipt } from './business-write';
import {formatReadDuration} from '../db/review-statistics';
import {saveResultUnknownMessage,readableOperationError} from '../db/business-messages';
import {checkpointLabel} from '../db/non-promotion-nodes';
import './business-data-motion';
import './promotion-disclosure';
import {readingTrend} from '../db/non-promotion-trend';
import { navigate } from 'astro:transitions/client';
import { getInspector } from './business-inspector';
import { businessConfirm } from './business-dialog';
import {trackFormChanges} from './form-changes';
import { beginBusinessRead } from './business-read';
import type { readNonPromotionReview } from '../db/non-promotion-read-model';

function updateReadingLabel(node: HTMLElement, count: number | null | undefined) {
  if (count == null) node.setAttribute('aria-label', '阅读量未记录');
  else node.removeAttribute('aria-label');
}

type ReviewModel = Awaited<ReturnType<typeof readNonPromotionReview>>;
function initialize() {
  const table = document.querySelector<HTMLElement>('.review-table');
  const inspector = document.querySelector<HTMLElement>('[data-inspector-templates][data-inspector-parameter="row"]');
  if (!table || !inspector || table.dataset.reviewReady) return;
  table.dataset.reviewReady = 'true';
  document.dispatchEvent(new Event('business:inspector-refresh'));
  const controller = getInspector(inspector);
  const formChanges=new WeakMap<HTMLFormElement,ReturnType<typeof trackFormChanges>>();
  const savedIdentities=new WeakSet<HTMLFormElement>();
  const savedReviews=new WeakSet<HTMLFormElement>();
  const refreshIdentity=async(form:HTMLFormElement)=>{
    const selected=controller.selected,read=beginBusinessRead(form,{isCurrent:()=>form.isConnected&&controller.selected===selected&&!inspector.hidden});
    try{
    const response=await fetch(location.href,{headers:{Accept:'text/html'},signal:read.signal});
    if(!response.ok)throw new Error('保存已成功，详情读取失败，请重新读取。');
    const html=new DOMParser().parseFromString(await response.text(),'text/html');
    if(!read.isCurrent())return;
    for(const incoming of html.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')){
      const current=[...document.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')].find(node=>node.dataset.inspectorTemplate===incoming.dataset.inspectorTemplate);
      if(current)current.content.replaceChildren(incoming.content.cloneNode(true));
    }
    controller.refresh();
    const identity=inspector.querySelector<HTMLElement>('[data-note-identity]');identity?.closest('details')?.setAttribute('open','');
    const feedback=document.createElement('output');feedback.setAttribute('role','status');feedback.textContent='笔记 ID 已更正。';identity?.append(feedback);
    identity?.querySelector<HTMLElement>('[data-note-edit]')?.focus({preventScroll:true});
    }finally{read.finish();}
  };
  const prepareForms=()=>{
    for(const form of inspector.querySelectorAll<HTMLFormElement>('[data-review-form],[data-checkpoint-form]')){
      if(formChanges.has(form))continue;
      const changes=trackFormChanges(form,()=>{if(changes.dirty)inspector.dataset.dirty='true';else if(!inspector.querySelector('form[data-dirty=true]'))controller.setClean();});
      formChanges.set(form,changes);
    }
  };
  inspector.addEventListener('business:inspector-render',prepareForms);prepareForms();
  inspector.addEventListener('click',async event=>{
    const target=event.target as Element,form=inspector.querySelector<HTMLFormElement>('[data-review-form]'),summary=inspector.querySelector<HTMLElement>('[data-review-result]');
    const skipToggle=target.closest<HTMLButtonElement>('[data-review-skip-toggle]');
    if(skipToggle){
      if(skipToggle.closest('footer')?.getAttribute('aria-busy')==='true')return;
      const panel=inspector.querySelector<HTMLElement>('[data-review-skip-panel]');
      const body=inspector.querySelector<HTMLElement>('[data-inspector-body]');
      if(!panel||!body)return;
      const opening=panel.hidden;
      if(opening)panel.dataset.returnScroll=String(body.scrollTop);
      panel.hidden=!opening;
      skipToggle.setAttribute('aria-expanded',String(opening));
      if(opening){
        body.scrollTop=body.scrollHeight;
        panel.querySelector<HTMLElement>('select')?.focus({preventScroll:true});
      }else{
        body.scrollTop=Number(panel.dataset.returnScroll);
      }
      return;
    }
    if(target.closest('[data-review-edit]')&&form&&summary){
      const identity=inspector.querySelector<HTMLFormElement>('[data-id-correction]:not([hidden])');
      if(identity){identity.querySelector<HTMLElement>('input[name=platformNoteId]')?.focus({preventScroll:true});return;}
      summary.hidden=true;form.hidden=false;form.querySelector<HTMLElement>('input:not([type=hidden])')?.focus({preventScroll:true});
    }
    if(target.closest('[data-review-cancel]')&&form&&summary){
      const changes=formChanges.get(form);
      if(changes?.dirty&&!await businessConfirm('有尚未保存的复盘修改，是否放弃？'))return;
      form.reset();changes?.capture();form.hidden=true;summary.hidden=false;
      if(!inspector.querySelector('form[data-dirty=true]'))controller.setClean();
      summary.querySelector<HTMLElement>('[data-review-edit]')?.focus({preventScroll:true});
    }
  });
  inspector.addEventListener('input',event=>{
    const input=event.target as HTMLInputElement,form=input.closest<HTMLFormElement>('[data-review-form]');
        if(form){input.setCustomValidity?.('');if(savedReviews.delete(form)){const button=form.querySelector<HTMLButtonElement>('button[type=submit]');if(button)button.textContent='保存修改';}}
    if(form&&input.name==='recordedThrough'){const through=form.querySelector('[data-statistics-through]');if(through)through.textContent=input.value;}
    if(!form||!['exposureCount','readCount'].includes(input.name))return;
    const exposure=form.elements.namedItem('exposureCount') as HTMLInputElement,reads=form.elements.namedItem('readCount') as HTMLInputElement,rate=form.elements.namedItem('clickRate') as HTMLInputElement;
    rate.value=exposure.value!==''&&reads.value!==''&&Number(exposure.value)>0?(Number(reads.value)/Number(exposure.value)*100).toFixed(2):'—';
        const unit=form.querySelector<HTMLElement>('[data-click-rate-unit]');if(unit)unit.hidden=rate.value==='—'||rate.value==='';
    reads.setCustomValidity(reads.value!==''&&Number(reads.value)>Number(exposure.value)?'阅读量不能大于曝光量，请核对':'');
  });
  const body = table.querySelector<HTMLElement>('[data-review-body]')!;
  const pendingView=table.dataset.view==='pending';
  let records = [...body.querySelectorAll<HTMLElement>('[data-row-href]')];
  const filters = document.querySelector<HTMLFormElement>('[data-review-filters]');
  const displaySwitch = document.querySelector<HTMLElement>('[data-review-display]');
  const overview=table.querySelector<HTMLElement>('[data-category-overview]')!;
  let sortState={key:table.dataset.view==='pending'?'due':'date',direction:table.dataset.view==='pending'?'ascending':'descending'};
  table.addEventListener('click',event=>{const button=(event.target as Element).closest<HTMLElement>('[data-post-open]');if(button)table.querySelector<HTMLElement>(`[data-inspector-key="${CSS.escape(button.dataset.postOpen!)}"] [data-inspector-trigger]`)?.click();});
  const arrange=()=>{
    const grouped=table.dataset.grouped==='true',focus=document.activeElement as HTMLElement|null;
    const compare=(left:HTMLElement,right:HTMLElement)=>{
      const key=sortState.key;
      if(key!=='date'&&(left.dataset[key]==='')!==(right.dataset[key]===''))return left.dataset[key]===''?1:-1;
      const delta=(key==='date'||key==='due')?left.dataset[key]!.localeCompare(right.dataset[key]!):Number(left.dataset[key])-Number(right.dataset[key]);
      return (sortState.direction==='ascending'?delta:-delta)||left.dataset.contentName!.localeCompare(right.dataset.contentName!,'zh-CN')||Number(right.dataset.version)-Number(left.dataset.version)||left.dataset.inspectorKey!.localeCompare(right.dataset.inspectorKey!);
    };
    const sorted=[...records].sort(compare);
    if(grouped){for(const group of table.querySelectorAll<HTMLElement>('[data-category-records]'))group.replaceChildren(...sorted.filter(row=>row.dataset.categoryKey===group.dataset.categoryRecords&&row.dataset.cohortEligible==='true'));}
    else body.replaceChildren(...sorted);
    for(const row of records){row.hidden=grouped?row.dataset.cohortEligible!=='true':table.dataset.mode!=='all'&&row.dataset.rowMode!==table.dataset.mode;row.querySelectorAll<HTMLElement>('[data-review-common]').forEach(cell=>{cell.classList.remove('review-common-repeat');cell.removeAttribute('aria-hidden');});}
    const empty=table.closest('.table-pane')?.querySelector<HTMLElement>('.review-empty');if(empty)empty.hidden=grouped?!!overview.querySelector('[data-category-details]'):records.some(row=>!row.hidden);
    body.hidden=grouped;overview.hidden=!grouped;table.querySelector<HTMLElement>('[data-flat-head]')!.hidden=grouped;
    for(const button of table.querySelectorAll<HTMLButtonElement>('[data-sort]')){button.disabled=false;const active=button.dataset.sort===sortState.key;button.closest('[role=columnheader]')?.setAttribute('aria-sort',active?sortState.direction:'none');button.querySelector('i')!.textContent=active?(sortState.direction==='ascending'?'↑':'↓'):'↕';}
    if(focus?.isConnected&&focus.closest('[data-row-href]'))focus.focus({preventScroll:true});
  };
  table.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach(button=>button.addEventListener('click',()=>{const key=button.dataset.sort!;sortState={key,direction:sortState.key===key&&sortState.direction==='descending'?'ascending':'descending'};arrange();}));
  if(displaySwitch)controller.configure({localParameters:['group','bucket'],onContextChange:url=>{
    const grouped=url.searchParams.get('group')==='1';table.dataset.grouped=String(grouped);
    displaySwitch.querySelectorAll<HTMLInputElement>('input').forEach(input=>input.checked=input.value===(grouped?'1':'0'));
    (filters!.elements.namedItem('group') as HTMLInputElement).value=grouped?'1':'0';
    const bucket=url.searchParams.get('bucket');if(bucket){const detail=table.querySelector<HTMLDetailsElement>(`[data-category-group="${CSS.escape(bucket)}"]`);if(detail)detail.open=true;}
    for(const row of records){const href=new URL(row.dataset.rowHref!,location.href);href.searchParams.set('group',grouped?'1':'0');href.searchParams.delete('bucket');row.dataset.rowHref=href.pathname+href.search;}
    arrange();
  }});
  displaySwitch?.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.checked)controller.setLocalParameters({group:input.value,bucket:null});});
  arrange();
  filters?.addEventListener('change', event => {
    const field = event.target as HTMLInputElement;
    if (field.name === 'subject') { const category = filters.elements.namedItem('category') as HTMLSelectElement; category.value = ''; category.disabled = true; }
    if(field.name==='subject'||field.name==='category'){const role=filters.elements.namedItem('role') as HTMLSelectElement|null;if(role)role.value='';}
    filters.requestSubmit();
  });
  const refresh = async (reclaimed?:HTMLFormElement) => {
    const read=beginBusinessRead(table.closest<HTMLElement>('.table-pane')!);
    try {
    const params=new URLSearchParams(location.search);
        const response = await fetch(`/api/non-promotion-reviews?${params}`, { headers: { Accept: 'application/json' },signal:read.signal });
    if (!response.ok) throw new Error('保存已成功，列表刷新失败，请刷新页面查看最新基准。');
    let data = await response.json() as Pick<ReviewModel,'tableRows'|'categoryGroups'|'sampleRows'|'recordedRows'>;
    if(reclaimed&&!data.tableRows.some(item=>reclaimed.dataset.collaborationResource===`schedule:${item.row.id}:non:${item.checkpoint.type}`)){const history=await fetch('/api/non-promotion-reviews?view=history&group=0',{cache:'no-store'});if(!history.ok)throw new Error('读取最新记录失败，请重试。');data=await history.json();}
    if(!read.isCurrent())return;
    if(reclaimed){
      const resource=reclaimed.dataset.collaborationResource!;
      const item=data.tableRows.find(item=>resource===`schedule:${item.row.id}:non:${item.checkpoint.type}`);
      if(item){
        const fingerprint=reclaimed.querySelector<HTMLInputElement>('[name=fingerprint]')!;
        if(inspector.dataset.dirty==='true'&&fingerprint.value!==item.fingerprint)throw new Error('这条记录已有新的保存内容，当前输入已保留。请核对后重新打开该记录。');
        if(inspector.dataset.dirty!=='true')for(const [name,value]of Object.entries({fingerprint:item.fingerprint,recordedThrough:item.metric?.recordedThrough,exposureCount:item.metric?.exposureCount,readCount:item.metric?.readCount,clickRate:item.metric?.clickRate,threeSecondReadRate:item.metric?.threeSecondReadRate,averageReadDurationSeconds:item.metric?.averageReadDurationSeconds,conclusion:item.review?.conclusion})){
          const control=reclaimed.elements.namedItem(name) as HTMLInputElement|HTMLTextAreaElement|null;if(control){control.value=name==='clickRate'&&item.metric&&value==null?'—':String(value??'');control.defaultValue=control.value;}
        }
      }
    }
    const refreshRows=[...data.tableRows,...data.sampleRows.filter(item=>!data.tableRows.some(row=>row.key===item.key))];
    for (const item of refreshRows) {
      const row = table.querySelector<HTMLElement>(`[data-inspector-key="${CSS.escape(item.key)}"]`);
      if (!row) continue;
       row.dataset.date=item.metric?.recordedThrough??item.dueOn;row.dataset.due=item.dueOn;
       const date=row.querySelector<HTMLTimeElement>('[data-review-through]');if(date){date.textContent=row.dataset.date;date.dateTime=row.dataset.date;}
       row.dataset.reading=String(item.metric?.readCount??'');row.dataset.exposure=String(item.metric?.exposureCount??'');
       for(const [label,field]of [['阅读量','readCount'],['曝光量','exposureCount']] as const){
        const target=row.querySelector<HTMLElement>(`[data-label="${label}"] strong`);if(!target)continue;
        const value=item.metric?.[field];target.textContent=value==null?'—':value.toLocaleString('zh-CN');target.toggleAttribute('data-result-metric',value!=null);target.parentElement!.classList.toggle('has-value',value!=null);
        if(field==='readCount')updateReadingLabel(target,value);
       }
       const duration=row.querySelector<HTMLElement>('[data-review-duration]');if(duration)duration.textContent=formatReadDuration(item.metric?.averageReadDurationSeconds);
      for (const [key, field, cohort] of [['click','clickRate',item.click],['read','threeSecondReadRate',item.read]] as const) {
        const value = item.metric?.[field]==null?null:Number(item.metric[field]);
        row.dataset[key] = value == null ? '' : String(value);
        const cell = row.querySelector<HTMLElement>(`[data-label="${key === 'click' ? '点击率' : '补充指标'}"] .metric-cell`);
        if(!cell)continue;
        const delta = !item.cohortEligible || value == null || cohort.mean == null ? null : value - cohort.mean;
        cell.classList.toggle('has-value',value!=null);cell.toggleAttribute('data-result-metric',value!=null);
        cell.classList.remove('positive','negative','neutral');
        cell.classList.add(delta == null || Math.abs(delta)<.01 ? 'neutral' : delta>0 ? 'positive' : 'negative');
        if(item.cohortEligible)cell.title = `${checkpointLabel(item.checkpoint.type)}同类均值 ${cohort.mean?.toFixed(2) ?? '—'}% · ${cohort.count} 篇`;else cell.removeAttribute('title');
        cell.querySelector('strong')!.textContent = value == null ? '—' : `${value.toFixed(2)}%`;
        const track=cell.querySelector<HTMLElement>('.result-track')!;track.hidden=value==null;track.querySelector<HTMLElement>('i')!.style.width=`${value??0}%`;
        const em=cell.querySelector('em');if(em){em.hidden=value==null||cohort.mean==null;const label=document.createElement('span'),mean=document.createElement('span'),sample=document.createElement('span');label.className='metric-reference-label';label.textContent='同类均值 ';mean.textContent=cohort.mean==null?'— ':`${cohort.mean.toFixed(2)}% `;sample.textContent=`· ${cohort.count} 篇`;em.replaceChildren(label,mean,sample);}
        const difference=cell.querySelector('small');if(difference){difference.hidden=value==null||delta==null;difference.textContent=delta==null?'':`${delta>0?'+':''}${delta.toFixed(2)}pp`;}
      }
      const template = [...document.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')].find(node => node.dataset.inspectorTemplate === item.key);
      if(template&&item.metric){
        for(const [name,value]of Object.entries({recordedThrough:item.metric.recordedThrough,exposureCount:item.metric.exposureCount,readCount:item.metric.readCount,clickRate:item.metric.clickRate,threeSecondReadRate:item.metric.threeSecondReadRate,averageReadDurationSeconds:item.metric.averageReadDurationSeconds,conclusion:item.review?.conclusion})){
          const node=template.content.querySelector<HTMLElement>(`[data-review-value="${name}"]`);if(!node)continue;
          node.textContent=value==null?'—':name==='recordedThrough'||name==='conclusion'?String(value):name==='clickRate'||name==='threeSecondReadRate'?Number(value).toFixed(2)+'%':name==='averageReadDurationSeconds'?formatReadDuration(value):Number(value).toLocaleString('zh-CN');
          if(name==='readCount')updateReadingLabel(node,item.metric.readCount);
          if(name==='conclusion'){node.hidden=!value;if(!value)node.textContent='';}
        }
      }
      const fingerprint=template?.content.querySelector<HTMLInputElement>('[name=fingerprint]');if(fingerprint)fingerprint.value=item.fingerprint;
      const active=inspector.querySelector<HTMLInputElement>(`[data-review-form][data-collaboration-resource="schedule:${CSS.escape(item.row.id)}:non:${item.checkpoint.type}"] [name=fingerprint]`);if(active)active.value=item.fingerprint;
      if (template) for (const [field, value] of Object.entries({ recordedThrough:item.metric?.recordedThrough,exposureCount:item.metric?.exposureCount,readCount:item.metric?.readCount,clickRate:item.metric?.clickRate,threeSecondReadRate:item.metric?.threeSecondReadRate,averageReadDurationSeconds:item.metric?.averageReadDurationSeconds,conclusion:item.review?.conclusion })) {
        const input = template.content.querySelector<HTMLInputElement|HTMLTextAreaElement>(`[name="${field}"]`);
        if (input) { input.value = field==='clickRate'&&item.metric&&value==null?'—':String(value ?? ''); input.defaultValue = input.value; }
      }
    }
    for(const group of data.categoryGroups){
      const summary=table.querySelector<HTMLElement>(`[data-category-group="${CSS.escape(group.key)}"]`);if(!summary)continue;
      for(const round of group.rounds){
        summary.querySelector(`[data-category-count="${round.type}"]`)!.textContent=`${round.count} 篇`;
        for(const [field,value,count]of [['reading',round.reading,round.readingCount],['click',round.click,round.clickCount],['read',round.read,round.readCount]] as const){
          const cell=summary.querySelector<HTMLElement>(`[data-category-metric="${field}"][data-round="${round.type}"]`)!;
          cell.classList.toggle('has-value',value!=null);cell.title=`有效样本 ${count} 篇`;
          cell.querySelector('strong')!.textContent=value==null?'—':field==='reading'?value.toLocaleString('zh-CN',{maximumFractionDigits:1}):value.toFixed(2)+'%';
          const sample=cell.querySelector('small')!;sample.hidden=value==null||count===round.count;sample.textContent=`有效 ${count} 篇`;
          const track=cell.querySelector<HTMLElement>('.result-track');if(track){track.hidden=value==null;track.querySelector<HTMLElement>('i')!.style.width=`${value??0}%`;}
        }
      }
    }
     if(!reclaimed){
      const page=await fetch(location.href,{headers:{Accept:'text/html'},signal:read.signal});
      if(!page.ok)throw new Error('保存已成功，详情读取失败，请重新读取。');
      const html=new DOMParser().parseFromString(await page.text(),'text/html');
      if(!read.isCurrent())return;if(html.querySelector('.error-banner'))throw new Error('保存已成功，详情读取失败，请重新读取。');
      for(const incoming of html.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')){
       const current=[...document.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')].find(node=>node.dataset.inspectorTemplate===incoming.dataset.inspectorTemplate);
       if(current)current.content.replaceChildren(incoming.content.cloneNode(true));
      }
     }
    arrange();
    } catch(error) {if(!read.isCurrent())return;throw error;} finally {read.finish();}
  };
  const dateSaved=async(event:Event)=>{
   const read=beginBusinessRead(table.closest<HTMLElement>('.table-pane')!);
   try{
   const response=await fetch(location.href,{signal:read.signal});if(!response.ok)throw new Error('日期已保存，列表刷新失败，请刷新页面查看。');
   const html=new DOMParser().parseFromString(await response.text(),'text/html');if(!read.isCurrent())return;
   if(html.querySelector('.error-banner'))throw new Error('日期已保存，列表刷新失败，请刷新页面查看。');
   const existing=new Map(records.map(row=>[row.dataset.inspectorKey,row]));
   records=[...html.querySelectorAll<HTMLElement>('[data-review-body] [data-row-href]')].map(row=>{
    const current=existing.get(row.dataset.inspectorKey);
    return current&&current.dataset.due===row.dataset.due?current:row;
   });
   for(const template of html.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')){
    const current=document.querySelector(`template[data-inspector-template="${CSS.escape(template.dataset.inspectorTemplate!)}"]`);
    if(current)current.replaceWith(template);
    else inspector.after(template);
   }
   if(body.querySelector('[data-inspector-key]'))document.querySelector<HTMLElement>('.review-empty')?.setAttribute('hidden','');
   const counts=html.querySelectorAll('.review-summary strong');document.querySelectorAll('.review-summary strong').forEach((node,index)=>{if(counts[index])node.textContent=counts[index].textContent;});
   const savedId=(event as CustomEvent).detail.scheduleId,waiting=document.querySelector<HTMLElement>(`[data-awaiting-review="${CSS.escape(savedId)}"]`);
   if(waiting&&!html.querySelector(`[data-awaiting-review="${CSS.escape(savedId)}"]`)){
    waiting.querySelector<HTMLElement>('[popover]')?.hidePopover();const details=waiting.closest('details')!;waiting.remove();const count=details.querySelectorAll('[data-awaiting-review]').length;if(!count)details.remove();else details.querySelector('summary')!.textContent=`持续复盘待安排 (${count})`;
   }
   const incomingUpcoming=html.querySelector<HTMLElement>('[data-upcoming-reviews]'),currentUpcoming=document.querySelector<HTMLElement>('[data-upcoming-reviews]');
   if(incomingUpcoming){if(currentUpcoming)currentUpcoming.replaceChildren(...incomingUpcoming.childNodes);else table.closest('.table-pane')!.append(incomingUpcoming);}else currentUpcoming?.remove();
   document.dispatchEvent(new Event('business:inspector-refresh'));document.dispatchEvent(new Event('business:promotion-fragment-updated'));arrange();
   }catch(error){if(!read.isCurrent())return;const output=document.querySelector<HTMLElement>('[data-shared-review-date-add] output');if(output)output.textContent=readableOperationError(error,'日期已保存，列表刷新失败，请刷新页面查看。');}finally{read.finish();}
  };document.addEventListener('business:review-date-saved',dateSaved);document.addEventListener('astro:before-swap',()=>document.removeEventListener('business:review-date-saved',dateSaved),{once:true});
  inspector.addEventListener('business:edit-reclaimed' ,event=>{const target=event.target as HTMLFormElement;if(target.matches('[data-review-form]'))(event as CustomEvent).detail.waitUntil(refresh(target));});
  inspector.addEventListener('submit', async event => {
    const form = event.target as HTMLFormElement;
    if (!form.matches('[data-review-form],[data-checkpoint-form],[data-id-correction]')) return;
    event.preventDefault();
    const controls=Array.from(form.elements);
    const output=controls.find((control):control is HTMLOutputElement=>control instanceof HTMLOutputElement);
    const button=controls.find((control):control is HTMLButtonElement=>control instanceof HTMLButtonElement&&control.type==='submit');
    const pendingActions=inspector.querySelector<HTMLElement>('.review-save-actions');
    if(!output||!button||button.disabled||pendingActions?.getAttribute('aria-busy')==='true')return;
    if(savedReviews.has(form)){
       button.disabled=true;try{await refresh();controller.refresh();document.dispatchEvent(new Event('business:promotion-fragment-updated'));}catch{output.textContent='复盘已保存，详情读取失败。请点击重新读取。';}finally{button.disabled=false;}return;
     }
if(savedIdentities.has(form)){
      button.disabled=true;try{await refreshIdentity(form);}catch{output.textContent='已保存，详情读取失败。请重新读取。';}finally{button.disabled=false;}return;
    }
    if (form.matches('[data-id-correction]')) {
      const oldValue = (form.elements.namedItem('expectedPlatformNoteId') as HTMLInputElement).value;
      const newValue = (form.elements.namedItem('platformNoteId') as HTMLInputElement).value.trim().toLowerCase();
      if (!await businessConfirm(`旧值：${oldValue}\n新值：${newValue}\n\n该帖子的全部版本与复盘都会同步。`,{title:'更正笔记 ID',confirmLabel:'确认更正',cancelLabel:'继续编辑'})) return;
    }
    const payload=new FormData(form),writingFields=form.matches('[data-review-form]')?form.querySelector<HTMLFieldSetElement>('fieldset'):null,wasDisabled=writingFields?.disabled??false;
     if(writingFields)writingFields.disabled=true;
     pendingActions?.setAttribute('aria-busy','true');
     const checkpoint=form.matches('[data-checkpoint-form]');
     const restore=checkpoint&&button.textContent?.includes('恢复');
     const write=beginWrite(button,checkpoint?(restore?'恢复':'提交'):'保存');
     let written=false;
     button.disabled=true;
     output.setAttribute('role','status');
     output.textContent='';
    try {
      const endpoint = form.matches('[data-id-correction]') ? form.action : form.matches('[data-checkpoint-form]') ? '/api/non-promotion-checkpoints' : '/api/non-promotion-reviews';
      const response = await fetch(endpoint, { method:'POST',body:payload,headers:{Accept:'application/json'} });
      const result = await response.json();
      if (!response.ok) {if(writingFields)writingFields.disabled=wasDisabled;output.setAttribute('role','alert');output.textContent=result.message||'暂时无法保存，请保留输入后重试。';if(result.fields)for(const[name,messages]of Object.entries(result.fields)){const field=form.elements.namedItem(name);if(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement){field.setCustomValidity(String((messages as string[])[0]??''));field.reportValidity();break;}}return;}
      written=true;
      write.saved(response.status===202?'已提交':checkpoint?(restore?'已恢复':'已提交'):'已保存');
      if(response.status===202){nextReceipt('已提交审核');location.reload();return;}
      if(form.matches('[data-review-form],[data-checkpoint-form]'))document.dispatchEvent(new Event('business:workflow-updated'));
      if(writingFields)writingFields.disabled=wasDisabled;formChanges.get(form)?.capture();if(writingFields)writingFields.disabled=true;form.dataset.dirty='false';
      if(!inspector.querySelector('form[data-dirty=true]'))controller.setClean();
      if(form.matches('[data-review-form]')&&result.fingerprint){
        (form.elements.namedItem('fingerprint') as HTMLInputElement).value=result.fingerprint;
        const key=(form.elements.namedItem('scheduleId') as HTMLInputElement).value+':'+(form.elements.namedItem('checkpointType') as HTMLInputElement).value;
        const template=[...inspector.querySelectorAll<HTMLTemplateElement>('template[data-inspector-template]')].find(node=>node.dataset.inspectorTemplate===key);
        for(const input of form.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input[name],textarea[name]')){
          const stored=template?.content.querySelector<HTMLInputElement|HTMLTextAreaElement>(`[name="${input.name}"]`);
          if(stored){stored.value=input.value;stored.defaultValue=input.value;}
        }
      }
      if (new URL(location.href).searchParams.get('view') === 'history' && form.matches('[data-review-form]')) {
        savedReviews.add(form);button.textContent='重新读取';await refresh();controller.refresh();document.dispatchEvent(new Event('business:promotion-fragment-updated'));
        const saved=document.createElement('output');saved.setAttribute('role','status');saved.className='review-saved-feedback';saved.textContent='复盘已保存。';inspector.querySelector('[data-review-result]')?.append(saved);
      } else if(form.matches('[data-id-correction]')){
        savedIdentities.add(form);button.textContent='重新读取';
        for(const input of form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input:not([type=hidden]),[data-note-cancel]'))input.disabled=true;
        await refreshIdentity(form);
      } else {
        const href=form.dataset.successHref || location.href;
        const receipt=checkpoint?(restore?'已恢复为待复盘':'已标记本次不复盘'):'复盘已保存';
        nextReceipt(response.status===202?'已提交审核':receipt,href);
        await navigate(href);
      }
    } catch (error) { output.setAttribute('role','alert');output.textContent = written?'已保存，详情读取失败。请重新读取，无需再次保存。':error instanceof Error && error.message.startsWith('保存已成功') ? error.message : saveResultUnknownMessage; }
    finally {
      write.finish();
      pendingActions?.removeAttribute('aria-busy');
      if(writingFields)writingFields.disabled=wasDisabled;
      button.disabled=form.dataset.editLock==='blocked';
      if(button.disabled)button.dataset.lockDisabled='true';
    }
  });
}
document.addEventListener('astro:page-load', initialize);
