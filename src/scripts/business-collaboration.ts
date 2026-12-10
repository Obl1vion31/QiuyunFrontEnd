import {saveResultUnknownMessage,readableOperationError} from '../db/business-messages';
import {writeResources} from '../db/collaboration-resources';
import {realtimeEditingEnabled} from '../db/editing-policy';
import {businessConfirm} from './business-dialog';
type Lease={resource:string;token:string;expiresAt:string};
type Occupant={resource:string;own:boolean;name:string;role:string;revision:string;expiresAt:string;field:string|null};
type Presence={name:string;role:string;page:string;resource:string|null;field:string|null;visible:boolean};
type Scope={resource:string;label:string;element:HTMLElement};
type Control=HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement|HTMLButtonElement;
const state=window as typeof window&{__collaborationReady?:boolean};
export const shortName=(name:string)=>{const first=name.trim().split(/\s+/)[0]||name;return [...first].length>10?[...first].slice(0,10).join('')+'…':first;};
const overlaps=(a:string,b:string)=>a===b||a.startsWith(b+':')||b.startsWith(a+':')||a.startsWith('campaign:')&&b.includes(':'+a)||b.startsWith('campaign:')&&a.includes(':'+b);
if(realtimeEditingEnabled&&!state.__collaborationReady){
 state.__collaborationReady=true;
 const tabId=crypto.randomUUID(),baseFetch=window.fetch.bind(window),leases=new Map<string,Lease>(),aliases=new Map<string,string[]>(),sources=new Map<string,HTMLElement>(),pending=new Map<string,Promise<void>>(),lost=new Set<string>();
 let active:Scope|undefined,field:string|null=null,lastPresence=0,polling=false,occupants:Occupant[]=[],confirming=false;
 let pollVersion=0,pageVersion=0,leaseVersion=0,releasing:Promise<void>=Promise.resolve(),renewing:Promise<void>|undefined,resuming:Promise<void>|undefined;
 const requests=new Map<AbortController,string>();
 const cancelBackgroundReads=()=>{for(const [controller,method]of requests)if(['GET','PATCH','PUT'].includes(method))controller.abort();};
 const page=()=>location.pathname.split('/').at(-1)!;
 const admin=()=>document.querySelector<HTMLElement>('[data-user-role]')?.dataset.userRole==='admin';
 const visible=(element:HTMLElement)=>element.isConnected&&element.dataset.collaborationActive!=='false'&&!element.closest('[hidden],dialog:not([open]),astro-island[ssr]')&&element.getClientRects().length>0;
 const json=async(path:string,method:string,body?:unknown,keepalive=false)=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(new DOMException('编辑连接超时，请重试。','TimeoutError')),10000);requests.set(controller,method);
  try{const res=await baseFetch(path,{method,keepalive,signal:controller.signal,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await res.json();if(!res.ok)throw Object.assign(new Error(data.message??'协作服务暂时不可用'),{status:res.status});return data;}
  finally{clearTimeout(timeout);requests.delete(controller);}
 };
 const fieldName=(node:Element)=>(node.getAttribute('aria-label')??node.closest('label')?.childNodes[0]?.textContent??node.getAttribute('name')??'字段').trim().slice(0,80);
 const isField=(node:Element)=>node.matches('input:not([type=hidden]):not([type=search]):not([readonly]),textarea:not([readonly]),select');
 const scopeElement=(node:Element)=>node.closest<HTMLElement>('[data-collaboration-resource]') ??
  (node instanceof HTMLButtonElement?node.form?.closest<HTMLElement>('[data-collaboration-resource]'):null);
 function scopeFor(node:Element):Scope|undefined{
  const element=scopeElement(node);
  if(!element?.dataset.collaborationResource||element.dataset.collaborationActive==='false'||element.closest('astro-island[ssr]'))return;
  return {resource:element.dataset.collaborationResource,label:element.dataset.collaborationLabel??'当前记录',element};
 }
 const scopes=()=>[...document.querySelectorAll<HTMLElement>('[data-collaboration-resource]')].filter(visible).map(element=>scopeFor(element)!);
  const observers=()=>[...document.querySelectorAll<HTMLElement>('[data-collaboration-observe]')].filter(visible);
  const renderObservers=()=>{for(const element of observers()){
   const owner=occupants.find(row=>!row.own&&overlaps(row.resource,element.dataset.collaborationObserve!));
   const action=element.querySelector<HTMLButtonElement>('[data-collaboration-action]');if(!action)continue;
   action.dataset.idleLabel??=action.textContent??'';action.dataset.idleAria??=action.getAttribute('aria-label')??action.dataset.idleLabel;
   element.toggleAttribute('data-record-occupied',!!owner);
   action.textContent=owner?`${shortName(owner.name)} · 编辑中`:action.dataset.idleLabel;
   action.title=owner?`${owner.name} 正在编辑${owner.field?' · '+owner.field:''}`:'';
   action.setAttribute('aria-label',owner?`${action.dataset.idleAria}；${action.title}`:action.dataset.idleAria);
  }};
 const isLost=(resource:string)=>[...lost].some(key=>overlaps(key,resource));
 const renderRelated=(resource:string)=>{for(const scope of scopes())if(overlaps(scope.resource,resource))render(scope);renderObservers();};
 const remote=(scope:Scope)=>occupants.filter(row=>!row.own&&overlaps(row.resource,scope.resource));
 const controls=(scope:Scope)=>{
  const nested=scope.element.querySelectorAll<Control>('input:not([type=hidden]):not([type=search]):not([readonly]),textarea:not([readonly]),select,button');
  const associated=scope.element instanceof HTMLFormElement?Array.from(scope.element.elements).filter(
   (node):node is HTMLButtonElement=>node instanceof HTMLButtonElement&&!scope.element.contains(node)
  ):[];
  return [...nested,...associated].filter(node=>{
   if(scopeElement(node)!==scope.element||node.matches('[data-editor-badge]'))return false;
   return !(node instanceof HTMLButtonElement)||!node.matches('[data-close-inspector],[data-close-publication],[data-close-dialog],.close-button')&&!/取消|关闭|返回|查看|资料/.test(node.textContent??'');
  });
 };
 const disable=(scope:Scope,blocked:boolean)=>{
  for(const node of controls(scope)){
   if(blocked&&!node.disabled){node.dataset.lockDisabled='true';node.disabled=true;}
   if(!blocked&&node.dataset.lockDisabled){delete node.dataset.lockDisabled;node.disabled=false;}
  }
 };
 const owned=(scope:Scope)=>{const keys=aliases.get(scope.resource);return !!keys?.length&&keys.every(key=>leases.has(key)&&Date.parse(leases.get(key)!.expiresAt)>Date.now());};
 function render(scope:Scope){
  const rows=remote(scope),blocked=rows.length>0||isLost(scope.resource);
  disable(scope,blocked);
  scope.element.dataset.editLock=blocked?'blocked':pending.has(scope.resource)?'pending':owned(scope)?'owned':'available';
  let badge=scope.element.querySelector<HTMLButtonElement>(':scope > [data-editor-badge]');
  if(!blocked){badge?.remove();return;}
  if(!badge){badge=document.createElement('button');badge.type='button';badge.dataset.editorBadge='';badge.className='editor-badge';scope.element.append(badge);badge.addEventListener('click',()=>void reclaim(scope));}
  const row=rows[0];badge.textContent=row?shortName(row.name):'重新取得';badge.title=row?`${row.name} 正在编辑 · 重新取得编辑权`:'输入已保留，重新取得编辑权';badge.setAttribute('aria-label',badge.title);
  const target=row?.field?[...scope.element.querySelectorAll<Control>('input,textarea,select')].find(node=>fieldName(node)===row.field):undefined;
  badge.classList.remove('editor-badge--dot');
   if(target){const box=target.getBoundingClientRect(),root=scope.element.getBoundingClientRect();if(badge.getBoundingClientRect().width>box.width-12)badge.classList.add('editor-badge--dot');badge.style.top=`${Math.max(2,box.top-root.top+scope.element.scrollTop-8)}px`;badge.style.right=`${Math.max(4,root.right-box.right)}px`;badge.dataset.remoteField='true';}
  else{badge.style.top='2px';badge.style.right='6px';delete badge.dataset.remoteField;}
 }
 const markLost=(key:string)=>{
  leases.delete(key);
  for(const [raw,keys]of aliases)if(keys.includes(key)){lost.add(raw);const element=sources.get(key);if(element)render({resource:raw,label:element.dataset.collaborationLabel??'当前记录',element});}
  lost.add(key);renderRelated(key);
 };
 const release=async(keys:string[],keepalive=false)=>{
  const tokens=Object.fromEntries(keys.flatMap(key=>leases.has(key)?[[key,leases.get(key)!.token]]:[]));
  if(keys.length)leaseVersion++;
  for(const key of keys){const element=sources.get(key);if(element)delete element.dataset.editEntered;leases.delete(key);sources.delete(key);}
  for(const [raw,values]of aliases)if(values.some(key=>keys.includes(key))){aliases.delete(raw);if(active?.resource===raw){active=undefined;field=null;}}
  if(keys.length){releasing=releasing.then(()=>json('/api/collaboration/locks','DELETE',{tabId,resources:keys,tokens},keepalive)).catch(()=>{/* 关闭页失联时由现有租约到期释放。 */});await releasing;for(const key of keys)renderRelated(key);}
 };
 async function ensure(scope:Scope,takeover?:Record<string,string>,resuming=false){
  if(isLost(scope.resource)&&takeover===undefined)throw new Error('当前输入已保留，请重新取得编辑权。');
  if(owned(scope)&&takeover===undefined)return;
  const running=pending.get(scope.resource);if(running){await running;if(owned(scope))return;}
  resuming ||= !!aliases.get(scope.resource)?.some(key=>leases.has(key)&&Date.parse(leases.get(key)!.expiresAt)<=Date.now());
  // 取锁期间允许本地输入；写请求仍等待本次租约，真正占用或失锁才禁用。
  const task=(async()=>{
   await releasing;const enteredPage=pageVersion;
   const result=await json('/api/collaboration/locks','POST',{tabId,resources:[scope.resource],...(takeover===undefined?{}:{takeover})});
   if(enteredPage!==pageVersion||!visible(scope.element)||scope.element.dataset.collaborationResource!==scope.resource){await json('/api/collaboration/locks','DELETE',{tabId,resources:result.leases.map((lease:Lease)=>lease.resource),tokens:Object.fromEntries(result.leases.map((lease:Lease)=>[lease.resource,lease.token]))});return;}
   leaseVersion++;const keys:string[]=[];for(const lease of result.leases as Lease[]){leases.set(lease.resource,lease);sources.set(lease.resource,scope.element);lost.delete(lease.resource);keys.push(lease.resource);}
   aliases.set(scope.resource,keys);
   if(takeover!==undefined||resuming){const updates:Promise<unknown>[]=[];scope.element.dispatchEvent(new CustomEvent('business:edit-reclaimed',{bubbles:true,detail:{waitUntil:(task:Promise<unknown>)=>updates.push(task)}}));try{await Promise.all(updates);if(!scope.element.isConnected){const replacement=scopes().find(next=>next.resource===scope.resource);if(replacement){scope.element=replacement.element;for(const key of keys)sources.set(key,scope.element);}else{await release(keys);return;}}}catch(error){lost.add(scope.resource);await release(keys);render(scope);throw error;}}
   for(const key of lost)if(overlaps(key,scope.resource))lost.delete(key);occupants=occupants.filter(row=>!keys.some(key=>overlaps(key,row.resource)));render(scope);
  })().finally(()=>{pending.delete(scope.resource);if(scope.element.dataset.collaborationResource===scope.resource)render(scope);renderRelated(scope.resource);});pending.set(scope.resource,task);return task;
 }
 async function reclaim(scope:Scope){
  if(confirming)return;confirming=true;
  try{
   await poll();const rows=remote(scope),owner=rows[0];
   const message=`${owner?shortName(owner.name)+' 正在编辑中，请确认情况。\n':''}是否已确认重新取得编辑权？`;
   if(!await businessConfirm(message,{title:'重新取得编辑权',confirmLabel:'确认取得',cancelLabel:'取消'}))return;
   await ensure(scope,Object.fromEntries(rows.map(row=>[row.resource,row.revision])));
   const first=controls(scope).find(node=>isField(node)&&!node.matches(':disabled'));first?.focus({preventScroll:true});
  }catch(error){await businessConfirm(readableOperationError(error,'暂时无法取得编辑权，请保留当前输入，稍后重试。'),{title:'未取得编辑权',confirmLabel:'知道了',cancelLabel:'返回'});await poll();}
  finally{confirming=false;}
 }
 function discover(){
  for(const form of document.querySelectorAll<HTMLFormElement>('form:not([data-collaboration-resource])')){
   if(form.closest('[data-post-lookup]'))continue;
   const data=new FormData(form),id=form.dataset.scheduleId||data.get('recordId')||data.get('scheduleId');
   const resource=form.dataset.accountPermissions?`account:${form.dataset.accountPermissions}`:id?`schedule:${id}`:'';
   if(resource){form.dataset.collaborationResource=resource;form.dataset.collaborationLabel=document.querySelector('.business-toolbar__title strong')?.textContent??'当前记录';}
  }
 }
 const position=async(force=false)=>{
  if(page()==='annual-plan'||!document.querySelector('.business-console-frame'))return;
  if(!force&&Date.now()-lastPresence<1000)return;lastPresence=Date.now();
  const meeting=new URL(location.href).searchParams.get('meeting');
  const resource=meeting?`meeting:${meeting}:version:${document.querySelector<HTMLElement>('[data-meeting-presence]')?.dataset.meetingVersion??'draft'}`:active?.resource??null;
  try{await json('/api/collaboration/presence','PUT',{tabId,page:page(),resource,field:active&&owned(active)?field:null,label:active?.label.slice(0,120)??null,visible:!document.hidden});}catch{/* 位置读取不改变业务写入保护。 */}
 };
 async function poll(force=false){
  if(polling&&!force||!document.querySelector('.business-console-frame'))return;polling=true;const enteredPoll=++pollVersion,enteredPage=pageVersion;
  try{
   discover();await release([...sources].filter(([key,element])=>!visible(element)||!aliases.get(element.dataset.collaborationResource??'')?.includes(key)).map(([key])=>key));
   if(active&&!visible(active.element)){active=undefined;field=null;}
   await position();if(document.hidden||enteredPage!==pageVersion)return;
   const current=scopes(),query=new URLSearchParams({tabId}),meetingId=new URL(location.href).searchParams.get('meeting');for(const resource of new Set([...current.map(scope=>scope.resource),...observers().map(element=>element.dataset.collaborationObserve!),...(meetingId?[`meeting:${meetingId}`]:[])]))query.append('resource',resource);
   const beforeRead=leaseVersion,result=await json('/api/collaboration/locks?'+query,'GET');
   if(enteredPage!==pageVersion||enteredPoll!==pollVersion||beforeRead!==leaseVersion)return;occupants=result.rows;
   for(const keys of aliases.values())for(const key of keys)if(leases.has(key)&&occupants.some(row=>!row.own&&overlaps(row.resource,key)))markLost(key);
   if([...leases.values()].some(lease=>Date.parse(lease.expiresAt)<=Date.now()))void renew().catch(()=>{});
   for(const scope of current)render(scope);renderObservers();
   if(admin()){
    const {rows}=await json('/api/collaboration/presence','GET') as {rows:Presence[]};
    const modules:Record<string,string>={'operations-schedule':'schedule','daily-promotion-review':'daily-promotion'};
    for(const link of document.querySelectorAll<HTMLElement>('[data-module-id]')){
     const people=rows.filter(row=>row.visible&&(modules[row.page]??row.page)===link.dataset.moduleId),names=[...new Set(people.map(row=>row.name))];let badge=link.querySelector<HTMLElement>('[data-presence-badge]');
     link.toggleAttribute('data-has-presence',names.length>0);if(!names.length){badge?.remove();continue;}
     if(!badge){badge=document.createElement('span');badge.dataset.presenceBadge='';badge.className='presence-badge';link.append(badge);}badge.textContent=names.length===1?shortName(names[0]):`${names.length}人`;badge.title=names.join('、');
    }
   }
   const meeting=new URL(location.href).searchParams.get('meeting'),summary=document.querySelector<HTMLElement>('[data-meeting-presence]');
   if(meeting&&summary){
    const {rows}=await json('/api/collaboration/presence?meeting='+meeting,'GET') as {rows:Presence[]};
    const editorNames=[...new Set(occupants.filter(row=>row.resource===`meeting:${meeting}`).map(row=>shortName(row.name)))];
    const viewers=[...new Set(rows.filter(row=>row.visible&&row.resource===`meeting:${meeting}:version:${summary.dataset.meetingVersion??'draft'}`).map(row=>shortName(row.name)))].filter(name=>!editorNames.includes(name));
    summary.textContent=[editorNames.length?'正在编辑：'+editorNames.join('、'):'',viewers.length?'正在查看：'+viewers.join('、'):''].filter(Boolean).join('　');
   }
  }finally{if(enteredPoll===pollVersion)polling=false;}
 }
 async function start(scope:Scope,node?:Element){
  active=scope;field=node&&isField(node)?fieldName(node):null;
  try{await ensure(scope);await position(true);}catch(error){if(error instanceof DOMException&&error.name==='AbortError')return;await poll().catch(()=>{});render(scope);if(!remote(scope).length&&!(error instanceof Error&&'status' in error&&error.status===409))document.dispatchEvent(new CustomEvent('business:operation-receipt',{detail:{message:readableOperationError(error,'暂时无法取得编辑权，请保留当前输入，稍后重试。')}}));}
 }
 document.addEventListener('focusin',event=>{const node=event.target as Element;if(!isField(node)||node.matches(':disabled'))return;discover();const scope=scopeFor(node);if(scope)void start(scope,node);});
 document.addEventListener('beforeinput',event=>{const node=event.target as Element,scope=scopeFor(node);if(!scope||!isField(node))return;if(remote(scope).length||isLost(scope.resource)){event.preventDefault();return;}if(!owned(scope))void start(scope,node);},true);
 document.addEventListener('pointerdown',event=>{
  const node=event.target as Element,scope=scopeFor(node);if(!scope||node.closest('[data-editor-badge]'))return;
  const blocked=remote(scope).length||isLost(scope.resource);
  if(blocked){const hit=controls(scope).some(control=>{const box=control.getBoundingClientRect();return event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom;});if(hit){event.preventDefault();event.stopImmediatePropagation();void reclaim(scope);}}
  else if(isField(node)&&!owned(scope))void start(scope,node);
 },true);
 document.addEventListener('focusout',()=>queueMicrotask(()=>{if(!(document.activeElement instanceof Element)||!isField(document.activeElement)){field=null;void position(true);}}));
 const refresh=()=>queueMicrotask(()=>void (async()=>{for(const element of document.querySelectorAll<HTMLElement>('[data-collaboration-active="false"]')){delete element.dataset.editEntered;element.querySelector(':scope > [data-editor-badge]')?.remove();disable({resource:element.dataset.collaborationResource!,label:'',element},false);}discover();await poll();for(const scope of scopes())if((scope.element.matches('[data-weekly-report]')||scope.element.matches('[data-collaboration-active="true"]')||scope.element.matches('[data-review-form]')&&new URL(location.href).searchParams.get('view')!=='history'&&!!scope.element.closest('[data-inspector].is-open'))&&!scope.element.dataset.editEntered&&!isLost(scope.resource)&&!remote(scope).length){scope.element.dataset.editEntered='true';await start(scope);}})().catch(()=>{}));
 for(const name of ['business:editing-scope-change','business:inspector-selection','business:inspector-render','business:publication-opened'])document.addEventListener(name,refresh);
 document.addEventListener('close',refresh,true);
  document.addEventListener('astro:hydrate',refresh,true);
 window.fetch=async(input,init)=>{
  const target=new URL(input instanceof Request?input.url:String(input),location.href),method=String(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
  if(target.origin!==location.origin||!target.pathname.startsWith('/api/')||target.pathname.startsWith('/api/collaboration/')||['GET','HEAD','OPTIONS'].includes(method))return baseFetch(input,init);
  let data:Record<string,unknown>={};const body=init?.body;
  if(body instanceof FormData)data=Object.fromEntries(body.entries());else if(typeof body==='string'){try{data=JSON.parse(body);}catch{return baseFetch(input,init);}}else if(input instanceof Request){try{data=input.headers.get('content-type')?.includes('application/json')?await input.clone().json():Object.fromEntries((await input.clone().formData()).entries());}catch{return baseFetch(input,init);}}
  const resources=writeResources(target.pathname,method,data);if(!resources.length)return baseFetch(input,init);
 let acquired:string[]=[],submitted=false;
  try{
   if(resuming)await resuming;
   if([...leases.values()].some(lease=>Date.parse(lease.expiresAt)<=Date.now()))await renew();
   await releasing;
   await Promise.all([...pending].filter(([resource])=>resources.some(key=>overlaps(resource,key))).map(([,task])=>task));
   if(resources.some(resource=>[...lost].some(key=>overlaps(key,resource))))throw new Error('当前输入已保留，请重新取得编辑权。');
   // 可见编辑器的输入和保存共用取锁任务，避免保存释放后迟到的取锁回执复活旧凭证。
   await Promise.all(scopes().filter(scope=>resources.some(resource=>resource===scope.resource||resource.startsWith(scope.resource+':'))).map(scope=>ensure(scope)));
   // 子字段租约不能覆盖整篇操作；campaign别名只接受对应的完整租约。
   const missing=resources.filter(resource=>![...leases.values()].some(lease=>lease.resource===resource||resource.startsWith(lease.resource+':')||resource.startsWith('campaign:')&&lease.resource.endsWith(':'+resource)));
   if(missing.length){leaseVersion++;const result=await json('/api/collaboration/locks','POST',{tabId,resources:missing});for(const lease of result.leases as Lease[]){leases.set(lease.resource,lease);acquired.push(lease.resource);}}
   const used=[...leases.keys()].filter(key=>resources.some(resource=>overlaps(key,resource))),sent=new Map(leases),enteredPage=pageVersion;
   const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));headers.set('X-Edit-Tab',tabId);headers.set('X-Edit-Leases',JSON.stringify(Object.fromEntries([...leases].map(([key,value])=>[key,value.token]))));
   submitted=true;const response=await baseFetch(input,{...init,headers});
   const current=enteredPage===pageVersion?used.filter(key=>leases.get(key)?.token===sent.get(key)?.token):[];
   if(response.ok)await release(current);else if(response.status===409){const result=await response.clone().json().catch(()=>null);if(result?.message?.includes('编辑权限已失效'))for(const key of current)markLost(key);}
   for(const scope of scopes())render(scope);
   return response;
  }catch(error){await release(acquired.filter(key=>!sources.has(key)));return Response.json({code:'EDIT_CONFLICT',message:readableOperationError(error,submitted?saveResultUnknownMessage:'暂时无法取得编辑权，本次修改尚未提交。请保留当前输入，稍后再试。')},{status:409});}
 };
 setInterval(()=>void poll().catch(()=>{}),3000);
 async function renew(){
  if(renewing)return renewing;if(!leases.size)return;
  const sent=new Map(leases),enteredPage=pageVersion;
  const task=(async()=>{
   const result=await json('/api/collaboration/locks','PATCH',{tabId,tokens:Object.fromEntries([...sent].map(([key,value])=>[key,value.token]))});
   if(enteredPage!==pageVersion)return;
   for(const lease of result.leases as Lease[])if(leases.get(lease.resource)?.token===sent.get(lease.resource)?.token)leases.set(lease.resource,lease);
   for(const key of result.lost as string[]){
    const previous=sent.get(key);if(!previous||leases.get(key)?.token!==previous.token)continue;
    const element=sources.get(key),scope=element&&scopeFor(element);
    if(Date.parse(previous.expiresAt)>Date.now()||!scope||remote(scope).length){markLost(key);continue;}
    // 到期只重新申请空闲对象；已被接管的凭证不能自动夺回，业务指纹仍须核对。
    leases.delete(key);
    try{await ensure(scope,undefined,true);}catch(error){if(error instanceof Error&&'status'in error&&error.status===409)markLost(key);throw error;}
   }
  })().finally(()=>{if(renewing===task)renewing=undefined;});renewing=task;return task;
 }
 const resume=()=>{if(resuming)return resuming;const task=(async()=>{cancelBackgroundReads();if(renewing)await renewing.catch(()=>{});await renew().catch(()=>{});await poll(true).catch(()=>{});refresh();})().finally(()=>{if(resuming===task)resuming=undefined;});resuming=task;return task;};
 setInterval(()=>void renew().catch(()=>{}),15000);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelBackgroundReads();void position(true);if(!document.hidden)resume();});
 window.addEventListener('blur',cancelBackgroundReads);
 const leave=()=>{pageVersion++;renewing=undefined;for(const scope of scopes())delete scope.element.dataset.editEntered;active=undefined;field=null;occupants=[];lost.clear();};
 document.addEventListener('astro:before-swap',()=>{if(page()!=='annual-plan')void json('/api/collaboration/presence','PUT',{tabId,page:page(),resource:null,field:null,label:null,visible:false}).catch(()=>{});leave();void release([...leases.keys()]);});
 window.addEventListener('focus',resume);
 window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
 document.addEventListener('astro:page-load',refresh);
 window.addEventListener('resize',()=>{for(const scope of scopes())render(scope);});
 document.addEventListener('scroll',()=>{for(const scope of scopes())if(remote(scope).length)render(scope);},true);
 window.addEventListener('pagehide',()=>{leave();void release([...leases.keys()],true);});
 refresh();
}
