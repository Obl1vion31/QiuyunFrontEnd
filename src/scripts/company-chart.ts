import { companyForm } from './company-form';
import { getInspector } from './business-inspector';
import {
  departments,
  departmentKeys,
  type Department,
  jobLevels,
  levels,
  isDepartment,
  isRelation,
  jobNames,
  nodeNames,
  relationHints,
  relationLabels,
  relations,
  type JobDetail,
  type MatrixKey,
  type Relation,
} from '../data/company';

import { createViewport } from './chart-viewport';
import { box, ease, mix, morph, reduced, shiftPath, timeline, type Box } from './chart-motion';
type Point = [number, number];

const svgNS = 'http://www.w3.org/2000/svg';

// 逻辑坐标和屏幕坐标分开，缩放时文字、连线和箭头共同移动。
const tree: Record<MatrixKey, Point> = {
  executive: [840, 0],
  supervisor: [188, 190],
  salesAdmin: [702, 190],
  deliveryAdmin: [1264, 190],
  design: [0, 376],
  media: [188, 376],
  touchpoint: [376, 376],
  firstSales: [608, 376],
  secondSales: [796, 376],
  academicAffairs: [1030, 376],
  mathLead: [1500, 376],
  classAdvisor: [936, 562],
  assistant: [1124, 562],
  basic: [1312, 562],
  advanced: [1500, 562],
  researchLead: [1688, 562],
  research: [1688, 728],
  hrDirector: [-196, 190],
  recruiter: [-196, 376],
  itDirector: [1970, 190],
  itDeveloper: [1876, 376],
  itOperations: [2064, 376],
};
const ranks: Record<MatrixKey, number> = {
  executive: 675,
  supervisor: 110,
  media: 110,
  design: 0,
  touchpoint: 220,
  salesAdmin: 548,
  firstSales: 548,
  secondSales: 548,
  deliveryAdmin: 1020,
  mathLead: 1228,
  academicAffairs: 810,
  basic: 1104,
  advanced: 1104,
  research: 1350,
  researchLead: 1350,
  classAdvisor: 710,
  assistant: 907,
  hrDirector: -205,
  recruiter: -205,
  itDirector: 1620,
  itDeveloper: 1526,
  itOperations: 1714,
};
type View = Relation | 'all';
type Wire = [MatrixKey, MatrixKey, Relation];
const kinds = Object.keys(relations) as Relation[];
const wires: Wire[] = kinds.flatMap((kind) => relations[kind].map(([a, b]): Wire => [a, b, kind]));
// 折线在转角处留出圆弧，连线终点仍精确落在岗位卡片上。
function smooth(points: Point[]) {
  const approach = ([x, y]: Point, [a, b]: Point) => {
    const t = Math.min(0.5, 14 / Math.max(1, Math.hypot(a - x, b - y)));
    return [x + (a - x) * t, y + (b - y) * t];
  };
  let d = 'M' + points[0].join(' ');
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    d +=
      ' L' +
      approach(p, points[i - 1]).join(' ') +
      ' Q' +
      p.join(' ') +
      ' ' +
      approach(p, points[i + 1]).join(' ');
  }
  return d + ' L' + points[points.length - 1].join(' ');
}
// 端口按同侧的目标顺序排列。双向业务有独立的落点，不能把同一路径绘制两次。
function route([from, to, kind]: Wire, boxes: Map<MatrixKey, Box>, aligned: boolean) {
  const a = boxes.get(from)!,
    b = boxes.get(to)!;
  // 两侧主管从外侧跨过根节点，给中间主管的汇报和指派留出独立通道。
  if (kind === 'collaborate' && from === 'supervisor' && to === 'deliveryAdmin') {
    const left = a.x - 78,
      right = b.x + 78,
      y = (boxes.get('executive')?.t ?? a.t) - 28;
    const mid = (left + right) / 2;
    return `M${left} ${a.t} C${left} ${y} ${left} ${y} ${mid} ${y} S${right} ${y} ${right} ${b.t}`;
  }
  if (kind === 'collaborate' && (from === 'supervisor' || from === 'salesAdmin')) {
    const y = a.y - (aligned ? 24 : 0);
    return smooth([
      [a.r, y],
      [b.l, y],
    ]);
  }
  if (a.y === b.y) {
    if (Math.abs(a.x - b.x) > 270) {
      const y = a.b + 46;
      return smooth([
        [a.x, a.b],
        [a.x, y],
        [b.x, y],
        [b.x, b.b],
      ]);
    }
    const shift = kind === 'career' ? 13 : -13;
    return smooth([
      [a.x < b.x ? a.r : a.l, a.y + shift],
      [a.x < b.x ? b.l : b.r, b.y + shift],
    ]);
  }
  const down = a.y < b.y;
  const [u, l] = down ? [from, to] : [to, from];
  const [hi, lo] = down ? [a, b] : [b, a];
  const dir = Math.sign(lo.x - hi.x);
  const pairedPeers = aligned && (kind === 'collaborate' || u === 'media' || u === 'secondSales');
  const triple = l === 'researchLead' || l === 'research';
  const lane = pairedPeers
    ? kind === 'collaborate'
      ? -12
      : 12
    : kind === 'report'
      ? triple
        ? -18
        : -10
      : kind === 'assign'
        ? triple
          ? 0
          : 10
        : 18;
  const elbow = (points: Point[]) => smooth(down ? points : points.reverse());
  if (aligned) {
    if ((u === 'salesAdmin' && l === 'firstSales') || (u === 'mathLead' && l === 'basic')) {
      const x = Math.min(hi.l, lo.l) - 38 + lane;
      return elbow([
        [hi.l, hi.y + lane],
        [x, hi.y + lane],
        [x, lo.y - lane],
        [lo.l, lo.y - lane],
      ]);
    }
    if ((u === 'supervisor' && l !== 'media') || (u === 'academicAffairs' && l === 'assistant')) {
      const x = hi.x + 45 * dir + lane,
        end = lo.x + lane + (u === 'supervisor' ? dir * 38 : 0),
        y = hi.b + 34 - dir * lane;
      return elbow([
        [x, hi.b],
        [x, y],
        [end, y],
        [end, lo.t],
      ]);
    }
    if ((u === 'advanced' || u === 'basic') && l === 'assistant') {
      const at = lo.x + (u === 'advanced' ? 4 : kind === 'career' ? 52 : 28);
      const dy = u === 'advanced' ? 54 : kind === 'career' ? 12 : 32;
      const x = u === 'advanced' ? hi.r + 28 : hi.x + (kind === 'career' ? 0 : 24);
      return elbow([
        ...(u === 'advanced' ? [[hi.r, hi.y] as Point, [x, hi.y] as Point] : [[x, hi.b] as Point]),
        [x, lo.b + dy],
        [at, lo.b + dy],
        [at, lo.b],
      ]);
    }
  }
  // 五个部门各占一组端口，组内为汇报和指派保留独立落点。
  const slots: Partial<Record<MatrixKey, number>> = {
    hrDirector: -104, supervisor: -52, salesAdmin: 0, deliveryAdmin: 52, itDirector: 104,
  };
  const port =
    u === 'executive'
      ? dir === 0
        ? 0
        : (slots[l] ?? 0)
      : dir * (u === 'supervisor' ? 72 : hi.r - hi.l > 160 ? 52 : 44);
  const offset = u === 'executive' ? lane * 1.3 : lane;
  const start = hi.x + port + offset;
  const end = lo.x + (u === 'executive' && dir ? lane * 3 : offset);
  const dy = (lo.t - hi.b) * 0.52;
  const bend = -dir * offset * (u === 'executive' ? 0.24 : 0.44);
  // 保持斜向曲线的末端切向。限制横向偏移，避免宽跨度时箭头贴着边框滑入。
  const inset = (distance: number) =>
    Math.sign(end - start) * Math.min(Math.abs(end - start) * 0.32, distance * 0.92);
  const upper = [start, hi.b],
    lower = [end, lo.t],
    p = [start + inset(dy + bend), hi.b + dy + bend],
    q = [end - inset(dy - bend), lo.t - dy + bend];
  const [s, c, d, t] = down ? [upper, p, q, lower] : [lower, q, p, upper];
  return 'M' + s.join(' ') + ' C' + [...c, ...d, ...t].join(' ');
}
function initializeChart() {
  const chart = document.querySelector<HTMLElement>('[data-company-chart]');
  if (!chart || chart.dataset.ready) return;
  chart.dataset.ready = 'starting';
  const pane = chart.querySelector<HTMLElement>('.matrix-scroll')!;
  const load = () => {
    try {
      setupChart(chart);
      chart.dataset.ready = 'true';
    } catch (error) {
      chart.dataset.ready = 'error';
      const text = chart.querySelector('.matrix-pending span');
      if (text) text.textContent = '组织架构加载失败';
      console.error('组织架构初始化失败', error);
    }
  };
  if (pane.clientWidth > 24 && pane.clientHeight > 24) load();
  else {
    const watcher = new ResizeObserver(() => {
      if (pane.clientWidth > 24 && pane.clientHeight > 24) {
        watcher.disconnect();
        load();
      }
    });
    watcher.observe(pane);
    document.addEventListener('astro:before-swap', () => watcher.disconnect(), { once: true });
  }
}

