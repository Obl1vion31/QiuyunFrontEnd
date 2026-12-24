import { beginWrite } from './business-write';
import { businessConfirm } from './business-dialog';

type Row = { id: string; sectionKey: string; sortOrder: number };
type Gesture = {
  row: HTMLElement;
  handle: HTMLButtonElement;
  original: string[];
  visible: string[];
  centres: number[];
  height: number;
  offset: number;
  pointerX: number;
  startX: number;
  canSort: boolean;
  trashLabel?: string;
  pointerY: number;
  startY: number;
  pointerId?: number;
  capture?: HTMLElement;
  started: boolean;
  keyboard: boolean;
};
/** 矩阵中只移动既有整行；隐藏行仍占据原序位。放下时仅提交实际发生的顺序变化。 */
export function initializeAnnualOrder(
  rows: Row[],
  year: number,
  fingerprints: Record<string, string>,
  archive: {
    busy: () => boolean;
    remove: (handle: HTMLButtonElement, keyboard: boolean, action: 'pause' | 'delete') => Promise<void>;
  },
) {
  const tray = document.querySelector<HTMLElement>('[data-annual-trash]')!;
  const bin = tray.querySelector<HTMLElement>('.trash-square')!;
  const pause = tray.querySelector<HTMLElement>('[data-pause-drop]')!;
  const hint = tray.querySelector<HTMLElement>('[data-trash-hint]')!;
  let hold = 0;
  const abort = new AbortController(),
    { signal } = abort;
  let group: HTMLElement | null = null,
    original: string[] = [],
    dirty = false,
    replaying = false;
  let saving: Promise<void> | null = null;
  let gesture: Gesture | null = null,
    ghost: HTMLElement | null = null,
    settling: Animation | null = null,
    scrollFrame = 0,
    animations: Animation[] = [],
    lastHandle: HTMLButtonElement | null = null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nodes = (section: HTMLElement) => [...section.querySelectorAll<HTMLElement>(':scope > [data-row-id]')];
  const order = () => (group ? nodes(group).map((row) => row.dataset.rowId!) : []);
  const rect = (row: HTMLElement) => row.getBoundingClientRect();
  const message = (text: string) => {
    if (group) group.querySelector<HTMLOutputElement>('[data-order-message]')!.textContent = text;
  };
  const announce = (text: string) => {
    if (group) group.querySelector<HTMLOutputElement>('[data-order-announcement]')!.textContent = text;
  };
  function mark() {
    dirty = order().some((id, i) => id !== original[i]);
    document.documentElement.dataset.unsaved = String(dirty);
  }
  function render(ids: string[], animate = false) {
    if (!group) return;
    const before = new Map(nodes(group).map((row) => [row.dataset.rowId!, rect(row).top]));
    animations.forEach((animation) => animation.cancel());
    animations = [];
    const elements = new Map(nodes(group).map((node) => [node.dataset.rowId, node]));
    for (const id of ids) group.append(elements.get(id)!);
    if (animate && !reduced())
      for (const row of nodes(group)) {
        if (row === gesture?.row) continue;
        const delta = (before.get(row.dataset.rowId!) ?? rect(row).top) - rect(row).top;
        if (Math.abs(delta) > 0.5)
          for (const cell of row.children)
            animations.push(
              cell.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], {
                duration: 180,
                easing: 'cubic-bezier(.2,.8,.2,1)',
              }),
            );
      }
  }
  function controls() {
    for (const section of document.querySelectorAll<HTMLElement>('[data-section]')) {
      const count = nodes(section).filter((row) => !row.hidden).length,
        allowed = section.dataset.reorderable === 'true';
      for (const handle of section.querySelectorAll<HTMLButtonElement>('[data-order-handle]')) {
        const sortable = allowed && count > 1,
          removable = !!handle.dataset.trashLabel;
        handle.disabled = !!saving || archive.busy() || (!sortable && !removable);
        handle.title =
          [
            sortable ? '上下拖动调整顺序' : '',
            handle.dataset.pause ? '拖到暂停区或按 P 暂停' : '',
            handle.dataset.delete ? '拖到垃圾桶或按 Delete 删除' : '',
          ]
            .filter(Boolean)
            .join('，') || '组内只有一行，无需排序';
        handle.setAttribute('aria-label', handle.dataset.rowName + '，' + handle.title);
      }
    }
  }
  function startHandle(handle: HTMLButtonElement, keyboard: boolean, pointer?: PointerEvent) {
    if (gesture || saving || archive.busy()) return;
    const section = handle.closest<HTMLElement>('[data-section]')!;
    if (group && group !== section) {
      if (dirty) {
        void leave().then((ok) => {
          if (ok) handle.focus({ preventScroll: true });
        });
        return;
      }
      end(false);
    }
    if (!group) {
      group = section;
      original = order();
    }
    group.querySelector<HTMLElement>('[data-order-recovery]')!.hidden = true;
    begin(handle, keyboard, pointer);
  }
  function hideTrash() {
    clearTimeout(hold);
    tray.hidden = true;
    bin.dataset.hover = pause.dataset.hover = 'false';
  }
  function clearVisuals() {
    hideTrash();
    cancelAnimationFrame(scrollFrame);
    settling?.cancel();
    settling = null;
    ghost?.remove();
    ghost = null;
    for (const row of document.querySelectorAll<HTMLElement>('.is-order-placeholder,.is-keyboard-order'))
      row.classList.remove('is-order-placeholder', 'is-keyboard-order');
    for (const handle of document.querySelectorAll<HTMLElement>('[data-order-handle][aria-pressed=true]'))
      handle.setAttribute('aria-pressed', 'false');
    document.body.classList.remove('annual-plan-sorting');
  }
  function end(restore: boolean) {
    if (!group) return;
    clearVisuals();
    if (restore) render(original);
    group.querySelector<HTMLElement>('[data-order-recovery]')!.hidden = true;
    animations.forEach((animation) => animation.cancel());
    animations = [];
    dirty = false;
    document.documentElement.dataset.unsaved = 'false';
    group = null;
    controls();
  }
  async function leave() {
    if (saving) await saving;
    if (signal.aborted || gesture) return false;
    if (!group) return true;
    if (
      dirty &&
      !(await businessConfirm('规划行顺序尚未保存，是否放弃这次调整？', {
        title: '离开顺序调整',
        confirmLabel: '放弃调整',
        cancelLabel: '继续调整',
      }))
    )
      return false;
    message('');
    end(true);
    return true;
  }
  function begin(handle: HTMLButtonElement, keyboard: boolean, pointer?: PointerEvent) {
    if (!group) return;
    clearVisuals();
    animations.forEach((animation) => animation.cancel());
    animations = [];
    const row = handle.closest<HTMLElement>('[data-row-id]')!,
      bounds = rect(row),
      visible = nodes(group).filter((node) => !node.hidden);
    gesture = {
      row,
      handle,
      original: order(),
      pointerX: pointer?.clientX ?? 0,
      startX: pointer?.clientX ?? 0,
      canSort: group.dataset.reorderable === 'true' && visible.length > 1,
      trashLabel: dirty ? undefined : handle.dataset.trashLabel,
      visible: visible.map((row) => row.dataset.rowId!),
      centres: visible.map((row) => {
        const box = rect(row);
        return box.top + scrollY + box.height / 2;
      }),
      height: bounds.height,
      offset: (pointer?.clientY ?? bounds.top) - bounds.top,
      pointerY: pointer?.clientY ?? bounds.top,
      startY: pointer?.clientY ?? bounds.top,
      started: keyboard,
      keyboard,
    };
    lastHandle = handle;
    handle.focus({ preventScroll: true });
    message('');
    if (keyboard) {
      row.classList.add('is-keyboard-order');
      handle.setAttribute('aria-pressed', 'true');
      announce('已选中规划行，使用上下方向键移动，空格或回车放下，Esc取消本次移动。');
    } else if (pointer) {
      gesture.pointerId = pointer.pointerId;
      gesture.capture = group.closest<HTMLElement>('.rvMatrix')!;
      gesture.capture.setPointerCapture(pointer.pointerId);
      if (gesture.trashLabel)
        hold = window.setTimeout(() => {
          if (gesture && !gesture.started) updatePointer(true);
        }, 260);
    }
    controls();
  }
  function preview(index: number) {
    const current = gesture;
    if (!current || !group) return;
    const visible = current.visible.filter((id) => id !== current.row.dataset.rowId);
    visible.splice(index, 0, current.row.dataset.rowId!);
    const members = new Set(visible);
    let nextIndex = 0;
    const ids = current.original.map((id) => (members.has(id) ? visible[nextIndex++] : id));
    const previous = order();
    if (ids.every((id, i) => id === previous[i])) return;
    render(ids, true);
    mark();
    if (current.keyboard) current.handle.focus({ preventScroll: true });
    announce(`${current.handle.dataset.rowName ?? '规划行'}，第${index + 1}行，共${visible.length}行。`);
  }
  function makeGhost(current: Gesture) {
    const box = rect(current.row),
      shell = group!.closest<HTMLElement>('.rvMatrix')!.getBoundingClientRect();
    ghost = document.createElement('div');
    ghost.className = 'annual-row-drag-overlay rvLine';
    ghost.dataset.tone = current.row.dataset.tone;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    const theme = getComputedStyle(current.row.querySelector<HTMLElement>('.rvTrack')!);
    for (const name of theme)
      if (name.startsWith('--')) ghost.style.setProperty(name, theme.getPropertyValue(name));
    Object.assign(ghost.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${Math.min(shell.right, innerWidth - 16) - box.left}px`,
      height: `${box.height}px`,
    });
    for (const cell of current.row.children) {
      const bounds = cell.getBoundingClientRect(),
        copy = cell.cloneNode(true) as HTMLElement,
        style = getComputedStyle(cell);
      copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      Object.assign(copy.style, {
        padding: style.padding,
        justifyContent: style.justifyContent,
        position: 'absolute',
        left: `${bounds.left - box.left}px`,
        top: '0',
        width: `${bounds.width}px`,
        height: `${box.height}px`,
        minHeight: '0',
        boxSizing: 'border-box',
        gridColumn: 'auto',
        zIndex: cell.classList.contains('rvTrack') ? '0' : '2',
      });
      copy.querySelector('[data-order-handle]')?.setAttribute('aria-pressed', 'true');
      ghost.append(copy);
    }
    document.body.append(ghost);
    current.row.classList.add('is-order-placeholder');
    controls();
    document.body.classList.add('annual-plan-sorting');
    current.handle.setAttribute('aria-pressed', 'true');
    if (!reduced())
      ghost.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-1px)' }], {
        duration: 140,
        easing: 'ease-out',
      });
  }
  function dropAction(x: number, y: number) {
    if (tray.hidden) return;
    const over = (node: HTMLElement) => {
      const box = rect(node);
      return !node.hidden && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    };
    return over(bin) ? 'delete' : over(pause) ? 'pause' : undefined;
  }
  function updatePointer(held = false) {
    const current = gesture;
    if (!current || current.keyboard || !group) return;
    const dx = Math.abs(current.pointerX - current.startX);
    if (!current.started) {
      if (!held && Math.max(dx, Math.abs(current.pointerY - current.startY)) < 5) return;
      current.started = true;
      makeGhost(current);
      scrollFrame = requestAnimationFrame(autoScroll);
      pause.hidden = !current.handle.dataset.pause;
      bin.hidden = !current.handle.dataset.delete;
      tray.hidden = !current.trashLabel;
    }
    const action = dropAction(current.pointerX, current.pointerY);
    const over = !!action;
    const away = !!current.trashLabel && (over || dx > 90 || !current.canSort);
    if (current.trashLabel) {
      bin.dataset.hover = String(action === 'delete');
      pause.dataset.hover = String(action === 'pause');
      hint.textContent =
        (action === 'delete' ? '松开后确认删除' : action === 'pause' ? '松开后暂停' : '正在移动') +
        current.trashLabel;
    }
    if (ghost) {
      ghost.classList.toggle('leaving-table', away);
      ghost.hidden = over;
      if (away) {
        ghost.dataset.label = current.handle.dataset.rowName;
        ghost.style.left =
          Math.max(8, Math.min(innerWidth - ghost.offsetWidth - 8, current.pointerX + 14)) + 'px';
        ghost.style.top = Math.max(4, current.pointerY - 54) + 'px';
      } else ghost.style.left = rect(current.row).left + 'px';
    }
    // 离开左侧排序列去扔垃圾桶时，取消途经其他行造成的预览。
    if (away) {
      if (order().some((id, i) => id !== current.original[i])) {
        render(current.original, true);
        mark();
      }
      return;
    }
    if (!current.canSort) return;
    const centre = current.pointerY + scrollY - current.offset + current.height / 2;
    let index = 0;
    while (
      index < current.centres.length - 1 &&
      centre > (current.centres[index] + current.centres[index + 1]) / 2
    )
      index++;
    preview(index);
    const visible = nodes(group).filter((row) => !row.hidden),
      top = rect(visible[0]).top,
      bottom = rect(visible.at(-1)!).bottom;
    if (ghost)
      ghost.style.top = `${Math.max(top, Math.min(bottom - current.height, current.pointerY - current.offset))}px`;
  }
  function autoScroll() {
    const current = gesture;
    if (!current || !current.started || current.keyboard) return;
    if (ghost?.classList.contains('leaving-table')) {
      scrollFrame = requestAnimationFrame(autoScroll);
      return;
    }
    const dy =
      current.pointerY < 120
        ? -Math.min(12, (120 - current.pointerY) / 5)
        : current.pointerY > innerHeight - 70
          ? Math.min(12, (current.pointerY - innerHeight + 70) / 5)
          : 0;
    if (dy) {
      const before = scrollY;
      scrollBy(0, dy);
      if (scrollY !== before) updatePointer();
    }
    scrollFrame = requestAnimationFrame(autoScroll);
  }
  function stopGesture(commit: boolean) {
    const current = gesture;
    if (!current) return;
    gesture = null;
    cancelAnimationFrame(scrollFrame);
    hideTrash();
    if (current.pointerId !== undefined && current.capture?.hasPointerCapture(current.pointerId))
      current.capture.releasePointerCapture(current.pointerId);
    if (!commit && group && order().some((id, i) => id !== current.original[i])) render(current.original, true);
    mark();
    document.body.classList.remove('annual-plan-sorting');
    current.handle.setAttribute('aria-pressed', 'false');
    announce(commit ? '已放下。' : '已取消这次移动。');
    const finish = () => {
      if (dirty) clearVisuals();
      else end(false);
      if (!saving) current.handle.focus({ preventScroll: true });
    };
    if (commit && ghost && !reduced()) {
      const delta = rect(current.row).top - Number.parseFloat(ghost.style.top);
      settling = ghost.animate([{ transform: 'translateY(-1px)' }, { transform: `translateY(${delta}px)` }], {
        duration: 180,
        easing: 'cubic-bezier(.2,.8,.2,1)',
      });
      settling.onfinish = finish;
    } else finish();
    if (!dirty) return;
    if (commit && order().some((id, i) => id !== current.original[i])) saveOrder();
    else showRecovery('顺序尚未保存。');
  }
  function showRecovery(text: string) {
    message(text);
    group!.querySelector<HTMLElement>('[data-order-recovery]')!.hidden = false;
  }
  function saveOrder(source = lastHandle) {
    if (!group || saving || !dirty) return;
    const section = group;
    const sectionKey = section.dataset.section!;
    // 只替换可见的同类位置。接口仍接收整个学科，其他组和隐藏行不会被挪动。
    const visible = order(),
      members = new Set(visible);
    let index = 0;
    const orderedIds = rows
      .filter((row) => row.sectionKey === sectionKey)
      .map((row) => (members.has(row.id) ? visible[index++] : row.id));
    section.querySelector<HTMLElement>('[data-order-recovery]')!.hidden = true;
    const write = source ? beginWrite(source) : undefined;
    message('正在保存顺序…');
    saving = submit().finally(() => {
      write?.finish();
      saving = null;
      if (signal.aborted) return;
      controls();
      if (document.activeElement === document.body) lastHandle?.focus({ preventScroll: true });
    });
    controls();

    async function submit() {
      try {
        const response = await fetch(`/api/operations-annual-plans/year/${year}/order`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Business-Feedback': 'local' },
          body: JSON.stringify({ sectionKey, orderedIds, expectedFingerprint: fingerprints[sectionKey] }),
        });
        const result = await response.json();
        if (settling) await settling.finished;
        if (group !== section || signal.aborted) return;
        if (!response.ok) throw new Error(result.message || '暂时无法保存顺序，请稍后再试。');
        if (response.status === 202) {
          message('顺序已提交管理员审核，通过后生效。');
          end(true);
          return;
        }
        fingerprints[sectionKey] = result.fingerprint;
        result.orderedIds.forEach((id: string, index: number) => {
          const row = rows.find((row) => row.id === id);
          if (row) row.sortOrder = index;
        });
        rows.sort((a, b) => a.sortOrder - b.sortOrder);
        message('顺序已保存');
        end(false);
      } catch (error) {
        if (group !== section || signal.aborted) return;
        showRecovery(
          error instanceof TypeError
            ? '未收到保存结果，请刷新核对顺序。'
            : error instanceof Error
              ? error.message
              : '暂时无法保存顺序。',
        );
      }
    }
  }
  function discard() {
    stopGesture(false);
    end(true);
  }
  document.addEventListener('business:navigation-discard', discard, { signal });
  document.addEventListener(
    'click',
    (event) => {
      if (replaying || !group) return;
      const target = (event.target as Element).closest<HTMLElement>(
        '[data-inspect-id],[data-open-new],[data-new-section],[data-edit-row],[data-edit-year],[data-copy-year],[data-filter],[data-show-inactive],[data-act]:not([data-order-handle]),[data-openrow]',
      );
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void leave().then((ok) => {
        if (ok) {
          replaying = true;
          target.click();
          replaying = false;
        }
      });
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      const handle = (event.target as Element).closest<HTMLButtonElement>('[data-order-handle]');
      if (!handle || handle.disabled || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      startHandle(handle, false, event);
    },
    { signal },
  );
  document.addEventListener(
    'pointermove',
    (event) => {
      if (gesture?.pointerId === event.pointerId) {
        gesture.pointerX = event.clientX;
        gesture.pointerY = event.clientY;
        updatePointer();
      }
    },
    { signal },
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const { handle, trashLabel, started } = gesture;
      const action = started && trashLabel && dropAction(event.clientX, event.clientY);
      stopGesture(!action && !ghost?.classList.contains('leaving-table'));
      if (action) void archive.remove(handle, false, action);
    },
    { signal },
  );
  document.addEventListener(
    'pointercancel',
    (event) => {
      if (gesture?.pointerId === event.pointerId) stopGesture(false);
    },
    { signal },
  );
  document.addEventListener(
    'lostpointercapture',
    (event) => {
      if (gesture?.pointerId === (event as PointerEvent).pointerId) stopGesture(false);
    },
    { signal },
  );
  window.addEventListener('blur', () => stopGesture(false), { signal });
  window.addEventListener('resize', () => stopGesture(false), { signal });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && gesture) {
        event.preventDefault();
        event.stopImmediatePropagation();
        stopGesture(false);
      }
    },
    { signal, capture: true },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      const handle = (event.target as Element).closest<HTMLButtonElement>('[data-order-handle]');
      if (!handle || handle.disabled) return;
      const action =
        event.key === 'Delete' && handle.dataset.delete
          ? 'delete'
          : event.key.toLowerCase() === 'p' && handle.dataset.pause
            ? 'pause'
            : undefined;
      if (
        action &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.repeat &&
        !gesture &&
        !saving &&
        !dirty
      ) {
        event.preventDefault();
        void archive.remove(handle, true, action);
        return;
      }
      if (!gesture) {
        const section = handle.closest<HTMLElement>('[data-section]')!;
        if (section.dataset.reorderable !== 'true' || nodes(section).length < 2) return;
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (event.repeat) return;
        if (!gesture) startHandle(handle, true);
        else if (gesture.keyboard) stopGesture(true);
        return;
      }
      if (!gesture?.keyboard || !group) return;
      if (event.key === 'Tab') {
        stopGesture(false);
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const visible = nodes(group).filter((row) => !row.hidden),
          index = visible.indexOf(gesture.row) + (event.key === 'ArrowUp' ? -1 : 1);
        if (index < 0 || index >= visible.length) {
          announce(index < 0 ? '已经是第一行。' : '已经是最后一行。');
          return;
        }
        preview(index);
      }
    },
    { signal },
  );
  document.addEventListener(
    'click',
    (event) => {
      const target = (event.target as Element).closest<HTMLButtonElement>('[data-order-recovery] button');
      if (!target || !group?.contains(target) || saving || gesture) return;
      if (target.hasAttribute('data-retry-order')) saveOrder(target as HTMLButtonElement);
      else {
        message('');
        end(true);
        lastHandle?.focus({ preventScroll: true });
      }
    },
    { signal },
  );
  controls();
  document.addEventListener('annual:visibility-change', controls, { signal });
  document.addEventListener(
    'astro:before-swap',
    () => {
      discard();
      abort.abort();
    },
    { once: true, signal },
  );
  return { busy: () => !!(gesture || saving || dirty), controls };
}
