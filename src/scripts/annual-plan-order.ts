import {businessConfirm} from './business-dialog';

type Row={id:string;sectionKey:string;sortOrder:number};
type Gesture={row:HTMLElement;handle:HTMLButtonElement;original:string[];visible:string[];centres:number[];height:number;offset:number;pointerY:number;startY:number;pointerId?:number;capture?:HTMLElement;started:boolean;keyboard:boolean};
/** 矩阵中只移动既有整行；隐藏行仍占据原序位。保存与拖动是两件独立操作。 */
export function initializeAnnualOrder(rows:Row[],year:number,fingerprints:Record<string,string>){
 const abort=new AbortController(),{signal}=abort;
 let group:HTMLElement|null=null,original:string[]=[],dirty=false,busy=false,replaying=false;
 let gesture:Gesture|null=null,ghost:HTMLElement|null=null,settling:Animation|null=null,scrollFrame=0,animations:Animation[]=[],lastHandle:HTMLButtonElement|null=null;
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 const nodes=(section:HTMLElement)=>[...section.querySelectorAll<HTMLElement>(':scope > [data-row-id]')];
 const order=()=>group?nodes(group).map(row=>row.dataset.rowId!):[];
 const rect=(row:HTMLElement)=>row.querySelector<HTMLElement>('.section-cell')!.getBoundingClientRect();
 const message=(text:string)=>{if(group)group.querySelector<HTMLOutputElement>('[data-order-message]')!.textContent=text;};
 const announce=(text:string)=>{if(group)group.querySelector<HTMLOutputElement>('[data-order-announcement]')!.textContent=text;};
 function mark(){dirty=order().some((id,i)=>id!==original[i]);document.documentElement.dataset.unsaved=String(dirty);controls();}
 function render(ids:string[],animate=false){
  if(!group)return;
  const before=new Map(nodes(group).map(row=>[row.dataset.rowId!,rect(row).top]));
  animations.forEach(animation=>animation.cancel());animations=[];
  const elements=new Map(nodes(group).map(node=>[node.dataset.rowId,node]));for(const id of ids)group.append(elements.get(id)!);
  if(animate&&!reduced())for(const row of nodes(group)){
   if(row===gesture?.row)continue;
   const delta=(before.get(row.dataset.rowId!)??rect(row).top)-rect(row).top;
   if(Math.abs(delta)>.5)for(const cell of row.children)animations.push(cell.animate([{transform:`translateY(${delta}px)`},{transform:'none'}],{duration:180,easing:'cubic-bezier(.2,.8,.2,1)'}));
  }
 }
 function controls(){
  for(const section of document.querySelectorAll<HTMLElement>('[data-section]')){
   const count=nodes(section).filter(row=>!row.hidden).length,allowed=section.dataset.reorderable==='true';
   for(const handle of section.querySelectorAll<HTMLButtonElement>('[data-order-handle]')){handle.disabled=busy||!allowed||count<2;handle.title=count<2?'只有一条可见规划行，暂无需调整顺序':'拖动调整顺序；键盘按空格选中后用方向键移动';}
  }
  if(!group)return;const locked=busy||!!gesture||!!settling,show=dirty||!!gesture?.started||!!settling;
  const save=group.querySelector<HTMLButtonElement>('[data-save-order]')!,cancel=group.querySelector<HTMLButtonElement>('[data-cancel-order]')!;
  save.hidden=!show;cancel.hidden=!show;save.disabled=locked||!dirty;cancel.disabled=locked;
 }
 function activate(section:HTMLElement){
  group=section;original=order();dirty=false;message('');group.dataset.ordering='true';controls();
 }
 function startHandle(handle:HTMLButtonElement,keyboard:boolean,pointer?:PointerEvent){
  const section=handle.closest<HTMLElement>('[data-section]')!;
  if(group&&group!==section){
   if(dirty){void leave().then(ok=>{if(ok)handle.focus({preventScroll:true});});return;}
   end(false);
  }
  if(!group)activate(section);begin(handle,keyboard,pointer);
 }
 function clearVisuals(){
  cancelAnimationFrame(scrollFrame);settling?.cancel();settling=null;ghost?.remove();ghost=null;
  for(const row of document.querySelectorAll<HTMLElement>('.is-order-placeholder,.is-keyboard-order'))row.classList.remove('is-order-placeholder','is-keyboard-order');
  for(const handle of document.querySelectorAll<HTMLElement>('[data-order-handle][aria-pressed=true]'))handle.setAttribute('aria-pressed','false');
  document.body.classList.remove('annual-plan-sorting');
 }
 function end(restore:boolean){
  if(!group)return;stopGesture(false);clearVisuals();if(restore)render(original);
  delete group.dataset.ordering;
  for(const name of ['save','cancel'])group.querySelector<HTMLButtonElement>(`[data-${name}-order]`)!.hidden=true;
  animations.forEach(animation=>animation.cancel());animations=[];
  dirty=false;document.documentElement.dataset.unsaved='false';group=null;controls();
 }
 async function leave(){
  if(!group)return true;if(busy||gesture)return false;
  if(dirty&&!await businessConfirm('规划行顺序尚未保存，是否放弃这次调整？',{title:'离开顺序调整',confirmLabel:'放弃调整',cancelLabel:'继续调整'}))return false;
  message('');end(true);return true;
 }
 function begin(handle:HTMLButtonElement,keyboard:boolean,pointer?:PointerEvent){
  if(!group||busy||gesture)return;clearVisuals();animations.forEach(animation=>animation.cancel());animations=[];
  const row=handle.closest<HTMLElement>('[data-row-id]')!,bounds=rect(row),visible=nodes(group).filter(node=>!node.hidden);
  gesture={row,handle,original:order(),visible:visible.map(row=>row.dataset.rowId!),centres:visible.map(row=>{const box=rect(row);return box.top+scrollY+box.height/2;}),height:bounds.height,offset:(pointer?.clientY??bounds.top)-bounds.top,pointerY:pointer?.clientY??bounds.top,startY:pointer?.clientY??bounds.top,started:keyboard,keyboard};
  lastHandle=handle;handle.focus({preventScroll:true});message('');
  if(keyboard){row.classList.add('is-keyboard-order');handle.setAttribute('aria-pressed','true');announce('已选中规划行，使用上下方向键移动，空格或回车放下，Esc取消本次移动。');}
  else if(pointer){gesture.pointerId=pointer.pointerId;gesture.capture=group.closest<HTMLElement>('.matrix-shell')!;gesture.capture.setPointerCapture(pointer.pointerId);}
  controls();
 }
 function preview(index:number){
  const current=gesture;if(!current||!group)return;
  const visible=current.visible.filter(id=>id!==current.row.dataset.rowId);visible.splice(index,0,current.row.dataset.rowId!);
  const members=new Set(visible);let nextIndex=0;const ids=current.original.map(id=>members.has(id)?visible[nextIndex++]:id);
  const previous=order();if(ids.every((id,i)=>id===previous[i]))return;
  render(ids,true);mark();if(current.keyboard)current.handle.focus({preventScroll:true});
  announce(`${current.handle.dataset.rowName??'规划行'}，第${index+1}行，共${visible.length}行。`);
 }
 function makeGhost(current:Gesture){
  const box=rect(current.row),shell=group!.closest<HTMLElement>('.matrix-shell')!.getBoundingClientRect();
  ghost=document.createElement('div');ghost.className='annual-row-drag-overlay';ghost.setAttribute('aria-hidden','true');ghost.inert=true;
  const theme=getComputedStyle(current.row.querySelector<HTMLElement>('.timeline')!);for(const name of theme)if(name.startsWith('--'))ghost.style.setProperty(name,theme.getPropertyValue(name));
  Object.assign(ghost.style,{left:`${box.left}px`,top:`${box.top}px`,width:`${Math.min(shell.right,innerWidth-16)-box.left}px`,height:`${box.height}px`});
  for(const cell of current.row.children){
   const bounds=cell.getBoundingClientRect(),copy=cell.cloneNode(true) as HTMLElement,style=getComputedStyle(cell);
   copy.removeAttribute('id');copy.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
   Object.assign(copy.style,{padding:style.padding,justifyContent:style.justifyContent,position:'absolute',left:`${bounds.left-box.left}px`,top:'0',width:`${bounds.width}px`,height:`${box.height}px`,minHeight:'0',boxSizing:'border-box',gridColumn:'auto',zIndex:cell.classList.contains('timeline')?'0':'2'});copy.querySelector('[data-order-handle]')?.setAttribute('aria-pressed','true');ghost.append(copy);
  }
  document.body.append(ghost);current.row.classList.add('is-order-placeholder');controls();document.body.classList.add('annual-plan-sorting');current.handle.setAttribute('aria-pressed','true');
  if(!reduced())ghost.animate([{transform:'translateY(0)'},{transform:'translateY(-1px)'}],{duration:140,easing:'ease-out'});
 }
 function updatePointer(){
  const current=gesture;if(!current||current.keyboard||!group)return;
  if(!current.started){if(Math.abs(current.pointerY-current.startY)<5)return;current.started=true;makeGhost(current);scrollFrame=requestAnimationFrame(autoScroll);}
  const centre=current.pointerY+scrollY-current.offset+current.height/2;
  let index=0;while(index<current.centres.length-1&&centre>(current.centres[index]+current.centres[index+1])/2)index++;
  preview(index);
  const visible=nodes(group).filter(row=>!row.hidden),top=rect(visible[0]).top,bottom=rect(visible.at(-1)!).bottom;
  if(ghost)ghost.style.top=`${Math.max(top,Math.min(bottom-current.height,current.pointerY-current.offset))}px`;
 }
 function autoScroll(){
  const current=gesture;if(!current||!current.started||current.keyboard)return;
  const dy=current.pointerY<120?-Math.min(12,(120-current.pointerY)/5):current.pointerY>innerHeight-70?Math.min(12,(current.pointerY-innerHeight+70)/5):0;
  if(dy){const before=scrollY;scrollBy(0,dy);if(scrollY!==before)updatePointer();}
  scrollFrame=requestAnimationFrame(autoScroll);
 }
 function stopGesture(commit:boolean){
  const current=gesture;if(!current)return;gesture=null;cancelAnimationFrame(scrollFrame);
  if(current.pointerId!==undefined&&current.capture?.hasPointerCapture(current.pointerId))current.capture.releasePointerCapture(current.pointerId);
  if(!commit&&group)render(current.original,true);
  mark();document.body.classList.remove('annual-plan-sorting');current.handle.setAttribute('aria-pressed','false');
  announce(commit?'已放下，点击保存顺序后生效。':'已取消这次移动。');
  const finish=()=>{clearVisuals();if(group?.contains(current.row))current.handle.focus({preventScroll:true});controls();};
  if(commit&&ghost&&!reduced()){
   const delta=rect(current.row).top-Number.parseFloat(ghost.style.top);
   settling=ghost.animate([{transform:'translateY(-1px)'},{transform:`translateY(${delta}px)`}],{duration:180,easing:'cubic-bezier(.2,.8,.2,1)'});settling.onfinish=finish;
  }else finish();
  controls();
 }
 document.addEventListener('business:navigation-discard',()=>end(true),{signal});
 document.addEventListener('click',event=>{
  if(replaying||!group)return;
  const target=(event.target as Element).closest<HTMLElement>('[data-inspect-id],[data-open-new],[data-new-section],[data-edit-row],[data-edit-year],[data-copy-year],[data-filter]');
  if(!target)return;event.preventDefault();event.stopImmediatePropagation();void leave().then(ok=>{if(ok){replaying=true;target.click();replaying=false;}});
 },{capture:true,signal});
 document.addEventListener('pointerdown',event=>{
  const handle=(event.target as Element).closest<HTMLButtonElement>('[data-order-handle]');
  if(!handle||handle.disabled||busy||event.button!==0||!event.isPrimary)return;
  event.preventDefault();startHandle(handle,false,event);
 },{signal});
 document.addEventListener('pointermove',event=>{if(gesture?.pointerId===event.pointerId){gesture.pointerY=event.clientY;updatePointer();}},{signal});
 document.addEventListener('pointerup',event=>{if(gesture?.pointerId===event.pointerId)stopGesture(true);},{signal});
 document.addEventListener('pointercancel',event=>{if(gesture?.pointerId===event.pointerId)stopGesture(false);},{signal});
 document.addEventListener('lostpointercapture',event=>{if(gesture?.pointerId===(event as PointerEvent).pointerId)stopGesture(false);},{signal});
 window.addEventListener('blur',()=>stopGesture(false),{signal});window.addEventListener('resize',()=>stopGesture(false),{signal});
 document.addEventListener('keydown',event=>{
  const handle=(event.target as Element).closest<HTMLButtonElement>('[data-order-handle]');if(!handle||handle.disabled||busy)return;
  if(event.key==='Escape'&&gesture){event.preventDefault();stopGesture(false);return;}
  if(event.key===' '||event.key==='Enter'){event.preventDefault();if(!gesture)startHandle(handle,true);else if(gesture.keyboard)stopGesture(true);return;}
  if(!gesture?.keyboard||!group)return;
  if(event.key==='Tab'){stopGesture(false);return;}
  if(event.key==='ArrowUp'||event.key==='ArrowDown'){
   event.preventDefault();const visible=nodes(group).filter(row=>!row.hidden),index=visible.indexOf(gesture.row)+(event.key==='ArrowUp'?-1:1);
   if(index<0||index>=visible.length){announce(index<0?'已经是第一行。':'已经是最后一行。');return;}preview(index);
  }
 },{signal});
 document.addEventListener('click',event=>{
  const target=(event.target as Element).closest<HTMLButtonElement>('[data-save-order],[data-cancel-order]');if(!target)return;
  const section=target.closest<HTMLElement>('[data-section]')!;
  if(!group||section!==group||busy||gesture||settling)return;
  if(target.hasAttribute('data-cancel-order')){void leave().then(ok=>{if(ok)lastHandle?.focus({preventScroll:true});});return;}
  if(!dirty)return;busy=true;message('正在保存顺序…');controls();
  void(async()=>{
   try{
    const response=await fetch(`/api/operations-annual-plans/year/${year}/order`,{method:'PATCH',headers:{'Content-Type':'application/json','X-Business-Feedback':'local'},body:JSON.stringify({sectionKey:group!.dataset.section,orderedIds:order(),expectedFingerprint:fingerprints[group!.dataset.section!]})});
    const result=await response.json();if(!response.ok)throw new Error(result.message||'暂时无法保存顺序，请稍后再试。');
    if(response.status===202){message('顺序已提交管理员审核，通过后生效。');end(true);}
    else{render(result.orderedIds);fingerprints[group!.dataset.section!]=result.fingerprint;result.orderedIds.forEach((id:string,index:number)=>{const row=rows.find(row=>row.id===id);if(row)row.sortOrder=index;});message('顺序已保存');end(false);}
    lastHandle?.focus({preventScroll:true});
   }catch(error){message(error instanceof TypeError?'暂未收到顺序保存结果。请保留当前顺序，重新打开总周期规划核对后再提交。':error instanceof Error?error.message:'暂时无法保存顺序。当前调整已保留。');}
   finally{busy=false;controls();}
  })();
 },{signal});
 controls();document.addEventListener('annual:visibility-change',controls,{signal});
 document.addEventListener('astro:before-swap',()=>{end(true);abort.abort();},{once:true,signal});
}
