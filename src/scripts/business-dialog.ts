import { navigate } from 'astro:transitions/client';

export type ConfirmOptions = { title?:string; confirmLabel?:string; cancelLabel?:string; dismissible?:boolean; danger?:boolean };
declare global { interface Window { businessConfirm:typeof businessConfirm; businessDateTime:(value:Date|string)=>string;__businessHistoryPop?:(event:PopStateEvent)=>boolean;__businessConfirmedReload?:boolean } }
/** 用户已确认放弃当前页输入，避免刷新时重复出现原生离开确认。 */
export function reloadBusinessPage(){
  window.__businessConfirmedReload=true;
  document.dispatchEvent(new Event('business:navigation-discard'));
  document.documentElement.dataset.unsaved='false';
  // 他人完成复盘后记录可能已离开当前队列，刷新时退出过期详情，保留列表筛选。
  const parameter=document.querySelector<HTMLElement>('[data-inspector].is-open')?.dataset.inspectorParameter;
  if(parameter){const url=new URL(location.href);url.searchParams.delete(parameter);history.replaceState(history.state,'',url);}
  location.reload();
}
let pending: Promise<boolean> | undefined;
/** 同一时刻只显示一次确认；取消不会改变调用方的输入和选择。 */
export function businessConfirm(message:string, options:ConfirmOptions = {}):Promise<boolean> {
  if (pending) return Promise.resolve(false);
  const source=document.activeElement as HTMLElement|null;
  const dialog=document.querySelector<HTMLDialogElement>('[data-business-confirm]')!;
  dialog.querySelector('[data-confirm-title]')!.textContent=options.title??'未保存的修改';
  dialog.querySelector('[data-confirm-message]')!.textContent=message;
  const cancel=dialog.querySelector<HTMLButtonElement>('[data-confirm-cancel]')!;
  const accept=dialog.querySelector<HTMLButtonElement>('[data-confirm-accept]')!;
  cancel.textContent=options.cancelLabel??'继续编辑'; accept.textContent=options.confirmLabel??'放弃修改';
  cancel.hidden=options.dismissible===false;
  dialog.toggleAttribute('data-confirm-danger', options.danger === true);
  pending=new Promise<boolean>(resolve=>{
    const finish=async(value:boolean)=>{
      dialog.removeEventListener('cancel',onCancel);cancel.onclick=null;accept.onclick=null;
      await closeBusinessDialog(dialog);
      dialog.removeAttribute('data-confirm-danger');
      pending=undefined;
      if(source?.isConnected)source.focus({preventScroll:true});resolve(value);
    };
    const onCancel=(event:Event)=>{event.preventDefault();if(options.dismissible!==false)void finish(false);};
    dialog.addEventListener('cancel',onCancel);cancel.onclick=()=>void finish(false);accept.onclick=()=>void finish(true);
    dialog.showModal();(options.dismissible===false?accept:cancel).focus({preventScroll:true});
  });
  return pending;
}
window.businessConfirm=businessConfirm;
// 给本地选择与 Astro 导航共用的历史条目编号，取消后回到原条目，不裁掉前进历史。
let historyPosition=Number(history.state?.businessPosition??0);
let historyLocation=new URL(location.href);
const pushHistory=history.pushState.bind(history),replaceHistory=history.replaceState.bind(history);
replaceHistory({...history.state,businessPosition:historyPosition},'');
history.pushState=(state,unused,url)=>{historyPosition++;pushHistory({...state,businessPosition:historyPosition},unused,url);historyLocation=new URL(location.href);};
history.replaceState=(state,unused,url)=>{replaceHistory({...state,businessPosition:historyPosition},unused,url);historyLocation=new URL(location.href);};
let restoringHistory=false;
window.__businessHistoryPop=event=>{
  const destination=new URL(location.href),position=Number(event.state?.businessPosition);
  if(restoringHistory){restoringHistory=false;event.stopImmediatePropagation();return true;}
  const pane=document.querySelector<HTMLElement>('[data-inspector-ready=true]');
  const localOnly=()=>{
    if(!pane?.dataset.inspectorParameter||document.querySelector(':is([data-meeting-change-form],[data-guard-local-history])[data-dirty=true]'))return false;
    // 只读详情选择可保留页内草稿；已打开的编辑弹层仍由原离开保护接管。
    if(document.querySelector('dialog[open]:not([data-business-confirm]):not([data-inspector-modal])'))return false;
    const previous=new URL(historyLocation),next=new URL(destination);
    previous.searchParams.delete(pane.dataset.inspectorParameter);next.searchParams.delete(pane.dataset.inspectorParameter);
    previous.hash='';next.hash='';
    for(const key of pane.dataset.inspectorLocalParameters?.split(',').filter(Boolean)??[]){previous.searchParams.delete(key);next.searchParams.delete(key);}
    return previous.href===next.href;
  };
  if(document.documentElement.dataset.unsaved!=='true'||localOnly()){
    if(Number.isFinite(position))historyPosition=position;historyLocation=destination;return false;
  }
  event.stopImmediatePropagation();
  const distance=historyPosition-position;
  if(Number.isFinite(distance)&&distance!==0){
    restoringHistory=true;history.go(distance);
    // history.go 异步恢复地址；确认完成前不触发页面或详情切换。
    void businessConfirm('有尚未保存的修改，是否放弃？').then(accepted=>{
      if(!accepted)return;document.dispatchEvent(new Event('business:navigation-discard'));document.documentElement.dataset.unsaved='false';if(pane)pane.dataset.dirty='false';history.go(-distance);
    });
  }else{
    pushHistory({...history.state,businessPosition:historyPosition},'',historyLocation);
    void businessConfirm('有尚未保存的修改，是否放弃？').then(accepted=>{if(accepted){document.dispatchEvent(new Event('business:navigation-discard'));document.documentElement.dataset.unsaved='false';if(pane)pane.dataset.dirty='false';void navigate(destination.href,{history:'replace'});}});
  }
  return true;
};
document.addEventListener('astro:page-load',()=>{historyLocation=new URL(location.href);historyPosition=Number(history.state?.businessPosition??historyPosition);});
const closing=new WeakMap<HTMLDialogElement,Promise<void>>();
const natives=new WeakMap<HTMLDialogElement,(value?:string)=>void>();
const modalGenerations=new WeakMap<HTMLDialogElement,number>();
const scrollLocks=new Set<HTMLElement>();
let lockedScroll:{x:number;y:number}|undefined;
/** 详情覆盖与原生模态框共用锁，嵌套关闭时保留外层锁与原页面位置。 */
export function setBusinessScrollLock(owner:HTMLElement,locked:boolean){
  if(locked){if(!scrollLocks.size)lockedScroll={x:scrollX,y:scrollY};scrollLocks.add(owner);document.documentElement.dataset.businessScrollLocked='true';}
  else{scrollLocks.delete(owner);if(!scrollLocks.size&&lockedScroll){const position=lockedScroll;lockedScroll=undefined;delete document.documentElement.dataset.businessScrollLocked;window.scrollTo(position.x,position.y);}}
}
document.addEventListener('astro:before-swap',()=>{scrollLocks.clear();lockedScroll=undefined;delete document.documentElement.dataset.businessScrollLocked;});
function prepareBusinessDialogOpen(dialog: HTMLDialogElement) {
  if (dialog.open && closing.has(dialog)) {
    const style = getComputedStyle(dialog), backdrop = getComputedStyle(dialog, '::backdrop');
    dialog.style.setProperty('--business-enter-opacity', style.opacity);
    dialog.style.setProperty('--business-enter-transform', style.transform);
    dialog.style.setProperty('--business-backdrop-enter-opacity', backdrop.opacity);
    modalGenerations.set(dialog, (modalGenerations.get(dialog) ?? 0) + 1);
    closing.delete(dialog);
    delete dialog.dataset.closing;
  } else if (!dialog.open) {
    for (const key of ['--business-enter-opacity', '--business-enter-transform', '--business-backdrop-enter-opacity']) dialog.style.removeProperty(key);
  }
}

