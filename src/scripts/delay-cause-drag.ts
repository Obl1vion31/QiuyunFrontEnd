export const delayCauseOptions = [
  ['self', '运营原因'],
  ['requester', '需求原因'],
  ['external', '其他非运营'],
] as const;

export type DelayCause = (typeof delayCauseOptions)[number][0];

interface DelayCauseDragCallbacks {
  onStart(index: number, cause: DelayCause): void;
  onRange(first: number, last: number, cause: DelayCause): void;
  onFinish?(): void;
}

export function bindDelayCauseDrag(table: HTMLElement, callbacks: DelayCauseDragCallbacks) {
  const life = new AbortController();
  const { signal } = life;
  let drag: { id: number; start: number; last: number; cause: DelayCause; input: HTMLInputElement; x: number; y: number } | null = null;
  let frame = 0;

  const hit = () => {
    if (!drag) return;
    if (drag.input.matches(':disabled')) return finish();
    const cell = document.elementFromPoint(drag.x, drag.y)?.closest<HTMLElement>('[data-delay-index]');
    if (!cell || !table.contains(cell)) return;
    const index = Number(cell.dataset.delayIndex);
    if (!Number.isInteger(index) || index === drag.last) return;
    drag.last = index;
    callbacks.onRange(Math.min(drag.start, index), Math.max(drag.start, index), drag.cause);
  };
  const scroll = () => {
    if (!drag) return;
    if (drag.input.matches(':disabled')) return finish();
    const scroller = table.closest<HTMLElement>('.sheet-body,[data-inspector-body]');
    const box = scroller?.getBoundingClientRect();
    if (scroller && box && drag.x >= box.left && drag.x <= box.right) {
      const delta = drag.y < box.top + 42 ? -10 : drag.y > box.bottom - 42 ? 10 : 0;
      if (delta) {
        scroller.scrollTop += delta;
        hit();
      }
    }
    frame = requestAnimationFrame(scroll);
  };
  const finish = () => {
    if (!drag) return;
    const { id } = drag;
    drag = null;
    if (table.hasPointerCapture(id)) table.releasePointerCapture(id);
    cancelAnimationFrame(frame);
    callbacks.onFinish?.();
  };

  table.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || event.pointerType === 'touch') return;
    const cell = (event.target as Element).closest<HTMLElement>('[data-delay-cause][data-delay-index]');
    const cause = delayCauseOptions.find(([value]) => value === cell?.dataset.delayCause)?.[0];
    const input = cell?.querySelector<HTMLInputElement>('input[type="radio"]:not(:disabled)');
    if (!cell || !table.contains(cell) || !cause || !input) return;
    const index = Number(cell.dataset.delayIndex);
    if (!Number.isInteger(index)) return;

    event.preventDefault();
    drag = { id: event.pointerId, start: index, last: index, cause, input, x: event.clientX, y: event.clientY };
    table.setPointerCapture(event.pointerId);
    input.focus({ preventScroll: true });
    callbacks.onStart(index, cause);
    callbacks.onRange(index, index, cause);
    frame = requestAnimationFrame(scroll);
  }, { signal });
  table.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    hit();
  }, { signal });
  table.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    event.preventDefault();
    finish();
  }, { signal });
  const cancel = (event: PointerEvent) => {
    if (drag?.id === event.pointerId) finish();
  };
  table.addEventListener('pointercancel', cancel, { signal });
  table.addEventListener('lostpointercapture', cancel, { signal });
  window.addEventListener('blur', finish, { signal });

  return () => {
    life.abort();
    finish();
  };
}
