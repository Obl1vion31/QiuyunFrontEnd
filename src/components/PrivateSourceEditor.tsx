import {readableOperationError} from '../db/business-messages';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import type {MonthlyWorkspace} from '../db/monthly-workspace';
import {adjacentMonth,emptyCounts,type MonthlySourcePrivateData,type PromotionFollowupRow,type OrganicSourceKind,type PrivateCounts} from '../db/monthly-plan-types';
import {upgradePrivateSources,emptyMonthlySourceData,privateFields,followupFields,sourceKey,followupKey,attributionProblem,type PrivateSourceReference} from '../db/monthly-private-sources';
import {PrivateSourceResults,privateMoney,SourceFollowupOriginal} from './PrivateSourceResults';
import {LegacyPrivateRecords} from './MonthlyPrivatePanel';
import {MonthlyCostResults} from './MonthlyCostResults';
import WeeklyCardDetails from './WeeklyCardDetails';
import '../styles/private-source-editor.css';

type Outcome={consulted:number|null;converted:number|null};
type Allocation={key:string;current:Outcome;past:Array<Outcome&{id:string;sourceMonth:string}>;error:string};
type ReferenceState={rows:PrivateSourceReference[];status:'loading'|'ready'|'error';visible?:boolean};
const kinds:Array<{id:OrganicSourceKind;name:string}>=[{id:'post',name:'非推广帖'},{id:'renewal',name:'老客续费'},{id:'referral',name:'老生转介绍'}];
const names=['私域增加','课程意向','成交'];
const recorded=(row:Outcome)=>followupFields.some(field=>row[field]!==null);
const count=(value:number|null)=>value===null?'—':value.toLocaleString('zh-CN');
function Cross(){return <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m4 4 8 8M12 4l-8 8"/></svg>;}
function Chevron(){return <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m4 6 4 4 4-4"/></svg>;}
function Remove({label,onClick}:{label:string;onClick:()=>void}){return <button type="button" className="ps-remove" aria-label={label} title={label} onClick={onClick}><Cross/></button>;}
function NumberField({label,value,onChange,disabled=false,pending=false}:{label:string;value:number|null;onChange:(value:number|null)=>void;disabled?:boolean;pending?:boolean}){
 return <input type="number" min="0" step="1" inputMode="numeric" aria-label={label} value={value??''} disabled={disabled||pending} placeholder={pending?'待核对':undefined} onInput={e=>e.currentTarget.setCustomValidity('')} onInvalid={e=>e.currentTarget.setCustomValidity(label+'请填 0 或正整数，未知留空。')} onChange={e=>onChange(e.target.value===''?null:Number(e.target.value))}/>;
}
function Help({label,children}:{label:string;children:ReactNode}){return <span className="ps-help"><WeeklyCardDetails variant="info" label={label} boundary=".business-form-sheet" fitContent>{children}</WeeklyCardDetails></span>;}
function KindMenu({label,compact=false,onSelect}:{label:string;compact?:boolean;onSelect:(kind:OrganicSourceKind)=>void}){
 const panel=useRef<HTMLSpanElement>(null),popover={popover:'auto'};
 return <span className="ps-kind-menu" data-business-popover data-popover-kind="actions" data-popover-fit="" data-popover-boundary=".business-form-sheet">
  <button type="button" className={compact?'ps-source-kind':'business-action-secondary'} data-popover-trigger aria-expanded="false" aria-label={compact?label||'更改来源类型':undefined}>{!compact&&<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M8 3v10M3 8h10"/></svg>}{label}<Chevron/></button>
  <span ref={panel} className="ps-kind-options" data-popover-panel {...popover} role="group" aria-label="选择来源类型">{kinds.map(kind=><button type="button" key={kind.id} onClick={()=>{panel.current?.hidePopover();onSelect(kind.id);}}>{kind.name}</button>)}</span>
 </span>;
}
export default function PrivateSourceEditor({data,onSaved,summaryOnly=false}:{data:MonthlyWorkspace;admin:boolean;onSaved:()=>Promise<boolean>;summaryOnly?:boolean}){
 const [shell,setShell]=useState<HTMLDialogElement|null>(null),[draft,setDraft]=useState<MonthlySourcePrivateData>(emptyMonthlySourceData),[activeMonth,setActiveMonth]=useState(data.query.month);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[refreshPending,setRefreshPending]=useState(false),[opened,setOpened]=useState(false),[followupsOpen,setFollowupsOpen]=useState(false),[allocation,setAllocation]=useState<Allocation|null>(null);
 const [references,setReferences]=useState<Record<string,ReferenceState>>({});
 const dirty=useRef(false),allocationDirty=useRef(false),saving=useRef(false),epoch=useRef(0),revision=useRef(-1),cycle=useRef(0),opener=useRef<HTMLElement|null>(null),latest=useRef(data),requests=useRef(new Map<string,{controller:AbortController;timer:ReturnType<typeof setTimeout>}>());latest.current=data;
 const value=data.privateData,subjects=data.taxonomy.subjects;
 const purposeName=(subjectId:string,id:string)=>value.purposeCatalog?.[subjectId]?.find(p=>p.id===id)?.name??id;
 const subjectName=(subjectId:string)=>subjects.find(subject=>subject.id===subjectId)?.name??subjectId;
 const formLabel=(row:{subjectId:string;demand:string})=>subjectName(row.subjectId)+'·'+purposeName(row.subjectId,row.demand);
 function markDirty(){epoch.current++;dirty.current=true;setMessage('');document.documentElement.dataset.unsaved='true';}
 function clearRequests(){for(const request of requests.current.values()){request.controller.abort();clearTimeout(request.timer);}requests.current.clear();}
 useEffect(()=>{
  const dialog=document.getElementById('monthly-private-sheet') as HTMLDialogElement;setShell(dialog);dialog.setAttribute('data-dialog-cancel-managed','');
  const cancel=(event:Event)=>{event.preventDefault();void close();};dialog.addEventListener('cancel',cancel);void import('../scripts/business-popover');
  return()=>{dialog.removeEventListener('cancel',cancel);clearRequests();};
 },[]);
 async function finish(){cycle.current++;clearRequests();setOpened(false);const {closeBusinessDialog}=await import('../scripts/business-dialog');await closeBusinessDialog((shell??document.getElementById('monthly-private-sheet')) as HTMLDialogElement);opener.current?.focus({preventScroll:true});}
 async function close(){
  if(saving.current)return;
  if((dirty.current||allocationDirty.current)&&!await window.businessConfirm('私域月数据尚未保存，是否放弃修改？',{title:'关闭录入',confirmLabel:'放弃修改',cancelLabel:'继续编辑'}))return;
  dirty.current=false;allocationDirty.current=false;document.documentElement.dataset.unsaved='false';await finish();
 }
 async function open(target:HTMLElement){
  if(document.documentElement.dataset.unsaved==='true'&&!await window.businessConfirm('有尚未保存的输入，是否放弃？'))return;
  const current=latest.current;opener.current=target;clearRequests();cycle.current++;setMessage('');setRefreshPending(false);setAllocation(null);allocationDirty.current=false;
  const initial=upgradePrivateSources(current.privateData.sourceData??undefined);
  if(!current.privateData.sourceData){initial.promotion=current.privateData.promotionRows;const legacy=current.privateData.data;initial.note=legacy.note;if(legacy.rows.length||privateFields.some(field=>legacy.total[field]!==null)||legacy.note)initial.legacyRecord=structuredClone(legacy);}
  setDraft(initial);setActiveMonth(current.query.month);revision.current=current.privateData.revision;epoch.current=0;dirty.current=false;setFollowupsOpen(initial.followups.length>0);
  setReferences(Object.fromEntries([...new Set(initial.followups.map(row=>row.sourceMonth))].map(month=>[month,{status:'ready',rows:current.privateData.followupReferences.filter(row=>row.sourceMonth===month)}])));
  setOpened(true);(shell??document.getElementById('monthly-private-sheet') as HTMLDialogElement).showModal();
 }
 function readReference(month:string,retry=false){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>=activeMonth||requests.current.has(month)||!retry&&references[month])return;
  const requestCycle=cycle.current,controller=new AbortController();
  setReferences(current=>({...current,[month]:{status:'loading',rows:[]}}));
  const timer=setTimeout(()=>{if(cycle.current===requestCycle)setReferences(current=>({...current,[month]:{...current[month],visible:true}}));},500);
  requests.current.set(month,{controller,timer});
  void(async()=>{
   try{
    const response=await fetch('/api/monthly-private-data?'+new URLSearchParams({month:activeMonth,sourceMonth:month}),{signal:controller.signal,headers:{'X-Business-Feedback':'local'}});
    if(!response.ok)throw new Error('读取失败');
    const result=await response.json();if(result.sourceMonth!==month)throw new Error('来源月份已变化');
    if(cycle.current===requestCycle)setReferences(current=>({...current,[month]:{status:'ready',rows:result.rows}}));
   }catch{if(!controller.signal.aborted&&cycle.current===requestCycle)setReferences(current=>({...current,[month]:{status:'error',rows:[]}}));}
   finally{clearTimeout(timer);if(requests.current.get(month)?.controller===controller)requests.current.delete(month);}
  })();
 }
 const referenceMonths=[...new Set([...draft.followups.map(row=>row.sourceMonth),...(allocation?.past.map(row=>row.sourceMonth)??[])])].sort().join(',');
 useEffect(()=>{if(opened)for(const month of referenceMonths.split(',').filter(Boolean))readReference(month);},[opened,referenceMonths,activeMonth]);
 function reference(row:PromotionFollowupRow,field:'consulted'|'converted'){
  const state=references[row.sourceMonth];
  if(!state||state.status==='loading')return <small className="ps-reference-value">{field==='consulted'&&state?.visible?'正在读取原数…':'\u00a0'}</small>;
  if(state.status==='error')return <small className="ps-reference-value">{field==='consulted'?<button type="button" className="ps-text-action" aria-label="原有数量读取失败，点击重试" onClick={()=>readReference(row.sourceMonth,true)}>读取失败，重试</button>:'\u00a0'}</small>;
  return <SourceFollowupOriginal month={row.sourceMonth} field={field} reference={state.rows.find(ref=>followupKey(ref)===followupKey(row))}/>;
 }
 function updatePromotion(subjectId:string,demand:string,field:keyof PrivateCounts,newValue:number|null){markDirty();setDraft(current=>({...current,promotion:current.promotion.map(row=>row.subjectId===subjectId&&row.demand===demand?{...row,[field]:newValue}:row)}));}
 async function removePromotion(key:string){
  if(value.promotionFactKeys.includes(key))return;
  const row=draft.promotion.find(row=>sourceKey(row)===key)!;
  if((privateFields.some(field=>row[field]!==null)||draft.unassigned.some(row=>sourceKey(row)===key))&&!await window.businessConfirm('移除“'+formLabel(row)+'”及这行填写的人数？保存后生效。',{title:'移除来源',confirmLabel:'移除',cancelLabel:'保留来源'}))return;
  markDirty();setDraft(current=>({...current,promotion:current.promotion.filter(row=>sourceKey(row)!==key),unassigned:current.unassigned.filter(row=>sourceKey(row)!==key)}));
 }
 function addFollowup(){
  markDirty();setFollowupsOpen(true);const subjectId=subjects[0]?.id??'',demand=value.purposeCatalog[subjectId]?.[0]?.id??'';
  setDraft(current=>({...current,followups:[...current.followups,{id:crypto.randomUUID(),sourceMonth:adjacentMonth(activeMonth,-1),subjectId,demand,consulted:null,converted:null}]}));
 }
 async function changeFollowup(id:string,patch:Partial<PromotionFollowupRow>){
  setMessage('');
  const row=draft.followups.find(row=>row.id===id)!;const next={...row,...patch};
  if(draft.followups.some(other=>other.id!==id&&followupKey(other)===followupKey(next))){setMessage('这个来源月份、学科和推广大类已存在，请在已有行填写。');return;}
  const identityChanged=followupKey(row)!==followupKey(next);
  if(identityChanged&&recorded(row)&&!await window.businessConfirm('将这行已填的新增人数改记到新来源？',{title:'更换来源',confirmLabel:'更换来源',cancelLabel:'保留原来源'}))return;
  markDirty();setDraft(current=>({...current,followups:current.followups.map(value=>value.id===id?{...value,...patch}:value)}));
 }
 async function removeFollowup(id:string){
  const row=draft.followups.find(row=>row.id===id)!;
  if(recorded(row)&&!await window.businessConfirm('移除“'+row.sourceMonth+' · '+formLabel(row)+'”的本月新增人数？保存后生效。',{title:'移除往月后续',confirmLabel:'移除',cancelLabel:'保留来源'}))return;
  markDirty();setDraft(current=>({...current,followups:current.followups.filter(row=>row.id!==id)}));
 }
 function addOrganic(kind:OrganicSourceKind){
  const id=crypto.randomUUID();markDirty();setDraft(current=>({...current,nonPromotion:[...current.nonPromotion,{id,subjectId:subjects[0]?.id??'',source:kind==='post'?'':kinds.find(value=>value.id===kind)!.name,kind,...emptyCounts()}]}));
  requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[data-organic-row="'+id+'"] input')?.focus());
 }
 function updateOrganic(id:string,patch:Partial<MonthlySourcePrivateData['nonPromotion'][number]>){markDirty();setDraft(current=>({...current,nonPromotion:current.nonPromotion.map(row=>row.id===id?{...row,...patch}:row)}));}
 async function changeKind(id:string,kind:OrganicSourceKind){
  const row=draft.nonPromotion.find(row=>row.id===id)!;if(row.kind===kind)return;
  if(kind==='renewal'&&row.added!==null&&!await window.businessConfirm('改成老客续费后，这行私域增加人数将清空，意向和成交保留。',{title:'更改来源类型',confirmLabel:'改为老客续费',cancelLabel:'保留原来源'}))return;
  updateOrganic(id,{kind,source:kind==='post'?(row.kind==='post'||row.kind===null?row.source:''):kinds.find(value=>value.id===kind)!.name,...(kind==='renewal'?{added:null}:{})});
 }
 async function removeOrganic(id:string){
  const row=draft.nonPromotion.find(row=>row.id===id)!;
  if(privateFields.some(field=>row[field]!==null)&&!await window.businessConfirm('移除“'+(row.source||'此来源')+'”及本月填写人数？保存后生效。',{title:'移除来源',confirmLabel:'移除',cancelLabel:'保留来源'}))return;
  markDirty();setDraft(current=>({...current,nonPromotion:current.nonPromotion.filter(row=>row.id!==id)}));
 }
 function changeAllocation(next:Allocation){allocationDirty.current=true;document.documentElement.dataset.unsaved='true';setAllocation(next);}
 function cancelAllocation(){allocationDirty.current=false;setAllocation(null);document.documentElement.dataset.unsaved=dirty.current?'true':'false';}
 function confirmAllocation(){
  if(!allocation)return;const pending=draft.unassigned.find(row=>sourceKey(row)===allocation.key)!;
  if(allocation.past.some(row=>!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.sourceMonth)||row.sourceMonth>=activeMonth)){setAllocation({...allocation,error:'来源月份请选择'+activeMonth+'之前的月份。'});return;}
  const months=allocation.past.map(row=>row.sourceMonth);if(new Set(months).size!==months.length){setAllocation({...allocation,error:'同一来源月份只需填写一行。'});return;}
  const next:MonthlySourcePrivateData={...draft,promotion:draft.promotion.map(row=>sourceKey(row)===allocation.key?{...row,...allocation.current}:row),followups:[...draft.followups,...allocation.past.map(row=>({...row,subjectId:pending.subjectId,demand:pending.demand}))],unassigned:draft.unassigned.filter(row=>sourceKey(row)!==allocation.key)};
  const problem=attributionProblem(draft,next);if(problem){setAllocation({...allocation,error:problem});return;}
  markDirty();allocationDirty.current=false;setDraft(next);setAllocation(null);if(next.followups.length)setFollowupsOpen(true);
 }
 async function save(event:React.FormEvent){
  event.preventDefault();if(saving.current||refreshPending&&!dirty.current)return;
  if(allocation){setMessage('请先确认或取消当前的归属核对。');return;}
  saving.current=true;setBusy(true);setMessage('');const sentEpoch=epoch.current;let accepted=false;
  try{
   const response=await fetch('/api/monthly-private-data',{method:'PATCH',headers:{'Content-Type':'application/json','X-Business-Feedback':'local'},body:JSON.stringify({month:activeMonth,expectedRevision:revision.current,data:draft})});
   accepted=response.ok;const result=await response.json();if(!response.ok)throw new Error(result.message);
   revision.current=result.revision;
   if(epoch.current===sentEpoch){dirty.current=false;document.documentElement.dataset.unsaved='false';}
   const refreshed=await onSaved();
   if(!refreshed){setRefreshPending(true);setMessage('已保存，页面结果暂未更新。请点击“刷新结果”，无需再次保存。');}
   else if(epoch.current===sentEpoch){setRefreshPending(false);await finish();}
   else setMessage('本次数据已保存，还有新修改待保存。');
  }catch(error){setMessage((accepted||error instanceof TypeError||error instanceof SyntaxError?'暂未收到保存结果。请保留输入，先核对最新记录，再决定是否重新提交。':readableOperationError(error))+' 输入已保留。');}
  finally{saving.current=false;setBusy(false);}
 }
 async function retryRefresh(){
  if(saving.current)return;saving.current=true;setBusy(true);
  try{if(await onSaved()){setRefreshPending(false);if(!dirty.current)await finish();else setMessage('结果已刷新，还有新修改待保存。');}else setMessage('已保存，页面结果暂未更新。请重试刷新结果。');}
  finally{saving.current=false;setBusy(false);}
 }
 const currentRows=draft.promotion;
 return <section className="monthly-section" data-private-panel id="private-sources"><header><div><h2>私域来源与成本</h2><span className="monthly-status">{!value.sourceData?'待按来源补充':value.status==='complete'?'已录入':'部分录入'}</span></div><div className="monthly-actions"><button type="button" onClick={event=>void open(event.currentTarget)}>录入／更正</button></div></header>
  {!summaryOnly&&<MonthlyCostResults core={data.core}/>}
  {value.sourceData?<PrivateSourceResults key={data.query.month} value={value} previous={data.core.comparison?.privateData} summaryOnly collapsible/>:<LegacyPrivateRecords value={value}/>}
  {shell&&createPortal(<form className="business-form ps-source-form" onSubmit={save} data-guard-local-history><header className="dialog-head"><h2 id="monthly-private-title">{activeMonth} 私域人数</h2><button type="button" className="close-button" aria-label="关闭" disabled={busy} onClick={()=>void close()}>×</button></header><div className="sheet-body" data-popover-scroll-boundary>
   <p className="monthly-caption">未知留空，真实为零填 0。</p>
   <fieldset className="ps-edit-fields" disabled={busy||refreshPending}>
    <section className="ps-editor-group" aria-label="推广帖来源录入"><header><h3>推广帖来源</h3><Help label="推广来源填写说明">本月推广带来的客户填在“本月推广”；以前推广带来的客户继续产生意向或成交，选择具体来源月份后填写。相同课程重复咨询不重复增加意向人数。</Help></header>
     <h4 className="ps-subheading">本月推广</h4>
     <div className="ps-entry-scroll"><table className="ps-entry-table ps-current-entry"><thead><tr><th>学科</th><th>推广大类</th>{names.map(name=><th key={name}>{name}</th>)}<th aria-label="操作"/></tr></thead><tbody>{currentRows.map(row=>{
      const key=sourceKey(row),pending=draft.unassigned.some(value=>sourceKey(value)===key),spend=value.subjects.find(s=>s.id===row.subjectId)?.demands.find(d=>d.demand===row.demand)?.spend;
      return <tr key={key} data-promotion-row={key}><th scope="row">{subjectName(row.subjectId)}</th><td><strong>{purposeName(row.subjectId,row.demand)}</strong><small className="ps-source-cost" title={privateMoney(spend)}>消耗 {privateMoney(spend)}</small></td>{privateFields.map((field,i)=><td key={field}><NumberField label={formLabel(row)+names[i]} value={row[field]} pending={pending&&field!=='added'} onChange={newValue=>updatePromotion(row.subjectId,row.demand,field,newValue)}/></td>)}<td>{!value.promotionFactKeys.includes(key)&&<Remove label={'移除'+formLabel(row)} onClick={()=>void removePromotion(key)}/>}</td></tr>;
     })}{!currentRows.length&&<tr><td colSpan={6} className="ps-entry-empty">本月尚无已登记的推广来源</td></tr>}</tbody></table></div>
     {draft.unassigned.length>0&&<section className="ps-attribution"><header><h4>原有人数待核对</h4><Help label="为什么需要核对归属">以前的记录没有区分客户来自哪个推广月份。原数保留，核对后再按本月或具体来源月份计算。</Help></header>{draft.unassigned.map(row=><div className="ps-attribution-item" key={sourceKey(row)}><div><strong>{formLabel(row)}</strong><span>原课程意向 {count(row.consulted)} · 原成交 {count(row.converted)}</span></div><button type="button" className="business-action-secondary" disabled={allocation!==null} onClick={()=>setAllocation({key:sourceKey(row),current:{consulted:row.consulted===null?null:0,converted:row.converted===null?null:0},past:[],error:''})}>核对归属</button></div>)}
     {allocation&&<div className="ps-allocation" data-attribution-key={allocation.key}><h4>{formLabel(draft.unassigned.find(row=>sourceKey(row)===allocation.key)!)} · 核对归属</h4><div className="ps-entry-scroll"><table className="ps-entry-table ps-allocation-table"><thead><tr><th>来源月份</th><th>课程意向</th><th>成交</th><th aria-label="操作"/></tr></thead><tbody><tr><th>{activeMonth} 本月推广</th>{followupFields.map(field=><td key={field}><NumberField label={'本月推广'+(field==='consulted'?'课程意向':'成交')} value={allocation.current[field]} onChange={newValue=>changeAllocation({...allocation,current:{...allocation.current,[field]:newValue},error:''})}/></td>)}<td/></tr>{allocation.past.map(row=><tr key={row.id}><td><input type="month" lang="zh-CN" aria-label="核对来源月份" required max={adjacentMonth(activeMonth,-1)} value={row.sourceMonth} onInvalid={e=>e.currentTarget.setCustomValidity('请选择早于'+activeMonth+'的来源月份。')} onChange={e=>{e.currentTarget.setCustomValidity('');changeAllocation({...allocation,past:allocation.past.map(value=>value.id===row.id?{...value,sourceMonth:e.target.value}:value),error:''});}}/></td>{followupFields.map(field=><td key={field}><NumberField label={'核对'+row.sourceMonth+(field==='consulted'?'课程意向':'成交')} value={row[field]} onChange={newValue=>changeAllocation({...allocation,past:allocation.past.map(value=>value.id===row.id?{...value,[field]:newValue}:value),error:''})}/></td>)}<td><Remove label="移除这条分配" onClick={()=>changeAllocation({...allocation,past:allocation.past.filter(value=>value.id!==row.id),error:''})}/></td></tr>)}</tbody></table></div><div className="ps-inline-actions"><button type="button" className="ps-text-action" onClick={()=>changeAllocation({...allocation,past:[...allocation.past,{id:crypto.randomUUID(),sourceMonth:adjacentMonth(activeMonth,-1),consulted:0,converted:0}],error:''})}>添加一个来源月份</button><span/><button type="button" className="business-action-secondary" onClick={cancelAllocation}>取消核对</button><button type="button" className="business-action-primary" onClick={confirmAllocation}>确认归属</button></div>{allocation.error&&<p className="form-message" role="alert">{allocation.error}</p>}</div>}
     </section>}
     <details className="ps-followups-editor" open={followupsOpen} onToggle={e=>setFollowupsOpen(e.currentTarget.open)}><summary><span>往月推广后续</span><button type="button" className="business-action-secondary" onClick={e=>{e.preventDefault();e.stopPropagation();addFollowup();}}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M8 3v10M3 8h10"/></svg>记录往月后续</button></summary><div className="ps-followup-description"><Help label="往月推广后续的月份与人数">来源月份是这批客户最初来自哪月推广；原有数量只取该来源月份的记录，输入框填写当前录入月份的新增量。往月后续不增加私域人数，不重复计算以前费用。</Help><span>先选客户来自哪月推广，再填 {Number(activeMonth.slice(5))} 月新增的数量。</span></div><div className="ps-entry-scroll"><table className="ps-entry-table ps-followup-entry"><thead><tr><th>来源月份</th><th>学科</th><th>推广大类</th><th>新增课程意向</th><th>新增成交</th><th aria-label="操作"/></tr></thead><tbody>{draft.followups.map((row,index)=><tr key={row.id} data-followup-row={row.id}><td><input type="month" lang="zh-CN" aria-label={'往月后续第'+(index+1)+'条来源月份'} required max={adjacentMonth(activeMonth,-1)} value={row.sourceMonth} onInvalid={e=>e.currentTarget.setCustomValidity('请选择早于'+activeMonth+'的来源月份。')} onChange={e=>{e.currentTarget.setCustomValidity('');void changeFollowup(row.id,{sourceMonth:e.target.value});}}/></td><td><select aria-label={'往月后续第'+(index+1)+'条学科'} value={row.subjectId} onChange={e=>void changeFollowup(row.id,{subjectId:e.target.value,demand:value.purposeCatalog[e.target.value]?.[0]?.id??''})}>{subjects.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></td><td><select aria-label={'往月后续第'+(index+1)+'条推广大类'} value={row.demand} onChange={e=>void changeFollowup(row.id,{demand:e.target.value})}>{value.purposeCatalog[row.subjectId]?.map(purpose=><option key={purpose.id} value={purpose.id}>{purpose.name}</option>)}</select></td>{followupFields.map(field=><td key={field}><NumberField label={row.sourceMonth+'·'+formLabel(row)+(field==='consulted'?'新增课程意向':'新增成交')} value={row[field]} pending={draft.unassigned.some(pending=>sourceKey(pending)===sourceKey(row))} onChange={newValue=>void changeFollowup(row.id,{[field]:newValue})}/>{reference(row,field)}</td>)}<td><Remove label={'移除'+row.sourceMonth+'·'+formLabel(row)+'后续'} onClick={()=>void removeFollowup(row.id)}/></td></tr>)}{!draft.followups.length&&<tr><td colSpan={6} className="ps-entry-empty">有往月客户的后续意向或成交时，点击“记录往月后续”。</td></tr>}</tbody></table></div></details>
    </section>
    <section className="ps-editor-group" aria-label="非推广帖来源录入"><header><h3>非推广帖来源</h3><KindMenu label="添加来源" onSelect={addOrganic}/></header><div className="ps-entry-scroll"><table className="ps-entry-table ps-organic-entry"><thead><tr><th>学科</th><th>细分来源</th>{names.map(name=><th key={name}>{name}</th>)}<th aria-label="操作"/></tr></thead><tbody>{draft.nonPromotion.map((row,index)=><tr key={row.id} data-organic-row={row.id}><td><select aria-label={'非推广来源第'+(index+1)+'条学科'} value={row.subjectId} onChange={e=>updateOrganic(row.id,{subjectId:e.target.value})}>{subjects.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></td><td><div className="ps-source-identity">{row.kind==='renewal'||row.kind==='referral'?<KindMenu compact label={row.source} onSelect={kind=>void changeKind(row.id,kind)}/>:<><input required maxLength={160} aria-label={'非推广来源第'+(index+1)+'条细分来源'} placeholder="填写帖子来源" value={row.source} onInvalid={e=>e.currentTarget.setCustomValidity('请填写这条非推广帖来源的名称。')} onChange={e=>{e.currentTarget.setCustomValidity('');updateOrganic(row.id,{source:e.target.value});}}/><KindMenu compact label="" onSelect={kind=>void changeKind(row.id,kind)}/></>}{row.kind==='referral'&&<Help label="转介绍人数怎么填">私域增加填写老生介绍的人数。</Help>}</div></td>{privateFields.map((field,i)=><td key={field}>{row.kind==='renewal'&&field==='added'?<span className="ps-not-applicable" aria-label="老客续费不增加私域人数">—</span>:<NumberField label={(row.source||'新来源')+names[i]} value={row[field]} onChange={newValue=>updateOrganic(row.id,{[field]:newValue})}/>}</td>)}<td><Remove label={'移除来源 '+(row.source||'未命名')} onClick={()=>void removeOrganic(row.id)}/></td></tr>)}{!draft.nonPromotion.length&&<tr><td colSpan={6} className="ps-entry-empty">暂无非推广来源，可添加非推广帖、老客续费或老生转介绍。</td></tr>}</tbody></table></div></section>
    <label className="ps-note">备注<textarea value={draft.note} maxLength={2000} rows={2} onChange={e=>{markDirty();setDraft(current=>({...current,note:e.target.value}));}}/></label>
   </fieldset>
   {draft.legacyRecord&&<details className="ps-legacy"><summary>原有人数记录</summary><p>原私域增加 {count(draft.legacyRecord.total.added)} · 原课程意向 {count(draft.legacyRecord.total.consulted)} · 原成交 {count(draft.legacyRecord.total.converted)}</p></details>}
  </div><footer className="dialog-actions"><output role="status">{message}</output>{refreshPending&&<button type="button" disabled={busy} onClick={()=>void retryRefresh()}>刷新结果</button>}<button type="button" disabled={busy} onClick={()=>void close()}>{refreshPending?'关闭':'取消'}</button><button className="save-button" disabled={busy||refreshPending&&!dirty.current}>{busy?'保存中…':'保存'}</button></footer></form>,shell)}
 </section>;
}