export function showBusinessDialog(dialog: HTMLDialogElement, modal: boolean) {
  const changingMode = dialog.open && dialog.matches(':modal') !== modal;
  if (dialog.open && !changingMode && !closing.has(dialog)) return;
  const active = document.activeElement;
  if (changingMode) {
    // Reopen the same dialog to switch top-layer membership without clearing its form.
    prepareBusinessDialogOpen(dialog);
    (natives.get(dialog) ?? HTMLDialogElement.prototype.close.bind(dialog))();
    setBusinessScrollLock(dialog, false);
  }
  if (modal) {
    dialog.showModal();
  } else {
    const position = {x: scrollX, y: scrollY};
    prepareBusinessDialogOpen(dialog);
    dialog.show();
    window.scrollTo(position.x, position.y);
  }
  if (changingMode && active instanceof HTMLElement && dialog.contains(active)) active.focus({preventScroll: true});
}

export function closeBusinessDialog(dialog:HTMLDialogElement,value?:string):Promise<void> {
  if(!dialog.open)return Promise.resolve();
  const current=closing.get(dialog);if(current)return current;
  const token=(modalGenerations.get(dialog)??0)+1;modalGenerations.set(dialog,token);
  const style=getComputedStyle(dialog),backdrop=getComputedStyle(dialog,'::backdrop');
  dialog.style.setProperty('--business-close-opacity',style.opacity);dialog.style.setProperty('--business-close-transform',style.transform);dialog.style.setProperty('--business-backdrop-opacity',backdrop.opacity);
  dialog.dataset.closing='true';
  const task=Promise.resolve().then(async()=>{
    // 面板和伪元素遮罩都结束后才退出 top layer，不在最后一帧切断遮罩。
    getComputedStyle(dialog).animationName;getComputedStyle(dialog,'::backdrop').animationName;
    const animations=dialog.getAnimations({subtree:true}).filter(animation=>(animation.effect as KeyframeEffect|null)?.target===dialog);
    await Promise.allSettled(animations.map(animation=>animation.finished));
    if(modalGenerations.get(dialog)!==token)return;
    (natives.get(dialog)??HTMLDialogElement.prototype.close.bind(dialog))(value);
    delete dialog.dataset.closing;closing.delete(dialog);
    setBusinessScrollLock(dialog,false);
  });closing.set(dialog,task);return task;
}