function setupChart(chart: HTMLElement) {
  const grid = chart.querySelector<HTMLElement>('.matrix')!;
  const buttons = Array.from(grid.querySelectorAll<HTMLButtonElement>('[data-job]'));
  const keyOf = (n: HTMLElement) => n.dataset.job as MatrixKey;
  const button = (k: string) => buttons.find((b) => b.dataset.job === k);
  const svg = grid.querySelector<SVGSVGElement>('svg')!;
  const groups = chart.querySelectorAll<HTMLButtonElement>('button[data-group]');
  const modes = document.querySelectorAll<HTMLButtonElement>('[data-chart-mode]');
  const subtitle = document.querySelector('.business-toolbar__title small');
  const hint = chart.querySelector<HTMLElement>('[data-connection]')!;
  const local = chart.dataset.department;
  let mode: View = 'all';
  let focused: MatrixKey | undefined;
  const visible = (k: string) => buttons.some((b) => keyOf(b) === k && !b.inert);
  const chosen = () => wires.filter(([, , kind]) => mode === 'all' || mode === kind);
  const links = () => chosen().filter(([a, b]) => visible(a) && visible(b));
  const describe = ([a, b, kind]: Wire) => {
    if (kind === 'collaborate') return nodeNames[a] + ' 与 ' + nodeNames[b] + ' 协作';
    if (kind === 'assign') return nodeNames[a] + ' 向 ' + nodeNames[b] + ' 指派任务';
    if (kind === 'career') return nodeNames[a] + ' 可晋升为 ' + nodeNames[b];
    return nodeNames[a] + ' 向 ' + nodeNames[b] + ' 汇报';
  };
  const name = () => (mode === 'all' ? '总图' : relationLabels[mode]);
  const highlight = (k?: MatrixKey) => {
    focused = k;
    const lines = links();
    const related = lines.filter((pair) => k && pair.includes(k));
    svg
      .querySelectorAll('path[data-pair]')
      .forEach((line) =>
        line.parentElement!.classList.toggle(
          'muted',
          related.length > 0 && !!k && !line.getAttribute('data-pair')!.split(' ').includes(k),
        ),
      );
    for (const b of buttons)
      b.classList.toggle('associated', !!k && related.some((pair) => pair.includes(keyOf(b))));
    const description =
      k && mode === 'career' && button(k)?.classList.contains('team-manager')
        ? nodeNames[k] + '暂未开放晋升'
        : k
          ? related.map(describe).join('　·　') || nodeNames[k] + '在当前视图没有已定义的' + name()
          : !lines.length
            ? '当前范围暂无' + name()
            : mode === 'career'
              ? '职级相邻不会自动晋升。教师须另行任命为教研成员，才能进入教研路径。'
              : '拖动画布平移，滚轮或双指缩放。点击岗位查看职责。';
    if (hint.textContent !== description) {
      hint.textContent = description;
      if (!reduced.matches) {
        hint.getAnimations().forEach((animation) => animation.cancel());
        hint.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      }
    }
  };
  const viewport = createViewport(chart, grid);
  const align = chart.querySelector<HTMLButtonElement>('[data-levels]')!;
  const spot = chart.querySelector<HTMLSelectElement>('[data-spot]')!;
  const bands = [...grid.querySelectorAll<HTMLElement>('[data-rank]')];
  const motion = timeline();
  document.addEventListener('astro:before-swap', motion.cancel, { once: true });
  let aligned = true;
  let group = 'all';
  let previous = '';
  let previousTarget: string | null = null;
  let shown = new Map<MatrixKey, Box>();

  function layout() {
    const active = buttons.filter((b) => visible(keyOf(b)));
    for (const b of active) b.hidden = false;
    const lead = active.find((b) => b.classList.contains('team-manager'));
    const rows = levels.filter((level) => active.some((b) => jobLevels[keyOf(b)] === level));
    const coords = active.map((b) => {
      const key = keyOf(b);
      const anchor = key === 'executive' && group !== 'all' && lead ? keyOf(lead) : key;
      const level = jobLevels[key];
      const x = aligned ? ranks[anchor] : tree[anchor][0];
      const y = !aligned
        ? tree[key][1]
        : level
          ? 300 + 120 * rows.indexOf(level)
          : key === 'executive'
            ? 50
            : 170;
      return { b, x, y, key, w: b.offsetWidth, h: b.offsetHeight };
    });
    const pad = aligned ? 80 : 16;
    const left = Math.min(...coords.map(({ x, w }) => x - w / 2)) - pad;
    const extra = visible('supervisor') && visible('deliveryAdmin') ? 38 : 0;
    const managerGap = aligned && visible('executive') ? 94 : 0;
    const top = (aligned ? 0 : Math.min(...coords.map(({ y, h }) => y - h / 2)) - 18) - extra;
    const width = Math.max(...coords.map(({ x, w }) => x + w / 2)) + pad - left;
    const height = aligned
      ? 294 + 120 * rows.length + extra + managerGap
      : Math.max(...coords.map(({ y, h }) => y + h / 2)) + 70 - top;
    const boxes = new Map<MatrixKey, Box>();
    for (const { key, x, y, w, h } of coords) {
      boxes.set(key, box(x - left, y + (key === 'executive' ? 0 : managerGap) - top, w, h));
    }
    return { boxes, rows, width, height, rankTop: extra + managerGap + 240 };
  }

  // 每种关系只建一个箭头。复用同一条业务连线，断口与线共用几何和透明度。
  const element = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}) => {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const defs = element('defs');
  svg.append(defs);
  for (const kind of kinds) {
    const marker = element('marker', {
      id: 'tip-' + kind,
      orient: 'auto-start-reverse',
      viewBox: '0 0 10 10',
      refX: '10',
      refY: '5',
      markerWidth: '4.3',
      markerHeight: '4.3',
    });
    marker.append(element('path', { d: 'M0,0 L10,5 L0,10 Z', fill: 'var(--wire-' + kind + ')' }));
    defs.append(marker);
  }
  const tracks = new Map<Wire, { layer: SVGGElement; path: SVGPathElement; gap: SVGPathElement }>();
  for (const edge of wires) {
    const [a, b, kind] = edge;
    if (!button(a) || !button(b)) continue;
    const layer = element('g');
    const gap = element('path', { class: 'wire-gap' });
    const path = element('path', {
      'data-pair': a + ' ' + b,
      'data-kind': kind,
      stroke: 'var(--wire-' + kind + ')',
      'marker-end': 'url(#tip-' + kind + ')',
    });
    if (kind === 'collaborate') path.setAttribute('marker-start', 'url(#tip-' + kind + ')');
    const title = element('title');
    title.textContent = describe(edge);
    path.append(title);
    layer.append(gap, path);
    tracks.set(edge, { layer, path, gap });
  }

  function draw(
    duration: number,
    first: boolean,
    relayout: boolean,
    lastGroup: string,
    changeLayout: boolean,
  ) {
    const scene = layout();
    const { boxes, width, height, rows, rankTop } = scene;
    const camera = relayout ? viewport.resize(width, height, first ? 0 : duration) : null;
    const order = (team: string) => departmentKeys.indexOf(team as Department);
    const layers = [...new Set([...boxes.values()].map((b) => b.y))].sort((a, b) => a - b);
    const layerAt = (key: MatrixKey) => layers.indexOf(boxes.get(key)?.y ?? -1);
    const fade = (time: number, from: number, to: number, layer: number) => {
      if (first) return ease(Math.max(0, (time - (layer * 0.78) / Math.max(1, layers.length - 1)) / 0.22));
      if (!relayout) return mix(from, to, ease(time));
      return mix(from, to, ease(to ? Math.max(0, time - 0.28) / 0.72 : time / 0.53));
    };
    // 将移入、移出点换算回画布坐标。画布同时缩放、居中时，卡片仍向部门所在侧移动。
    const midX = grid.parentElement!.clientWidth / 2;
    const midY = grid.parentElement!.clientHeight / 2;
    function outside(key: MatrixKey, pos: Box, entering: boolean) {
      if (!camera || first) return pos;
      const source = entering ? camera.end : camera.start;
      const dest = entering ? camera.start : camera.end;
      const team = button(key)!.dataset.team ?? '';
      const other = entering ? lastGroup : group;
      const side =
        other !== 'all' && team !== other
          ? Math.sign(order(team) - order(other))
          : Math.sign(source.x + pos.x * source.scale - midX);
      // 同一部门整体平移，保持内部间距，避免缩放时弯折退出中的直线。
      const x =
        pos.x +
        (midX - dest.x + (side || 1) * (entering ? 170 : 320)) / dest.scale -
        (midX - source.x) / source.scale;
      const y = pos.y + (midY - dest.y) / dest.scale - (midY - source.y) / source.scale;
      return box(x, y, pos.r - pos.l, pos.b - pos.t);
    }
    const positions = buttons.flatMap((b) => {
      const key = keyOf(b);
      const old = shown.get(key);
      const next = boxes.get(key);
      if (!old && !next) {
        b.hidden = true;
        return [];
      }
      const start = old ?? outside(key, next!, true);
      const end = next ?? outside(key, old!, false);
      const alpha = old ? Number(b.style.opacity || 1) : 0;
      b.inert = !next;
      b.toggleAttribute('data-departing', !next);
      return [{ b, key, start, end, alpha, active: !!next, layer: layerAt(key) }];
    });
    const deltas = new Map(positions.map(({ key, start, end }) => [key, [end.x - start.x, end.y - start.y]]));
    const active = new Set(links());
    const paths: {
      layer: SVGGElement;
      path: SVGPathElement;
      gap: SVGPathElement;
      a: MatrixKey;
      b: MatrixKey;
      alpha: number;
      keep: boolean;
      interpolate: ReturnType<typeof morph>;
      depth: number;
    }[] = [];
    for (const [edge, { layer, path, gap }] of tracks) {
      const [a, b] = edge;
      const keep = active.has(edge);
      if (!keep && !layer.parentNode) continue;
      const alpha = layer.parentNode ? Number(layer.style.opacity || 1) : 0;
      const [ax, ay] = deltas.get(a)!;
      const [bx, by] = deltas.get(b)!;
      const last = path.getAttribute('d')!;
      const end = keep ? route(edge, boxes, aligned) : shiftPath(last, ax, ay, bx, by);
      const start = layer.parentNode ? last : shiftPath(end, -ax, -ay, -bx, -by);
      if (!layer.parentNode) svg.append(layer);
      paths.push({
        layer,
        path,
        gap,
        a,
        b,
        alpha,
        keep,
        interpolate: morph(start, end),
        depth: Math.max(layerAt(a), layerAt(b)),
      });
    }
    const stripes = bands.map((band, i) => {
      const index = rows.indexOf(levels[i]);
      const keep = aligned && index >= 0;
      const to = rankTop + Math.max(0, index) * 120;
      const from = band.hidden ? to : parseFloat(band.style.top);
      const alpha = band.hidden ? 0 : Number(band.style.opacity || 1);
      const w = band.hidden ? width : parseFloat(band.style.width);
      if (keep) band.hidden = false;
      return { band, keep, from, to: keep ? to : from, alpha, w };
    });
    const current = new Map<MatrixKey, Box>();
    shown = current;
    motion.play(duration, (progress, time) => {
      grid.toggleAttribute('data-moving', time < 1);
      // 对屏幕位置插值，抵消缩放造成的中途偏移。
      const t =
        camera && progress < 1
          ? (progress * camera.end.scale) / mix(camera.start.scale, camera.end.scale, progress)
          : progress;
      // 上下相邻的岗位改为左右相邻时，先拉开横向距离，再合并行。返回时逆序。
      const lead = changeLayout ? t * (1 - t) * (aligned ? -1 : 1) : 0;
      const tx = t + lead,
        ty = t - lead;
      for (const { b, key, start, end, alpha, active, layer } of positions) {
        const pos = box(mix(start.x, end.x, tx), mix(start.y, end.y, ty), end.r - end.l, end.b - end.t);
        current.set(key, pos);
        b.style.left = pos.l + 'px';
        b.style.top = pos.t + 'px';
        b.style.opacity = String(fade(time, alpha, Number(active), layer));
        if (time === 1 && !active) {
          b.hidden = true;
          b.removeAttribute('data-departing');
          current.delete(key);
        }
      }
      for (const { band, keep, from, to, alpha, w } of stripes) {
        if (band.hidden) continue;
        band.style.top = mix(from, to, ty) + 'px';
        band.style.width = mix(w, width, tx) + 'px';
        band.style.opacity = String(fade(time, alpha, Number(keep), 0));
        if (time === 1 && !keep) band.hidden = true;
      }
      for (const { layer, path, gap, a, b, alpha, keep, interpolate, depth } of paths) {
        if (time === 1 && !keep) {
          layer.remove();
          continue;
        }
        const d = interpolate(tx, ty, current.get(a)!, current.get(b)!);
        if (path.getAttribute('d') !== d) {
          path.setAttribute('d', d);
          gap.setAttribute('d', d);
        }
        layer.style.opacity = String(fade(time, alpha, Number(keep), depth));
      }
    });
    highlight(focused);
  }
  const display = (url: URL) => {
    const lastGroup = group;
    const lastMode = mode;
    const lastAligned = aligned;
    const g = local ?? url.searchParams.get('group'),
      m = url.searchParams.get('mode');
    group = isDepartment(g ?? '') ? g! : 'all';
    mode = isRelation(m) ? m : 'all';
    chart.dataset.shown = group;
    chart.dataset.mode = mode;
    modes.forEach((b) => {
      const on = b.dataset.chartMode === mode;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('active', on);
    });
    groups.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
    if (subtitle)
      subtitle.textContent = (isDepartment(group) ? departments[group] : '全部部门') + ' · ' + name();
    const legends = chart.querySelector<HTMLElement>('.chart-legends')!;
    if (previous && mode !== lastMode && !reduced.matches) {
      legends.getAnimations().forEach((animation) => animation.cancel());
      legends.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
    }
    for (const label of chart.querySelectorAll<HTMLElement>('[data-legend]')) {
      const kind = label.dataset.legend as Relation;
      label.hidden = mode !== 'all' && mode !== kind;
      label.querySelector('span')!.textContent = mode === 'all' ? relationLabels[kind] : relationHints[kind];
    }
    aligned = url.searchParams.get('layout') !== 'compact';
    align.setAttribute('aria-pressed', String(aligned));
    align.title = aligned ? '切换到紧凑布局' : '按职级对齐';
    const inTeam = (b: HTMLElement) => group === 'all' || !b.dataset.team || b.dataset.team === group;
    const current = button(url.searchParams.get('focus') ?? '');
    const target = current && inTeam(current) ? keyOf(current) : null;
    for (const opt of spot.options) opt.hidden = opt.disabled = !inTeam(opt);
    spot.value = target ?? '';
    const subset = new Set(wires.filter((pair) => !target || pair.includes(target)).flat());
    for (const b of buttons) {
      const id = keyOf(b);
      b.inert = !inTeam(b) || (!!target && target !== id && !subset.has(id));
      if (b.classList.contains('team-manager')) {
        if (mode === 'career') b.title = '暂未开放晋升';
        else b.removeAttribute('title');
      }
      b.classList.toggle('spotlight', target === id);
    }
    const next = [group, aligned, target].join(':');
    const first = previous === '';
    const relayout = previous !== next;
    if (!relayout && lastMode === mode) return;
    const duration = first
      ? url.searchParams.has('job')
        ? 0
        : 920
      : lastGroup !== group
        ? 380
        : lastAligned !== aligned
          ? 400
          : previousTarget !== target
            ? 350
            : 240;
    previous = next;
    previousTarget = target;
    for (const b of buttons) {
      const id = keyOf(b);
      document.getElementById('links-' + id)!.textContent =
        mode === 'career' && b.classList.contains('team-manager')
          ? '暂未开放晋升'
          : links()
              .filter((pair) => pair.includes(id))
              .map(describe)
              .join('。');
    }
    focused = buttons.find((b) => !b.inert && b.classList.contains('selected'))?.dataset.job as
      | MatrixKey
      | undefined;
    draw(duration, first, relayout, lastGroup, !first && lastAligned !== aligned);
  };
  display(new URL(location.href));
  grid.inert = false;
  grid.style.removeProperty('visibility');
  chart.querySelector('.matrix-pending')?.remove();
  const detail = chart.querySelector<HTMLElement>('#job-detail')!;
  const inspector = getInspector(detail, {
    parameter: 'job',
    localParameters: ['group', 'mode', 'job', 'focus', 'layout'],
    onContextChange: display,
    render: (id) => {
      detail.querySelector('[data-role-title]')!.textContent = nodeNames[keyOf(button(id) ?? buttons[0])];
      detail
        .querySelectorAll<HTMLElement>('[data-detail]')
        .forEach((n) => (n.hidden = n.dataset.detail !== id));
    },
    select: (id) => {
      for (const b of buttons) {
        b.classList.toggle('selected', keyOf(b) === id);
        b.setAttribute('aria-expanded', String(keyOf(b) === id));
      }
      highlight(id && visible(id) ? keyOf(button(id)!) : undefined);
    },
  });
  function openNode(b: HTMLButtonElement, history = true) {
    inspector.open(keyOf(b), b, history);
    viewport.reveal(b);
  }
  for (const b of buttons) {
    b.onclick = () => openNode(b);
    b.onfocus = () => {
      if (b.matches(':focus-visible')) viewport.reveal(b);
      highlight(keyOf(b));
    };
    b.onpointerenter = () => {
      if (!inspector.selected) highlight(keyOf(b));
    };
    b.onblur = b.onpointerleave = () =>
      highlight(inspector.selected ? keyOf(button(inspector.selected) ?? b) : undefined);
  }
  function update(params: Record<string, string | null>) {
    if (inspector.selected) inspector.close(false);
    inspector.setLocalParameters({ ...params, job: null });
  }
  for (const b of modes)
    b.onclick = () => {
      if (mode !== b.dataset.chartMode)
        inspector.setLocalParameters({
          mode: b.dataset.chartMode === 'all' ? null : b.dataset.chartMode!,
        });
    };
  for (const b of groups)
    b.onclick = () => {
      if (group !== b.dataset.group)
        update({
          group: b.dataset.group === 'all' ? null : b.dataset.group!,
          focus: null,
        });
    };
  align.onclick = () => update({ layout: aligned ? 'compact' : null });
  spot.onchange = () => update({ focus: spot.value || null });
  chart.querySelector<HTMLButtonElement>('[data-reset-map]')!.onclick = () => {
    const onlyZoom = group === 'all' && aligned && !spot.value;
    update({ group: null, mode: null, layout: null, focus: null });
    if (onlyZoom) viewport.fit();
  };
  const selected = new URL(location.href).searchParams.get('job');
  if (selected === 'teacher' && visible('basic')) {
    const url = new URL(location.href);
    url.searchParams.set('job', 'basic');
    history.replaceState(history.state, '', url);
  }
  const active = button(selected === 'teacher' ? 'basic' : (selected ?? ''));
  if (active && !active.hidden) openNode(active, false);
  const data = chart.querySelector('[data-job-data]');
  if (data) setupEditor(chart, JSON.parse(data.textContent!));
}
initializeChart();
document.addEventListener('astro:page-load', initializeChart);

function setupEditor(root: HTMLElement, positions: JobDetail[]) {
  let current: JobDetail;
  const { form, open } = companyForm('job-editor', async () => {
    const { key, ...expected } = current;
    return {
      url: root.dataset.department ? '/api/department-position' : '/api/company',
      body: {
        kind: 'position',
        key,
        expected,
        ...expected,
        ...Object.fromEntries(new FormData(form)),
      },
    };
  });
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-edit-job]'))
    b.onclick = () => {
      current = positions.find((p) => p.key === b.dataset.editJob)!;
      form.querySelector('h2')!.textContent = '编辑' + jobNames[current.key] + '职责';
      for (const key of ['responsibilities', 'collaboration'] as const)
        (form.elements.namedItem(key) as HTMLTextAreaElement).value = current[key];
      open();
    };
}
