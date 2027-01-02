function initialize(){
 document.querySelectorAll<HTMLElement>('[data-note-identity]:not([data-note-ui-ready])').forEach(root=>{
  root.dataset.noteUiReady='true';
  root.querySelector<HTMLButtonElement>('[data-copy-id]')?.addEventListener('click',async event=>{
   const button=event.currentTarget as HTMLButtonElement;
   try{await navigator.clipboard.writeText(button.dataset.copyId!);button.textContent='已复制';}
   catch{button.textContent='复制失败';}
  });
 });
}
document.addEventListener('astro:page-load',initialize);
document.addEventListener('business:inspector-render',initialize);
document.addEventListener('business:promotion-fragment-updated',initialize);
initialize();
