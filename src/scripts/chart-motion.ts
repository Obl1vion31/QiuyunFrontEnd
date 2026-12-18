// 每次切换从当前帧接续。直接操作画布时可以只中断镜头，不打断岗位与连线的进退。
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
export const ease = (t: number) => 1 - (1 - Math.min(1, t)) ** 2;
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function timeline() {
  let frame = 0;
  const cancel = () => cancelAnimationFrame(frame);
  function play(duration: number, paint: (progress: number, time: number) => void) {
    cancel();
    const start = performance.now();
    function tick(now: number) {
      const t =
        !duration || reduced.matches || document.hidden
          ? 1
          : Math.min(1, Math.max(0, now - start) / duration);
      paint(ease(t), t);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    tick(start);
  }
  return { play, cancel };
}

export type Box = { l: number; r: number; t: number; b: number; x: number; y: number };

export function box(x: number, y: number, w: number, h: number): Box {
  return { x, y, l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
}

const number = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi;
function coordinates(d: string) {
  return d.match(number)!.map(Number);
}

// 新进和退出连线保留原来走向，两端的偏移分别跟随对应岗位。
export function shiftPath(d: string, ax: number, ay: number, bx: number, by: number) {
  const count = coordinates(d).length / 2 - 1;
  let i = 0;
  return d.replace(number, (n) => {
    const t = Math.floor(i / 2) / count;
    return String(+n + (i++ % 2 ? mix(ay, by, t) : mix(ax, bx, t)));
  });
}

function sample(d: string) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  return Array.from({ length: 41 }, (_, i) => {
    const point = path.getPointAtLength((length * i) / 40);
    return [point.x, point.y];
  }).flat();
}

// 布局切换时端口可能从侧边移到顶边。沿卡片轮廓移动，避免箭头走进卡片内部。
function pin(points: number[], index: number, bounds: Box) {
  const dx = points[index] - bounds.x;
  const dy = points[index + 1] - bounds.y;
  const factor = Math.max(Math.abs(dx) / (bounds.r - bounds.x), Math.abs(dy) / (bounds.b - bounds.y));
  if (factor < 0.001) return;
  points[index] = bounds.x + dx / factor;
  points[index + 1] = bounds.y + dy / factor;
}

// 换边时曲线的一部分会进入卡片，先去掉被遮住的采样点，让箭尖始终留在可见边缘。
function trim(points: number[], bounds: Box, first: boolean) {
  while (points.length > 4) {
    const i = first ? 2 : points.length - 4;
    if (points[i] < bounds.l || points[i] > bounds.r || points[i + 1] < bounds.t || points[i + 1] > bounds.b)
      break;
    points.splice(first ? 0 : -2, 2);
  }
}

export function morph(from: string, to: string) {
  if (from === to) return () => to;
  // 同类型路径直接移动控制点。只有折线与曲线互换时才在切换前采样一次。
  const same = from.replace(number, '') === to.replace(number, '');
  const a = same ? coordinates(from) : sample(from);
  const b = same ? coordinates(to) : sample(to);
  return (tx: number, ty: number, start: Box, end: Box) => {
    if (tx <= 0 && ty <= 0) return from;
    if (tx >= 1 && ty >= 1) return to;
    const points = a.map((v, i) => mix(v, b[i], i % 2 ? ty : tx));
    if (!same) {
      trim(points, start, true);
      trim(points, end, false);
    }
    pin(points, 0, start);
    pin(points, points.length - 2, end);
    if (!same) return 'M' + points.join(' ');
    let i = 0;
    return to.replace(number, () => String(points[i++]));
  };
}
