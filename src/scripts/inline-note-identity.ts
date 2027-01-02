function initialize(){
 document.querySelectorAll<HTMLElement>('[data-note-identity]:not([data-note-ui-ready])').forEach(root=>{
  root.dataset.noteUiReady='true';
  root.querySelector<HTMLButtonElement>('[data-copy-id]')?.addEventListener('click',async event=>{
   const button=event.currentTarget as HTMLButtonElement;
   const id=button.dataset.copyId;
   if(!id)return;
   try{await navigator.clipboard.writeText(id);if(button.dataset.copyId===id)button.textContent='已复制';}
   catch{if(button.dataset.copyId===id)button.textContent='复制失败';}
  });
 });
}
document.addEventListener('astro:page-load',initialize);
document.addEventListener('business:inspector-render',initialize);
document.addEventListener('business:promotion-fragment-updated',initialize);
initialize();
