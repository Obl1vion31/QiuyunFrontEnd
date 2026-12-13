/** 手动写入由实际提交者持有，直到业务更新、切页或失败。 */
const pending = new Map<HTMLButtonElement, () => void>();
const receiptKey = 'business:next-receipt';
const receiptDuration = 2400;
let receiptTimer: number | undefined;

export function showReceipt(message: string) {
  const feedback = document.querySelector<HTMLElement>('[data-operation-feedback]');
  if (!feedback) return;
  clearTimeout(receiptTimer);
  feedback.querySelector('[data-operation-label]')!.textContent = message;
  feedback.setAttribute('aria-hidden', 'false');
  receiptTimer = window.setTimeout(() => feedback.setAttribute('aria-hidden', 'true'), receiptDuration);
}

// 只把一条短消息带到预期的页面，刷新、后退或另一个账号不会重复显示。
export function nextReceipt(message: string, href = location.href) {
  const destination = new URL(href, location.href);
  try {
    sessionStorage.setItem(receiptKey, JSON.stringify({
      message, path: destination.pathname + destination.search, at: Date.now()
    }));
  } catch { showReceipt(message); }
}

function receive() {
  try {
    const saved = sessionStorage.getItem(receiptKey);
    if (!saved) return;
    sessionStorage.removeItem(receiptKey);
    const { message, path, at } = JSON.parse(saved);
    if (path === location.pathname + location.search && Date.now() - at < 60000) showReceipt(message);
  } catch { /* 禁用会话存储时，原页面仍有按钮状态。 */ }
}

function releaseAll() {
  for (const finish of pending.values()) finish();
  clearTimeout(receiptTimer);
  document.querySelector('[data-operation-feedback]')?.setAttribute('aria-hidden', 'true');
}

export function bindWriteFeedback() {
  document.addEventListener('business:operation-receipt', event => showReceipt((event as CustomEvent).detail.message));
  document.addEventListener('astro:before-swap', releaseAll);
  document.addEventListener('astro:page-load', receive);
  window.addEventListener('pagehide', releaseAll);
  // 包括 Enter、表单外通过 form 属性关联的提交按钮，以及程序触发的 requestSubmit。
  document.addEventListener('submit', event => {
    for (const button of pending.keys()) {
      if (button.form && button.form === event.target) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }
  }, true);
  document.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (button && pending.has(button)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  receive();
}

export function beginWrite(button: HTMLButtonElement, action = '保存', count?: number) {
  const previous = button.getAttribute('aria-label');
  const previousBusy = button.getAttribute('aria-busy');
  const style = getComputedStyle(button);
  const width = button.offsetWidth;
  const label = count ? `${action}中 (${count})` : action + '中…';
  const hint = document.createElement('div');
  hint.className = 'business-write-hint';
  hint.setAttribute('role', 'status');
  hint.setAttribute('popover', 'manual');
  const host = button.closest('dialog') ?? document.body;
  let navigating = false;
  const setLabel = (text: string) => {
    button.dataset.writeLabel = text;
    button.setAttribute('aria-label', text);
    const length = [...text].reduce((n, char) => n + (char.charCodeAt(0) > 255 ? 1 : .6), 0);
    const pixels = Math.ceil(length * parseFloat(style.fontSize));
    button.style.setProperty('--write-offset', `calc(50% - ${(pixels + 19) / 2}px)`);
    button.toggleAttribute('data-write-small', width < pixels + 24);
  };
  const describe = (text: string) => {
    if (!button.isConnected || !button.getClientRects().length || !host.isConnected) {hint.remove();return;}
    const box = button.getBoundingClientRect();
    if (box.bottom <= 0 || box.top >= innerHeight) {hint.remove();return;}
    hint.textContent = text;
    if(!hint.isConnected)host.append(hint);
    if (hint.showPopover && !hint.matches(':popover-open')) hint.showPopover();
    const x = Math.max(8, Math.min(innerWidth - hint.offsetWidth - 8, box.left + (box.width - hint.offsetWidth) / 2));
    hint.style.left = x + 'px';
    hint.style.top = (box.top > hint.offsetHeight + 12 ? box.top - hint.offsetHeight - 6 : box.bottom + 6) + 'px';
  };
  const slow = window.setTimeout(() => describe(`仍在${action}，请稍候`), 3000);
  const follow = () => { if(hint.isConnected) describe(hint.textContent!); };
  window.addEventListener('scroll',follow,true);
  window.addEventListener('resize',follow);
  function release() {
    if (pending.get(button) !== release) return;
    pending.delete(button);
    window.removeEventListener('scroll',follow,true);
    window.removeEventListener('resize',follow);
    clearTimeout(slow);
    hint.remove();
    if (previousBusy === null) button.removeAttribute('aria-busy');
    else button.setAttribute('aria-busy', previousBusy);
    button.removeAttribute('data-write-state');
    button.removeAttribute('data-write-label');
    button.removeAttribute('data-write-small');
    for (const key of ['width','height','color','offset']) button.style.removeProperty('--write-' + key);
    if (previous === null) button.removeAttribute('aria-label');
    else button.setAttribute('aria-label', previous);
  }
  pending.set(button, release);
  if (width) {
    button.style.setProperty('--write-width', width + 'px');
    button.style.setProperty('--write-height', button.offsetHeight + 'px');
  }
  button.style.setProperty('--write-color', style.color);
  button.setAttribute('aria-busy', 'true');
  button.dataset.writeState = 'busy';
  setLabel(label);
  if (button.hasAttribute('data-write-small')) describe(label);

  function saved(text = count ? `已保存 ${count} 项` : '已保存') {
    if (pending.get(button) !== release) return;
    clearTimeout(slow);
    hint.remove();
    button.dataset.writeState = 'saved';
    setLabel(text);
    if (button.hasAttribute('data-write-small')) describe(text);
  }
  return {
    saved,
    navigate(message: string, href = location.href) {
      saved(message.includes('审核') ? '已提交' : '已' + action);
      nextReceipt(message, href);
      navigating = true;
    },
    finish() { if (!navigating) release(); }
  };
}

/** 刷新失败只重读，不能重放已经成功的写入。 */
export function readAgain(output: HTMLElement, retry: () => Promise<unknown>) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet-button';
  button.textContent = '重新读取';
  output.replaceChildren('已保存，展示暂未更新。', button);
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = '读取中…';
    try {
      await retry();
      output.textContent = '已更新';
    } catch {
      button.textContent = '重新读取';
      button.disabled = false;
    }
  });
}

export function beginSubmission(event: {nativeEvent: Event, currentTarget: Element}) {
  const button = (event.nativeEvent as SubmitEvent).submitter ?? event.currentTarget.querySelector('button[type="submit"],button:not([type])');
  if (button instanceof HTMLButtonElement) return beginWrite(button);
}
