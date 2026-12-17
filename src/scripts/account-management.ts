import { beginWrite } from './business-write';
import {readableOperationError,saveResultUnknownMessage} from '../db/business-messages';
import {businessConfirm,closeBusinessDialog} from './business-dialog';
function initialize(){
 const root=document.querySelector<HTMLElement>('[data-account-management]');if(!root||root.dataset.ready)return;root.dataset.ready='true';
 const dialog=root.querySelector<HTMLDialogElement>('[data-account-editor]')!,form=dialog.querySelector<HTMLFormElement>('form')!,input=form.elements.namedItem('value') as HTMLInputElement;
 let row:HTMLElement,action:string,busy=false;
 async function finish(target:HTMLDialogElement){const f=target.querySelector<HTMLFormElement>('form')!;f.dataset.dirty='false';document.documentElement.dataset.unsaved='false';await closeBusinessDialog(target);f.reset();}
 function pending(f:HTMLFormElement,value:boolean){busy=value;for(const field of f.querySelectorAll<HTMLElement>('input,select'))field.inert=value;f.querySelector<HTMLButtonElement>('[type=submit]')!.disabled=value;}
 const send=async(target:HTMLElement,payload:Record<string,unknown>,button:HTMLButtonElement)=>{
  const out=target.querySelector('output')!;
  const verb=payload.action==='status'?(payload.enabled?'恢复':'停用'):payload.action==='revokeSessions'?'撤销':payload.action==='resetPassword'?'重置':'保存';
  const write=beginWrite(button,verb);out.textContent='';
  pending(form,true);
  try{const response=await fetch(`/api/admin/accounts/${target.dataset.accountId}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,expectedUpdatedAt:target.dataset.accountUpdated})});const data=await response.json();if(!response.ok)throw new Error(data.message);target.dataset.accountUpdated=data.updatedAt;
   if(data.signedOut){document.documentElement.dataset.unsaved='false';location.assign('/login');return;}
   if(payload.action==='rename'){target.querySelector('[data-account-name]')!.textContent=String(payload.name).trim();target.dataset.collaborationLabel=String(payload.name).trim();}
   if(payload.action==='updateUsername'){target.dataset.accountUsername=data.username;target.querySelector('[data-account-login]')!.textContent=data.username;}
   if(payload.action==='status'){const enabled=!!payload.enabled;const label=target.querySelector<HTMLElement>('[data-account-status]')!;label.textContent=enabled?'已启用':'已停用';label.dataset.enabled=String(enabled);const button=target.querySelector<HTMLElement>('[data-account-action=status]')!;button.dataset.enabled=String(enabled);button.textContent=enabled?'停用账号':'恢复账号';}
   target.dispatchEvent(new Event('company:account-updated',{bubbles:true}));
   out.textContent=payload.action==='rename'||payload.action==='updateUsername'?'已保存，可使用账号或用户名登录。':'已保存';if(dialog.open)await finish(dialog);
  }catch(error){const message=readableOperationError(error,saveResultUnknownMessage);out.textContent=message;if(dialog.open)form.querySelector('output')!.textContent=message;}finally{write.finish();pending(form,false);}
 };
 root.addEventListener('click',async event=>{
  const el=event.target as Element;
  const button=el.closest<HTMLButtonElement>('[data-account-action]');if(!button||busy)return;
  row=button.closest<HTMLElement>('[data-account-id]')!;action=button.dataset.accountAction!;const name=row.querySelector('[data-account-name]')!.textContent;
  if(['rename','updateUsername','resetPassword'].includes(action)){
   const password=action==='resetPassword',username=action==='updateUsername';
   dialog.querySelector('h2')!.textContent=password?`重置 ${name} 的密码`:username?'修改登录名':'修改用户名';
   form.querySelector('[data-account-field]')!.firstChild!.textContent=password?'新密码':username?'登录名':'用户名';
   input.type=password?'password':'text';input.minLength=password?6:username?3:1;input.maxLength=password?128:username?30:40;input.autocomplete=password?'new-password':'off';
   if(username)input.pattern='[A-Za-z0-9_]{3,30}';else input.removeAttribute('pattern');input.value=password?'':username?row.dataset.accountUsername??'':name??'';form.querySelector('output')!.textContent='';
   dialog.querySelector<HTMLElement>('[data-account-editor-note]')!.textContent=password?'重置后，该账号已登录的浏览器将退出。':username?'3–30 位英文字母、数字或下划线。修改后使用新账号或用户名登录，现有登录和历史记录保留。':'可使用完整用户名或登录账号登录。用户名不能与他人的用户名或账号重复。';
   dialog.dataset.collaborationResource=`account:${row.dataset.accountId}`;form.dataset.collaborationResource=dialog.dataset.collaborationResource;form.dataset.dirty='false';dialog.showModal();input.focus();return;
  }
  const enabled=button.dataset.enabled!=='true';if(await businessConfirm(action==='status'?`${enabled?'恢复':'停用'} ${name}？${enabled?'恢复后需要重新登录。':'该账号现有登录将立即退出。'}`:`让 ${name} 在所有设备上退出登录？`,{title:'账号管理',confirmLabel:action==='status'?(enabled?'恢复账号':'停用账号'):'退出所有设备',cancelLabel:'取消'}))await send(row,{action,...(action==='status'?{enabled}:{})},button);
 });
 for(const target of [dialog]){
  const f=target.querySelector<HTMLFormElement>('form')!;
  f.addEventListener('input',()=>{f.dataset.dirty='true';document.documentElement.dataset.unsaved='true';});
  const close=async()=>{if(busy)return;if(f.dataset.dirty==='true'&&!await businessConfirm('输入尚未保存，是否放弃？'))return;await finish(target);};
  target.querySelectorAll('[data-account-close]').forEach(button=>button.addEventListener('click',()=>void close()));target.dataset.dialogCancelManaged='true';target.addEventListener('cancel',event=>{event.preventDefault();void close();});
 }
 form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;if(action==='resetPassword'&&!await businessConfirm('重置密码并让该账号在所有设备上退出登录？',{title:'重置密码',confirmLabel:'确认重置',cancelLabel:'继续编辑'}))return;await send(row,{action,...(action==='rename'?{name:input.value}:action==='updateUsername'?{username:input.value}:{password:input.value})},form.querySelector<HTMLButtonElement>('[type=submit]')!);});
}
document.addEventListener('astro:page-load',initialize);initialize();
