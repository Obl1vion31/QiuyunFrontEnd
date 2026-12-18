import { companyForm } from './company-form';
import { getInspector } from './business-inspector';
import {
  departments,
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
type Point = [number, number];
type Box = { l: number; r: number; t: number; b: number; x: number; y: number };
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
};
const ranks: Record<MatrixKey, number> = {
  executive: 675,
  supervisor: 110,
  media: 110,
  design: 0,
  touchpoint: 220,
  salesAdmin: 445,
  firstSales: 445,
  secondSales: 445,
  deliveryAdmin: 1005,
  mathLead: 1228,
  academicAffairs: 810,
  basic: 1104,
  advanced: 1104,
  research: 1350,
  researchLead: 1350,
  classAdvisor: 710,
  assistant: 907,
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
function route([from, to, kind]: Wire, boxes: Map<MatrixKey, Box>, all: boolean, aligned: boolean) {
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
    if (Math.abs(a.x - b.x) > 270 && (all || kind !== 'career')) {
      const y = a.b + 46;
      return smooth([
        [a.x, a.b],
        [a.x, y],
        [b.x, y],
        [b.x, b.b],
      ]);
    }
    const shift = all ? (kind === 'career' ? 13 : -13) : 0;
    return smooth([
      [a.x < b.x ? a.r : a.l, a.y + shift],
      [a.x < b.x ? b.l : b.r, b.y + shift],
    ]);
  }
  const down = a.y < b.y;
  const [u, l] = down ? [from, to] : [to, from];
  const [hi, lo] = down ? [a, b] : [b, a];
  const dir = Math.sign(lo.x - hi.x);
  const both = all;
  const pairedPeers = aligned && (kind === 'collaborate' || u === 'media' || u === 'secondSales');
  const triple = l === 'researchLead' || l === 'research';
  const lane = !both
    ? 0
    : pairedPeers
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
      const side = u === 'mathLead' ? -1 : 1;
      const x = (side === 1 ? hi.r + 32 : lo.l - 32) + lane;
      return elbow([
        [side === 1 ? hi.r : hi.l, hi.y - side * lane],
        [x, hi.y - side * lane],
        [x, lo.y + side * lane],
        [side === 1 ? lo.r : lo.l, lo.y + side * lane],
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
  const slots: Partial<Record<MatrixKey, number>> = { supervisor: -88, salesAdmin: 0, deliveryAdmin: 88 };
  const port =
    u === 'executive'
      ? dir === 0
        ? 0
        : (slots[l] ?? 0)
      : dir * (u === 'supervisor' ? 72 : hi.r - hi.l > 160 ? 52 : 44);
  const offset = u === 'executive' ? lane * 2 : lane;
  const bend = u === 'executive' ? -dir * offset * 0.68 : 0;
  const start = hi.x + port + offset,
    end = lo.x + offset,
    dy = (lo.t - hi.b) * 0.52;
  const upper = [start, hi.b],
    lower = [end, lo.t],
    p = [start, hi.b + dy + bend],
    q = [end, lo.t - dy + bend];
  const [s, c, d, t] = down ? [upper, p, q, lower] : [lower, q, p, upper];
  return 'M' + s.join(' ') + ' C' + [...c, ...d, ...t].join(' ');
}
// 只在新画布就绪时展开。连线仍按业务方向存储，向上汇报的线从末端向下显现。
function revealTree(chart: HTMLElement, stage: HTMLElement, buttons: HTMLButtonElement[]) {
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const animations: Animation[] = [];
  const controller = new AbortController();
  const signal = controller.signal;
  const stop = () => {
    controller.abort();
    for (const animation of animations) animation.cancel();
  };
  const start = () => {
    stage.inert = false;
    stage.style.removeProperty('visibility');
    chart.querySelector('.matrix-pending')?.remove();
    if (media.matches || buttons.some((b) => b.classList.contains('selected')) || !stage.animate) return;
    const timing = (delay: number, duration: number): KeyframeAnimationOptions => ({
      delay,
      duration,
      easing: 'ease-out',
      fill: 'backwards',
    });
    const row = (key: MatrixKey) => tree[key][1];
    const visibleRows = [
      ...new Set(buttons.filter((b) => !b.hidden).map((b) => row(b.dataset.job as MatrixKey))),
    ].sort((a, b) => a - b);
    const layer = (key: MatrixKey) => visibleRows.indexOf(row(key));
    const times = [0, 150, 350, 550, 750, 900];
    const draw = (el: Element, frames: Keyframe[], when: KeyframeAnimationOptions) =>
      animations.push(el.animate(frames, when));
    for (const b of buttons) {
      if (b.hidden) continue;
      const index = layer(b.dataset.job as MatrixKey);
      const delay = times[index] + (index ? 60 : 0);
      draw(
        b,
        [
          { opacity: 0, transform: 'translateY(-5px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        timing(delay, times[index + 1] - delay),
      );
    }
    for (const line of stage.querySelectorAll<SVGPathElement>('path[data-pair]')) {
      const [from, to] = line.dataset.pair!.split(' ') as [MatrixKey, MatrixKey];
      const branch =
        line.dataset.kind === 'report' || (chart.dataset.mode === 'assign' && row(from) < row(to));
      const index = Math.max(layer(from), layer(to));
      const when = branch ? timing(times[index], 120) : timing(times[visibleRows.length], 200);
      const gap = line.previousElementSibling;
      if (gap?.classList.contains('wire-gap')) draw(gap, [{ opacity: 0 }, { opacity: 1 }], when);
      if (line.dataset.kind === 'collaborate') {
        draw(line, [{ opacity: 0 }, { opacity: 1 }], when);
      } else {
        const len = line.getTotalLength();
        const offset = (row(from) > row(to) ? -1 : 1) * len;
        draw(
          line,
          [
            { strokeDasharray: String(len), strokeDashoffset: String(offset), opacity: 0 },
            { strokeDasharray: String(len), strokeDashoffset: '0', opacity: 1 },
          ],
          when,
        );
      }
    }
    for (const event of [
      'pointerdown',
      'wheel',
      'keydown',
      'click',
      'astro:before-swap',
      'visibilitychange',
    ]) {
      document.addEventListener(event, stop, { capture: true, passive: true, signal });
    }
    window.addEventListener('popstate', stop, { signal });
    media.addEventListener('change', stop, { signal });
    void Promise.allSettled(animations.map((a) => a.finished)).then(() => controller.abort());
  };
  try {
    start();
  } catch (error) {
    console.warn('已切换为静态组织架构', error);
    stop();
  }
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
  const visible = (k: string) => buttons.some((b) => keyOf(b) === k && !b.hidden);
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
        line.classList.toggle(
          'muted',
          related.length > 0 && !!k && !line.getAttribute('data-pair')!.split(' ').includes(k),
        ),
      );
    for (const b of buttons)
      b.classList.toggle('associated', !!k && related.some((pair) => pair.includes(keyOf(b))));
    hint.textContent =
      k && mode === 'career' && button(k)?.classList.contains('team-manager')
        ? nodeNames[k] + '暂未开放晋升'
        : k
          ? related.map(describe).join('　·　') || nodeNames[k] + '在当前视图没有已定义的' + name()
          : !lines.length
            ? '当前范围暂无' + name()
            : mode === 'career'
              ? '职级相邻不会自动晋升。教师须另行任命为教研成员，才能进入教研路径。'
              : '拖动画布平移，滚轮或双指缩放。点击岗位查看职责。';
  };
  const viewport = createViewport(chart, grid);
  const align = chart.querySelector<HTMLButtonElement>('[data-levels]')!;
  const spot = chart.querySelector<HTMLSelectElement>('[data-spot]')!;
  let aligned = false,
    previous = '';
  function layout() {
    const visibleButtons = buttons.filter((b) => !b.hidden);
    const lead = visibleButtons.find((b) => b.classList.contains('team-manager'));
    const fx = (key: MatrixKey) => {
      if (key === 'executive' && group !== 'all' && lead) key = keyOf(lead);
      return aligned ? ranks[key] : tree[key][0];
    };
    const coords = visibleButtons.map((b) => {
      const key = keyOf(b),
        level = jobLevels[key];
      const x = fx(key);
      let y = tree[key][1];
      if (aligned) y = level ? 300 + 120 * levels.indexOf(level) : key === 'executive' ? 50 : 170;
      return { b, x, y };
    });
    const pad = aligned ? 80 : 16;
    const left = Math.min(...coords.map(({ b, x }) => x - b.offsetWidth / 2)) - pad;
    const arch = visible('supervisor') && visible('deliveryAdmin');
    // 职级视图里也为管理层的双向连线留足弯曲空间。
    const extra = arch ? 38 : 0;
    const managerGap = aligned && visible('executive') ? 62 : 0;
    const top = aligned ? -extra : Math.min(...coords.map(({ b, y }) => y - b.offsetHeight / 2)) - 18 - extra;
    grid.style.setProperty('--rank-top', extra + managerGap + 'px');
    const width = Math.max(...coords.map(({ b, x }) => x + b.offsetWidth / 2)) + pad - left;
    const height = aligned
      ? 894 + extra + managerGap
      : Math.max(...coords.map(({ b, y }) => y + b.offsetHeight / 2)) + 70 - top;
    for (const { b, x, y } of coords) {
      b.style.left = x - left - b.offsetWidth / 2 + 'px';
      b.style.top = y + (keyOf(b) === 'executive' ? 0 : managerGap) - top - b.offsetHeight / 2 + 'px';
    }
    for (const row of grid.querySelectorAll<HTMLElement>('.level-band')) row.hidden = !aligned;
    viewport.resize(width, height);
  }
  const draw = () => {
    const boxes = new Map<MatrixKey, Box>();
    for (const b of buttons) {
      if (b.hidden) continue;
      const l = b.offsetLeft,
        t = b.offsetTop,
        w = b.offsetWidth,
        h = b.offsetHeight;
      boxes.set(keyOf(b), {
        l,
        t,
        r: l + w,
        b: t + h,
        x: l + w / 2,
        y: t + h / 2,
      });
    }
    svg.replaceChildren();
    for (const kind of kinds) {
      const marker = document.createElementNS(svgNS, 'marker');
      marker.id = 'tip-' + kind;
      marker.setAttribute('orient', 'auto-start-reverse');
      marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '9');
      marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '4.3');
      marker.setAttribute('markerHeight', '4.3');
      const tip = document.createElementNS(svgNS, 'path');
      tip.setAttribute('d', 'M0,0 L10,5 L0,10 Z');
      tip.setAttribute('fill', 'var(--wire-' + kind + ')');
      marker.append(tip);
      svg.append(marker);
    }
    for (const edge of links()) {
      const [a, b, kind] = edge;
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', route(edge, boxes, mode === 'all', aligned));
      if (aligned) {
        const gap = path.cloneNode() as SVGPathElement;
        gap.setAttribute('class', 'wire-gap');
        svg.append(gap);
      }
      path.setAttribute('data-pair', a + ' ' + b);
      path.setAttribute('data-kind', kind);
      path.setAttribute('stroke', 'var(--wire-' + kind + ')');
      path.setAttribute('marker-end', 'url(#tip-' + kind + ')');
      if (kind === 'collaborate') path.setAttribute('marker-start', 'url(#tip-' + kind + ')');
      const title = document.createElementNS(svgNS, 'title');
      title.textContent = describe(edge);
      path.append(title);
      svg.append(path);
    }
    highlight(focused);
  };
  let group = 'all';
  const display = (url: URL) => {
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
    for (const label of chart.querySelectorAll<HTMLElement>('[data-legend]')) {
      const kind = label.dataset.legend as Relation;
      label.hidden = mode !== 'all' && mode !== kind;
      label.querySelector('span')!.textContent = mode === 'all' ? relationLabels[kind] : relationHints[kind];
    }
    aligned = url.searchParams.get('layout') === 'levels';
    align.setAttribute('aria-pressed', String(aligned));
    const inTeam = (b: HTMLElement) => group === 'all' || !b.dataset.team || b.dataset.team === group;
    const current = button(url.searchParams.get('focus') ?? '');
    const target = current && inTeam(current) ? keyOf(current) : null;
    for (const opt of spot.options) opt.hidden = opt.disabled = !inTeam(opt);
    spot.value = target ?? '';
    const subset = new Set(wires.filter((pair) => !target || pair.includes(target)).flat());
    for (const b of buttons) {
      const id = keyOf(b);
      b.hidden = !inTeam(b) || (!!target && target !== id && !subset.has(id));
      if (b.classList.contains('team-manager')) {
        if (mode === 'career') b.title = '暂未开放晋升';
        else b.removeAttribute('title');
      }
      b.classList.toggle('spotlight', target === id);
    }
    const next = [group, aligned, target].join(':');
    if (previous !== next) {
      layout();
      previous = next;
    }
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
    focused = buttons.find((b) => !b.hidden && b.classList.contains('selected'))?.dataset.job as
      | MatrixKey
      | undefined;
    draw();
  };
  display(new URL(location.href));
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
  align.onclick = () => update({ layout: aligned ? null : 'levels' });
  spot.onchange = () => update({ focus: spot.value || null });
  chart.querySelector<HTMLButtonElement>('[data-reset-map]')!.onclick = () => {
    update({ group: null, mode: null, layout: null, focus: null });
    viewport.fit();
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
  revealTree(chart, grid, buttons);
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
