/** 同一行只提交一次。预算控件始终属于原表单，切换动作、批量保存和更正都用原有校验。 */
function positionBudget(box: HTMLElement, trigger: HTMLButtonElement) {
  const rect=trigger.getBoundingClientRect();
  const margin=10, width=box.offsetWidth, height=box.offsetHeight;
  const above=rect.bottom+margin+height>innerHeight-margin && rect.top>innerHeight-rect.bottom;
  const left=Math.max(margin,Math.min(innerWidth-width-margin,rect.right-width));
  box.style.left=left+'px';
  box.style.top=Math.max(margin,Math.min(innerHeight-height-margin,above?rect.top-height-margin:rect.bottom+margin))+'px';
  box.toggleAttribute('data-above',above);
  box.style.setProperty('--pointer',Math.max(20,Math.min(width-20,rect.left+rect.width/2-left))+'px');
}

export function openDailyBudget(form:HTMLFormElement, batch?:HTMLButtonElement) {
  const box=form.querySelector<HTMLElement>('[data-daily-budget]');
  const trigger=form.querySelector<HTMLButtonElement>('button[type=submit]');
  const input=box?.querySelector<HTMLInputElement>('input:required:enabled');
  if(!box||!trigger||trigger.disabled||!input)return false;
  const complete=box.querySelector<HTMLButtonElement>('[data-budget-complete]')!;
  complete.textContent=batch?'继续一键保存':box.dataset.submitLabel!;
  complete.onclick=()=>{
    if(trigger.disabled||!input.reportValidity())return;
    box.hidePopover();
    trigger.focus({preventScroll:true});
    if(batch)batch.click();
    else form.requestSubmit(trigger);
  };
  trigger.scrollIntoView({block:'nearest',inline:'nearest'});
  if(!box.matches(':popover-open'))box.showPopover();
  positionBudget(box,trigger);
  input.focus({preventScroll:true});
  return true;
}

export function syncDailyBudget(form:HTMLFormElement,box:HTMLElement,field:string,locked:boolean) {
  const trigger=form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  if(!box.dataset.submitLabel) {
    box.dataset.submitLabel=form.matches('.review-initial-next')?'保存安排':trigger.textContent!.trim();
    trigger.addEventListener('click',event=>{
      if(!box.dataset.field||trigger.disabled)return;
      event.preventDefault();
      openDailyBudget(form);
    });
    box.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing&&event.target instanceof HTMLInputElement){
        event.preventDefault();
        box.querySelector<HTMLButtonElement>('[data-budget-complete]')!.click();
      }
      if(event.key==='Escape'&&!box.querySelector(':popover-open')){
        event.preventDefault();
        box.hidePopover();
        trigger.focus({preventScroll:true});
      }
    });
    const position=()=>positionBudget(box,trigger);
    box.addEventListener('beforetoggle',event=>{
      const opening=(event as ToggleEvent).newState==='open';
      trigger.setAttribute('aria-expanded',String(opening));
      if(opening){
        window.addEventListener('resize',position);
        document.addEventListener('scroll',position,true);
      }else{
        window.removeEventListener('resize',position);
        document.removeEventListener('scroll',position,true);
      }
    });
  }
  if((locked||field!==box.dataset.field)&&box.matches(':popover-open'))box.hidePopover();
  box.dataset.field=field;
  if(!locked&&!trigger.hasAttribute('data-success'))trigger.textContent=field?'添加预算':form.matches('.review-initial-next')?'保存':box.dataset.submitLabel;
  if(field){
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-controls',box.id);
    trigger.setAttribute('aria-expanded',String(box.matches(':popover-open')));
  }else{
    trigger.removeAttribute('aria-haspopup');
    trigger.removeAttribute('aria-controls');
    trigger.removeAttribute('aria-expanded');
  }
}
