/** 在同一表单节点上选择公共短表单或长抽屉，保留草稿、焦点和模态锁。 */
export function setBusinessFormSurface(dialog: HTMLDialogElement, body: HTMLElement, surface: 'dialog' | 'sheet', width = 520) {
  const compact = surface === 'dialog';
  const changed = dialog.dataset.formSurface !== surface;
  dialog.dataset.formSurface = surface;
  dialog.classList.toggle('business-form-dialog', compact);
  dialog.classList.toggle('business-sheet', !compact);
  dialog.classList.toggle('business-form-sheet', !compact);
  body.classList.toggle('form-dialog-body', compact);
  body.classList.toggle('sheet-body', !compact);
  dialog.style.setProperty('--form-dialog-width', `${width}px`);
  dialog.dataset.headerTone = 'dark';
  // 已打开时只改变任务所需的形状，不重播弹层进入动画。
  if (changed && dialog.open) {
    dialog.style.setProperty('--business-enter-opacity', '1');
    dialog.style.setProperty('--business-enter-transform', 'none');
  } else if (!dialog.open) {
    dialog.style.removeProperty('--business-enter-opacity');
    dialog.style.removeProperty('--business-enter-transform');
  }
}
