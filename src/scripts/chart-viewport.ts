import { mix, timeline } from './chart-motion';

// 缩放只作用于关系图。工具、键盘焦点和详情面板都保持原尺寸。
export function createViewport(chart: HTMLElement, stage: HTMLElement) {
  const pane = chart.querySelector<HTMLElement>('.matrix-scroll')!;
  const label = chart.querySelector<HTMLOutputElement>('[data-scale]')!;
  const less = chart.querySelector<HTMLButtonElement>('[data-zoom=out]')!;
  const more = chart.querySelector<HTMLButtonElement>('[data-zoom=in]')!;
  let x = 0,
    y = 0,
    scale = 1,
    fitted = true,
    initial = 0.2;
  let width = 0,
    height = 0;
  function paint() {
    const w = pane.clientWidth,
      h = pane.clientHeight;
    x = Math.max(Math.min(54, w / 2) - width * scale, Math.min(w - 54, x));
    y = Math.max(Math.min(54, h / 2) - height * scale, Math.min(h - 54, y));
    stage.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    label.value = Math.round(scale * 100) + '%';
    less.disabled = scale <= Math.min(initial, 0.35);
    more.disabled = scale >= 3;
  }
  const motion = timeline();
  let zoomTarget = scale;
  function move(toX: number, toY: number, toScale: number, duration: number) {
    const start = { x, y, scale };
    zoomTarget = toScale;
    motion.play(duration, (t) => {
      stage.toggleAttribute('data-camera', t < 1);
      scale = mix(start.scale, toScale, t);
      x = mix(start.x, toX, t);
      y = mix(start.y, toY, t);
      paint();
    });
  }
  function direct() {
    motion.cancel();
    stage.removeAttribute('data-camera');
    zoomTarget = scale;
    fitted = false;
  }
  function fit(duration = 350) {
    const w = pane.clientWidth,
      h = pane.clientHeight;
    if (!w || !h || !width || !height) return;
    fitted = true;
    initial = Math.min(1.45, (w - 24) / width, (h - 24) / height);
    move((w - width * initial) / 2, (h - height * initial) / 2, initial, duration);
  }
  function zoom(factor: number, px = pane.clientWidth / 2, py = pane.clientHeight / 2, duration = 180) {
    const next = Math.max(Math.min(initial, 0.35), Math.min(3, (duration ? zoomTarget : scale) * factor));
    fitted = false;
    move(px - ((px - x) * next) / scale, py - ((py - y) * next) / scale, next, duration);
  }
  function reveal(el: HTMLElement) {
    const b = el.getBoundingClientRect(),
      r = pane.getBoundingClientRect();
    if (b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > r.bottom) {
      if (fitted) return;
      move(
        x + r.left + r.width / 2 - b.left - b.width / 2,
        y + r.top + r.height / 2 - b.top - b.height / 2,
        scale,
        220,
      );
    }
  }
  function at(e: MouseEvent, factor: number) {
    const r = pane.getBoundingClientRect();
    zoom(factor, e.clientX - r.left, e.clientY - r.top, e.type === 'wheel' ? 0 : 180);
  }
  pane.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey && !matchMedia('(pointer:fine)').matches) return;
      e.preventDefault();
      at(e, Math.exp(-Math.max(-180, Math.min(180, e.deltaY * (e.deltaMode ? 16 : 1))) * 0.002));
    },
    { passive: false },
  );
  pane.ondblclick = (e) => {
    if (!(e.target as Element).closest('button')) at(e, 1.5);
  };
  less.onclick = () => zoom(0.8);
  more.onclick = () => zoom(1.25);
  chart.querySelector<HTMLButtonElement>('[data-fit]')!.onclick = () => fit();
  pane.onkeydown = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    switch (e.key) {
      case '+':
      case '=':
        zoom(1.25);
        break;
      case '-':
        zoom(0.8);
        break;
      case '0':
        fit();
        break;
      case 'ArrowRight':
        x -= 54;
        break;
      case 'ArrowLeft':
        x += 54;
        break;
      case 'ArrowUp':
        y += 54;
        break;
      case 'ArrowDown':
        y -= 54;
        break;
      default:
        return;
    }
    if (e.key.startsWith('Arrow')) {
      direct();
      paint();
    }
    e.preventDefault();
  };
  const pointers = new Map<number, PointerEvent>();
  let moved = false;
  function cancelDrag() {
    for (const [id, e] of pointers) {
      const target = e.target as Element;
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    }
    pointers.clear();
    pane.classList.remove('dragging');
  }
  window.addEventListener('blur', cancelDrag);
  pane.onpointerdown = (e) => {
    if (e.button !== 0) return;
    if (!pointers.size) moved = false;
    pointers.set(e.pointerId, e);
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  pane.onpointermove = (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const other = Array.from(pointers.values()).find((p) => p.pointerId !== e.pointerId);
    const dx = e.clientX - last.clientX,
      dy = e.clientY - last.clientY;
    if (!moved && !other && Math.hypot(dx, dy) < 4) return;
    moved = true;
    direct();
    pane.classList.add('dragging');
    if (other) {
      const r = pane.getBoundingClientRect();
      const dist = (p: PointerEvent) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      zoom(
        dist(e) / Math.max(1, dist(last)),
        (last.clientX + other.clientX) / 2 - r.left,
        (last.clientY + other.clientY) / 2 - r.top,
        0,
      );
    }
    x += dx / (other ? 2 : 1);
    y += dy / (other ? 2 : 1);
    paint();
    pointers.set(e.pointerId, e);
  };
  pane.onpointerup =
    pane.onpointercancel =
    pane.onlostpointercapture =
      (e) => {
        pointers.delete(e.pointerId);
        if (!pointers.size) pane.classList.remove('dragging');
      };
  pane.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  const watcher = new ResizeObserver(() => {
    // 详情抽屉已逐帧改变可用宽度，直接同步，避免每帧重新起动画。
    if (fitted) fit(0);
    else {
      paint();
      const selected = stage.querySelector<HTMLElement>('.selected:not([hidden])');
      if (selected) reveal(selected);
    }
  });
  watcher.observe(pane);
  document.addEventListener(
    'astro:before-swap',
    () => {
      cancelDrag();
      window.removeEventListener('blur', cancelDrag);
      watcher.disconnect();
      motion.cancel();
    },
    {
      once: true,
    },
  );
  return {
    reveal,
    fit,
    resize(w: number, h: number, duration: number) {
      const start = { x, y, scale };
      width = w;
      height = h;
      stage.style.width = w + 'px';
      stage.style.height = h + 'px';
      fit(duration);
      const end = {
        x: (pane.clientWidth - w * initial) / 2,
        y: (pane.clientHeight - h * initial) / 2,
        scale: initial,
      };
      return { start, end };
    },
  };
}
