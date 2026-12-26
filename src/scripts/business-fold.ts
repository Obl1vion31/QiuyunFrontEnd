/** 只对手动打开的明细加过渡，刷新、定位详情和打印保留原生行为。 */
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const nativeFold =
  CSS.supports('interpolate-size: allow-keywords') && CSS.supports('selector(details::details-content)');

export function foldTiming(element: HTMLElement) {
  // 用无单位的毫秒数，避免构建工具把 220ms 压成 .22s 后脚本误读。
  const styles = getComputedStyle(element);
  return {
    duration: Number(styles.getPropertyValue('--fold-ms')),
    easing: styles.getPropertyValue('--fold-ease').trim(),
  };
}

if (nativeFold) {
  const pending = new WeakMap<HTMLDetailsElement, number>();
  document.addEventListener('click', (event) => {
    if (reduced.matches || event.defaultPrevented || !(event.target instanceof Element)) return;
    const owner = event.target.closest('summary')?.parentElement;
    if (
      !(owner instanceof HTMLDetailsElement) ||
      !document.querySelector('.business-console-frame') ||
      owner.matches('.meeting-version-menu,[data-disclosure-ready]') ||
      event.target.closest('a,button,input,select,textarea,label,[contenteditable]')
    )
      return;

    // 在原生切换 open 前先确定起点，连续点击时保留正在过渡的高度。
    if (!owner.hasAttribute('data-folding')) {
      owner.dataset.folding = 'start';
      getComputedStyle(owner, '::details-content').blockSize;
      owner.dataset.folding = 'active';
    }
    // ::details-content 的过渡不会完整出现在 getAnimations() 中。结束后解除裁切。
    clearTimeout(pending.get(owner));
    const { duration } = foldTiming(owner);
    pending.set(owner, window.setTimeout(() => {
      delete owner.dataset.folding;
      pending.delete(owner);
    }, duration));
  });
}