/** 仅完整的遮罩点击关闭；跨面板拖动、取消或失去窗口焦点都不视为点击。 */
export function bindBusinessBackdrop(dialog:HTMLDialogElement,dismiss:()=>void,signal:AbortSignal){
  let press:{id:number;x:number;y:number}|undefined;
  const clear=()=>{press=undefined;};
  const outside=(event:MouseEvent)=>{
    const rect=dialog.getBoundingClientRect();
    return event.target===dialog&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom);
  };
  dialog.addEventListener('pointerdown',event=>{
    press=event.isPrimary&&event.button===0&&outside(event)?{id:event.pointerId,x:event.clientX,y:event.clientY}:undefined;
  },{signal,capture:true});
  dialog.addEventListener('pointermove',event=>{
    if(press&&event.pointerId===press.id&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>8)clear();
  },{signal,capture:true});
  dialog.addEventListener('pointercancel',clear,{signal,capture:true});
  dialog.addEventListener('close',clear,{signal});
  window.addEventListener('blur',clear,{signal});
  dialog.addEventListener('click',event=>{
    const start=press;clear();
    if(!start||event.defaultPrevented||event.button!==0||!outside(event)||Math.hypot(event.clientX-start.x,event.clientY-start.y)>8)return;
    if(event instanceof PointerEvent&&event.pointerId!==start.id)return;
    event.preventDefault();dismiss();
  },{signal});
}
function initialize(){
  document.querySelectorAll<HTMLDialogElement>('dialog.business-sheet,dialog.business-form-dialog').forEach(dialog=>{
    if(natives.has(dialog))return;
    natives.set(dialog,dialog.close.bind(dialog));const showModal=dialog.showModal.bind(dialog);
    dialog.showModal=()=>{
      const position={x:scrollX,y:scrollY};
      prepareBusinessDialogOpen(dialog);
      setBusinessScrollLock(dialog,true);try{showModal();window.scrollTo(position.x,position.y);}catch(error){setBusinessScrollLock(dialog,false);throw error;}
    };
    dialog.close=(value?:string)=>{void closeBusinessDialog(dialog,value);};
    dialog.addEventListener('close',()=>{if(!dialog.open)setBusinessScrollLock(dialog,false);});
    dialog.addEventListener('cancel',event=>{
      if(dialog.hasAttribute('data-dialog-cancel-managed')||dialog.hasAttribute('data-business-confirm')||event.defaultPrevented)return;
      event.preventDefault();void closeBusinessDialog(dialog);
    });
  });
}
initialize();document.addEventListener('astro:page-load',initialize);
// 非 Inspector 表单也使用同一站内离开保护；浏览器刷新只使用原生 beforeunload。
document.addEventListener('click',async event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
  if(document.documentElement.dataset.unsaved!=='true'||document.querySelector('[data-inspector][data-dirty=true]'))return;
  const link=(event.target as Element).closest<HTMLAnchorElement>('a[href]');
  if(!link||link.target==='_blank'||link.hasAttribute('download')||link.hasAttribute('data-inspector-key')||link.hasAttribute('data-close-inspector'))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(await businessConfirm('有尚未保存的修改，是否放弃？')){document.dispatchEvent(new Event('business:navigation-discard'));document.documentElement.dataset.unsaved='false';void navigate(link.href);}
},true);
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!(form instanceof HTMLFormElement)||form.getAttribute('method')?.toLowerCase()!=='get'||document.documentElement.dataset.unsaved!=='true'||document.querySelector('[data-inspector][data-dirty=true]'))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(await businessConfirm('有尚未保存的修改，是否放弃？')){document.dispatchEvent(new Event('business:navigation-discard'));document.documentElement.dataset.unsaved='false';form.requestSubmit();}
},true);
window.addEventListener('beforeunload',event=>{if(!window.__businessConfirmedReload&&document.documentElement.dataset.unsaved==='true')event.preventDefault();});
