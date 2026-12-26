import {legacyInterviewCourse} from '../data/course-names';
import {operationTypeLabels,configuredOperationType,bookingTypeGroups} from '../db/operation-types';
const icon = (key, size = 16) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;flex:none"><path d="' +
  {
    down: 'M6 9l6 6 6-6',
    right: 'M9 6l6 6-6 6',
    left: 'M15 6L9 12l6 6',
    check: 'M5 12l4 4L19 6',
    calendar:
      'M3 7a2 2 0 012-2h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2zM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2',
    more: 'M5 12h14M12 5v14',
    close: 'M6 6l12 12M6 18L18 6',
    arr: 'M3 12h17M14 6l6 6-6 6',
    info: 'M12 17v-5M12 7.8v.5M3 12a9 9 0 1018 0a9 9 0 10-18 0',
    time: 'M12 7v6l4 2M3 12a9 9 0 1018 0a9 9 0 10-18 0',
    edit: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
    stack: 'M3 7L12 3l9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
    find: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 100-13M16 16l5 5',
  }[key] +
  '"/></svg>';

import { getInspector } from './business-inspector.ts';
import {
  setBusinessScrollLock,
  showBusinessDialog,
  closeBusinessDialog,
  businessConfirm,
  bindBusinessBackdrop,
} from './business-dialog.ts';
import { courseTone } from '../data/course-colors.ts';

import { annualProject } from '../db/annual-project';
import { initializeAnnualOrder } from './annual-plan-order';
import { beginWrite } from './business-write';
import { businessDateTime } from './business-date';
import {
  normalizeSnapshot,
  formatSlotRange,
  annualWindow,
  annualSlot,
  blockDates,
} from '../db/annual-plan-rules.mjs';

export function initializeAnnualBoard() {
  const source = document.getElementById('annual-data');
  const controller = new AbortController(),
    signal = controller.signal;
  const on = (target, type, fn, capture = false) => target.addEventListener(type, fn, { capture, signal });
  const data = JSON.parse(source.textContent);
  const can = (op) => data.permissions['annual.' + op] !== 'disabled';
  const year = data.selectedYear;
  const sections = data.sections.filter(
    (t) => (t.subjectId && t.subjectId !== 'temporary') || data.rows.some((r) => r.sectionKey === t.key),
  );
  sections.sort((a, b) => Number(b.subjectId === 'step') - Number(a.subjectId === 'step'));
  const subjects = Object.fromEntries(
    sections.map((t) => [t.subjectId || t.key, data.subjects.find((s) => s.id === t.subjectId)?.name || t.label]),
  );
  const kinds = { h: '硬推广', s: '软推广', n: '非推广' };
  const options = (r) => data.categories.filter((t) => t.subjectId === r.s && t.kind === r.kind);
  const q = (s, t = document) => t.querySelector(s),
    all = (s, t = document) => Array.from(t.querySelectorAll(s));
  const clone = structuredClone,
    fmt = JSON.stringify,
    esc = (x) =>
      String(x ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
  const tone = (s) => courseTone(subjects[s], 4);
  const presets = ['月初', '上旬', '中旬', '下旬', '月末'],
    dates = ['一', '二', '三', '四', '五', '六', '日'];
  const pad = (n) => String(n).padStart(2, '0'),
    iso = (y, m, d) => y + '-' + pad(m) + '-' + pad(d),
    month = (d) => Number(d.slice(5, 7)),
    day = (d) => Number(d.slice(-2)),
    last = (m, y = year) => new Date(y, m, 0).getDate();
  const shift = (s, n) => new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10),
    days = (s, e) => Math.round((Date.parse(e) - Date.parse(s)) / 86400000) + 1;
  // 月序相对当前年，0 是上年 12 月，13 是次年 1 月。日历和展开层可以越过两端。
  const indexOfDate = (d) => (+d.slice(0, 4) - year) * 12 + month(d);
  const yOf = (m) => year + Math.floor((m - 1) / 12),
    mo = (m) => ((((m - 1) % 12) + 12) % 12) + 1;
  const at = (m, d = 1) => iso(yOf(m), mo(m), d);
  const { start: visibleStart, end: visibleEnd } = annualWindow(year);
  const overlaps = (a, b) => a <= visibleEnd && b >= visibleStart;
  const longdate = (d) => d.replaceAll('-', '.');
  const pretty = (v) =>
    (+v.slice(0, 4) === year ? '' : v.slice(0, 4) + ' 年 ') + month(v) + ' 月 ' + day(v) + ' 日';
  const span = (a, b) =>
    a === b
      ? pretty(a)
      : +a.slice(0, 4) !== year || +b.slice(0, 4) !== year
        ? longdate(a) + ' — ' + longdate(b)
        : pretty(a) + ' — ' + pretty(b);
  // 画时间条仍用日期。显示时分别还原两端的选择，跨年时根据实际年份补齐年份。
  function roughDate(b, key) {
    const label = b.guess?.split(' 至 ').at(key === 'a' ? 0 : -1);
    const part = presets.find((p) => label?.endsWith(p));
    if (!part || !b[key]) return '';
    return month(b[key]) + (part.startsWith('月') ? '' : '月') + part;
  }
  function boundsOf(t, a = t.a, b = t.b) {
    return { a, b, start: a === t.a ? roughDate(t,'a') : '', end: b === t.b ? roughDate(t,'b') : '' };
  }
  function formatted({a,b,start,end}, mode = 'normal') {
    const crossYear = a.slice(0,4) !== b.slice(0,4);
    const withYear = mode === 'full' || mode === 'detail' ||
      (mode === 'normal' && (crossYear || +a.slice(0,4) !== year));
    const label = (d, part, showYear) => {
      if (mode === 'short') return part || smallDate(d);
      const md = part ? part.replace('月',' 月') : month(d) + ' 月 ' + day(d) + ' 日';
      return showYear ? d.slice(0,4) + ' 年 ' + md : md;
    };
    const left = label(a, start, withYear);
    if (start === end && (a === b || (start && !crossYear))) return left;
    const right = label(b, end, withYear && (mode !== 'detail' || crossYear));
    return left + (mode === 'short' ? ' – ' : ' — ') + right;
  }
  const dateName = (b) => b.guess ? formatted(boundsOf(b)) : span(b.a,b.b),
    preName = (m, i) =>
      (yOf(m) === year ? '' : yOf(m) + ' 年 ') + mo(m) + (i === 0 || i === 4 ? '' : '月') + presets[i];
  const refDay = (m, i) =>
    [
      [1, 5],
      [1, 10],
      [11, 20],
      [21, last(m)],
      [last(m) - 4, last(m)],
    ][i].map((d) => at(m, d));
  const rawAngle = (d, end = 0) =>
    ((indexOfDate(d) + (day(d) - 1 + end) / last(month(d), +d.slice(0, 4))) * 100) / 14;
  const angle = (d, e = 0) => Math.max(0, Math.min(100, rawAngle(d, e)));
  const point = (a, b) => 'left:' + angle(a) + '%;width:' + (angle(b, 1) - angle(a)) + '%';
  const fees = (b) =>
    b.fee || (!['full', 'two'].includes(b.mode) ? [] : [[b.a, b.mode === 'full' ? b.b : b.stop]]);
  const union = (ranges) =>
    ranges
      .slice()
      .sort((x, y) => x[0].localeCompare(y[0]))
      .reduce((out, [a, b]) => {
        const z = out.at(-1);
        if (z && shift(z[1], 1) >= a) {
          if (b > z[1]) z[1] = b;
        } else out.push([a, b]);
        return out;
      }, []);
  const stageNames = { paid: '付费投放', free: '非推广', organicOnly: '自然流观察', undecided: '投放方式待定' };
  const labelMode = (b) =>
    b.mode === 'full'
      ? '全程付费'
      : b.mode === 'two'
        ? '先付费后看自然流'
        : b.mode === 'old'
          ? '原有付费区间'
          : b.mode === 'na'
            ? '非推广'
            : b.mode === 'org'
              ? '自然流观察'
              : stageNames.undecided;

  function toPeriod(t, kind, ownerYear) {
    const props = { blockId:t.blockId, caption: t.note, label: t.label, order: t.sortOrder };
    if (t.timing) return { ...props, ...t.timing };
    const convert = (range) => blockDates(range, ownerYear);
    const [a, b] = convert(t),
      fee = t.promotionRanges.map(convert),
      stop = fee[0]?.[1] || '';
    const mode =
      kind === 'n'
        ? 'na'
        : !fee.length
          ? 'org'
          : fee.length === 1 && fee[0][0] === a
            ? stop === b
              ? 'full'
              : 'two'
            : 'old';
    return { ...props, a, b, mode, stop, fromHalf: true, fee };
  }
  function toRecord(raw) {
    const cat = data.categories.find((t) => t.subjectId === raw.subjectId && t.id === raw.categoryId);
    const kind = raw.promotionKind || cat?.kind || (raw.countsTowardPromotion ? 'h' : 'n');
    return {
      raw,
      project: annualProject(raw, kind),
      id: raw.id,
      ver: raw.currentVersionNumber,
      s: raw.subjectId || raw.sectionKey,
      kind,
      past: !raw.promotionKind,
      type: cat?.title || raw.categoryName || '',
      name: raw.rowName,
      active: raw.isActive,
      note: raw.note,
      products: raw.productTargets || [],
      links: raw.links.map((x) => ({ url: x.url, title: x.label, order: x.sortOrder })),
      blocks: raw.blocks.map((b) => toPeriod(b, kind, raw.year)),
    };
  }
  const records = data.rows.map(toRecord);
  let sub = 'all',
    selected = null,
    folded = new Set(),
    summary = true,
    showOff = false,
    scroller = 0,
    toastid,
    draft = null,
    selectBlock = -1;
  const yr = () => ({ memo: data.yearInfo?.instructions || '' }),
    rows = () => records.slice().sort((a, b) => a.raw.sortOrder - b.raw.sortOrder),
    rowBy = (id) => records.find((v) => v.id === id),
    subjectsShown = () => Object.keys(subjects).filter((s) => sub === 'all' || sub === s);
  const app = q('.business-console-content'),
    panel = q('.inspector[data-inspector]'),
    modal = q('#row-dialog'),
    form = q('#row-form'),
    main = q('.form-content', modal),
    footer = q('footer', modal);

  const launch = q('[data-open-new]');
  launch.dataset.act = 'add';
  q('[data-copy-year]').dataset.act = 'copy';
  q('[data-edit-year]').dataset.act = 'memo';
  main.classList.add('annualForm');
  modal.setAttribute('data-dialog-cancel-managed', 'true');
  form.noValidate = true;
  const outerNav = q('.section-jumps');
  let notice = document.createElement('div');
  notice.className = 'rvToast';
  notice.setAttribute('role', 'status');
  document.body.append(notice);
  function toast(m) {
    notice.classList.remove('retry');
    notice.textContent = m;
    notice.classList.add('on');
    clearTimeout(toastid);
    toastid = setTimeout(() => notice.classList.remove('on'), 3000);
  }

  const operation = {
    add: 'create',
    time: 'edit',
    deletePeriod: 'edit',
    order: data.permissions['annual.toggle'] === 'direct' ? 'toggle' : 'edit',
    activate: 'toggle',
    restore: 'restore',
    bind: 'edit',
  };
  const btn = (act, txt, cls = '', attrs = '') => {
    if (['editExam','newExam','removeExam','matchExam','examMatch'].includes(act)&&data.permissions['annual.edit']!=='direct')return '';
    if (operation[act] && !can(operation[act])) return cls === 'rvGrip' ? '<span></span>' : '';
    if (act === 'sop' && !can('edit')) {
      if (cls === 'link') return '';
      act = 'readSop';
    }
    return (
      '<button type="button" data-act="' + act + '" class="rvBtn ' + cls + '" ' + attrs + '>' + txt + '</button>'
    );
  };
  const val = (name, x) => ' data-' + name + '="' + esc(x) + '" ';
  const opt = (a, b) => '<option value="' + esc(a) + '" ' + (b ? 'selected' : '') + '>';
  const select = (field, pairs, now, lab = '') =>
    '<select data-field="' +
    field +
    '" aria-label="' +
    esc(lab || field) +
    '">' +
    pairs.map(([x, v]) => opt(x, now == x) + esc(v) + '</option>').join('') +
    '</select>';
  const stamp = (text, cls = '') => '<span class="rvTag ' + cls + '">' + esc(text) + '</span>';
  const arrow = (on) => icon(on ? 'down' : 'right', 15);

  const hdr = () =>
    Array.from(
      { length: 14 },
      (_, m) =>
        '<button type="button" class="rvMonth" data-act="monthList" data-month="' +
        m +
        '" aria-label="查看 ' +
        yOf(m) +
        ' 年 ' +
        mo(m) +
        ' 月安排">' +
        (m === 0 || m === 13 ? '<small>' + yOf(m) + ' 年</small>' : '') +
        '<span>' +
        mo(m) +
        ' 月</span></button>',
    ).join('');
  const edgeClass = (a, b) => (a < visibleStart ? ' edgeL' : '') + (b > visibleEnd ? ' edgeR' : '');
  const edgeIcons = (a, b) =>
    (a < visibleStart ? '<b class="tipL">' + icon('left', 17) + '</b>' : '') +
    (b > visibleEnd ? '<b class="tipR">' + icon('right', 17) + '</b>' : '');
  const shades = '<div class="monthShade" aria-hidden="true">' + '<i></i>'.repeat(14) + '</div>';
  const grid = () => '<div class="rvGrid" aria-hidden="true">' + '<i></i>'.repeat(14) + '</div>';
  // 表格合并显示，保存、撤销和历史仍指向各自的原始规划。
  const grp = (s, k, active = true) => rows().filter((r) => r.s === s && r.kind === k && r.active === active);
  const family = (r) =>
    records
      .filter((x) => x.project === r.project && x.active === r.active)
      .sort((x, y) => x.raw.year - y.raw.year);
  const primary = (r) => family(r).find((x) => x.raw.year === year) || family(r)[0];
  const lines = (s, k, active) => grp(s, k, active).filter((r) => primary(r) === r);
  const onBoard = (r) => r.blocks.filter((b) => overlaps(b.a, b.b));
  const rowTitle = (r) => {
    if (r.kind !== 'h') return rLabel(r);
    const same = grp(r.s,r.kind,r.active).filter(x=>x.name===r.name && x.project!==r.project);
    if(!same.length) return rLabel(r);
    const product = r.products[0];
    if (r.products.length===1 && same.every(x=>x.products.length===1 && x.products[0].id===product.id))
      return rLabel(r)+' · '+(product.classes.join('、')||'整个产品');
    return rLabel(r) + ' · ' + (r.products.length ? prodStr(r.products) : '未关联产品');
  };
  const rLabel = (r) => r.name || r.type || kinds[r.kind];
  const rangeBar = (a, b, cls, content, act, tit, extra = '') =>
    btn(
      act,
      edgeIcons(a, b) + content,
      'rvBar ' + cls + edgeClass(a, b) + (a === b ? ' single' : ''),
      'style="' + point(a, b) + '" title="' + esc(tit) + '" aria-label="' + esc(tit) + '" ' + extra,
    );
  const smallDate = (x) => month(x) + '.' + day(x);
  const shortRange = (a, b) => smallDate(a) + (a === b ? '' : ' – ' + smallDate(b));
  function subtract(pairs, blocked) {
    return blocked.reduce(
      (parts, [l, h]) =>
        parts.flatMap(([a, b]) =>
          l > b || h < a
            ? [[a, b]]
            : [...(a < l ? [[a, shift(l, -1)]] : []), ...(b > h ? [[shift(h, 1), b]] : [])],
        ),
      pairs,
    );
  }

  function phaseData(s, branch = null) {
    const items = rows()
      .filter((r) => r.s === s && r.active)
      .flatMap((r) => r.blocks.map((t, i) => ({ r, t, i })))
      .filter(({ t }) => overlaps(t.a, t.b));
    const ads = items.filter((o) => o.r.kind !== 'n' && (!branch || o.r.kind === branch));
    const paid = union(ads.flatMap((o) => fees(o.t)));
    const free = union(items.filter((o) => o.r.kind === 'n').map(({ t }) => [t.a, t.b]));
    const pending = union(ads.filter(({ t }) => t.mode === '').map(({ t }) => [t.a, t.b]));
    const undecided = subtract(pending, paid);
    const observed = union(
      ads.filter(({ t }) => t.mode !== '').flatMap(({ t }) => subtract([[t.a, t.b]], fees(t))),
    );
    const organicOnly = subtract(observed, [...paid, ...undecided]);
    return {
      items: branch ? ads : items,
      tracks: { paid, free, undecided, organicOnly },
      paidDays: paid.reduce(
        (n, [a, b]) => n + Math.max(0, days(a < at(1) ? at(1) : a, b > at(12, 31) ? at(12, 31) : b)),
        0,
      ),
    };
  }
  // 只有决定总览边界的安排全为预估时，才把这一端标为预估。
  function summaryBounds(items, k, a, b) {
    const edges = {a:[], b:[]};
    for (const {r,t} of items) {
      if ((k === 'free') !== (r.kind === 'n')) continue;
      if (k === 'undecided' && t.mode !== '') continue;
      const full = [[t.a,t.b]];
      const segments = k === 'paid' ? fees(t) : k === 'organicOnly'
        ? (t.mode ? subtract(full,fees(t)) : []) : full;
      for (const [x,y] of segments) {
        if (x === a) edges.a.push(x === t.a ? roughDate(t,'a') : '');
        if (y === b) edges.b.push(y === t.b ? roughDate(t,'b') : '');
      }
    }
    const part = (labels) => labels.length && labels.every(Boolean) ? labels[0] : '';
    return {a,b,start:part(edges.a),end:part(edges.b)};
  }
  function rangeTag(a, b, bounds = {a,b}) {
    if (!overlaps(a, b)) return '';
    const label =
      a < visibleStart
        ? b > visibleEnd
          ? '持续安排'
          : '至 ' + (bounds.end || smallDate(b))
        : b > visibleEnd
          ? (bounds.start || smallDate(a)) + ' 起'
          : formatted(bounds, 'short');
    return (
      '<span class="tagDate">' + esc(label) + '</span><span class="tagBrief">' + esc(label.replaceAll(' ', '')) + '</span>'
    );
  }

  // 按实际字宽排日期。相邻阶段、前后年度的安排共用一行，按画面位置一起避让。
  const labelOwners = new WeakMap();
  function positionDates(track) {
    const bounds = track.getBoundingClientRect();
    const parts = all('.tagDate', track).map((normal) => {
      const brief = normal.nextElementSibling;
      const bar = normal.closest('.rvBar');
      const rect = normal.parentElement.getBoundingClientRect();
      const left = rect.left - bounds.left, right = rect.right - bounds.left;
      const room = rect.width - 6 - (bar.matches('.edgeL') && left < 1 ? 20 : 0)
        - (bar.matches('.edgeR') && right > bounds.width - 1 ? 20 : 0);
      return { normal, brief, bar, left, right, room,
        wide: normal.getBoundingClientRect().width, narrow: brief.getBoundingClientRect().width };
    }).sort((a, b) => a.left - b.left);
    if (!parts.length) return;
    all('.beside', track).forEach((node) => node.remove());
    let used = 0;
    for (const [index, p] of parts.entries()) {
      const full = p.wide <= p.room;
      p.normal.classList.toggle('shown', full);
      p.brief.classList.toggle('shown', !full && p.narrow <= p.room);
      const before = used;
      used = Math.max(used, p.right);
      if (full || p.narrow <= p.room) continue;
      const next = parts[index + 1]?.left ?? bounds.width;
      const space = p.narrow + 14;
      const right = next - p.right >= space;
      if (!right && p.left - before < space) continue;
      const label = document.createElement('span');
      label.className = 'beside';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = p.brief.textContent;
      if (right) {
        label.style.left = p.right + 'px';
        used = p.right + space;
      } else label.style.right = bounds.width - p.left + 'px';
      if (p.bar.matches('button')) labelOwners.set(label, p.bar);
      track.append(label);
    }
  }
  const dateLayout = new ResizeObserver((entries) => {
    for (const { target } of entries) positionDates(target);
  });
  on(document.fonts, 'loadingdone', () => all('.rvBody .rvTrack').forEach(positionDates));
  signal.addEventListener('abort', () => dateLayout.disconnect());
  const expandedAds = new Set();
  function subjectLine(s) {
    const opened = expandedAds.has(s);
    function makeRow(which) {
      const total = which === 'ad',
        child = which === 's' || which === 'h';
      const { tracks, paidDays, items } = phaseData(s, child ? which : null);
      const keys = which === 'n' ? ['free'] : ['paid', 'organicOnly', 'undecided'];
      const spans = keys
        .flatMap((k) => tracks[k].map(([a, b]) => ({ k, a, b })))
        .filter(({ a, b }) => overlaps(a, b))
        .sort((x, y) => x.a.localeCompare(y.a));
      const label = total ? '推广' : kinds[which];
      const bars = spans
        .map(({ k, a, b }, i) => {
          const prev = spans[i - 1],
            next = spans[i + 1];
          const bounds = summaryBounds(items,k,a,b);
          const estimated = !!(bounds.start || bounds.end);
          const cl =
            (estimated ? 'approximate ' : '') + 'phase ' +
            k +
            (prev && shift(prev.b, 1) === a ? ' attachL' : '') +
            (next && shift(b, 1) === next.a ? ' attachR' : '');
          if (total)
            return (
              '<div class="rvBar totalBar ' +
              cl +
              edgeClass(a, b) +
              '" title="'+esc(stageNames[k]+'　'+formatted(bounds))+'" style="' +
              point(a, b) +
              '">' +
              edgeIcons(a, b) +
              rangeTag(a, b, bounds) +
              '</div>'
            );
          const caption =
            subjects[s] +
            ' · ' +
            label +
            (which === 'n' ? '' : ' · ' + stageNames[k]) +
            '\n' +
            formatted(bounds) +
            (estimated ? '' : '　' + days(a, b) + ' 天') +
            '\n点击查看' +
            label +
            '明细';
          return rangeBar(
            a,
            b,
            cl,
            rangeTag(a, b, bounds),
            'phase',
            caption,
            val('s', s) +
              val('k', k) +
              val('branch', which) +
              val('a', a) +
              val('b', b) +
              'aria-haspopup="dialog" aria-expanded="false" aria-controls="rvFocus"',
          );
        })
        .join('');
      const uncertain = tracks.paid.some(([a,b])=>{
        const dates = summaryBounds(items,'paid',a,b);
        return (dates.start && +a.slice(0,4)===year) || (dates.end && +b.slice(0,4)===year);
      });
      const meta = which !== 'n' && paidDays ? (uncertain ? '预计付费 ' : '本年付费 ') + paidDays + ' 天' : '';
      const attr =
        val('s', s) +
        'aria-controls="ads-' +
        s +
        '" aria-expanded="' +
        opened +
        '" aria-label="' +
        (opened ? '收起' : '展开') +
        esc(subjects[s]) +
        '的硬推广和软推广"';
      const title = total
        ? btn('expandAds', icon('right', 15) + '<b>推广</b>', 'totToggle', attr)
        : '<b>' + label + '</b>';
      const cap =
        '<div class="sumCaption" data-sub="' +
        esc(subjects[s]) +
        '"><span class="subName">' +
        (total ? esc(subjects[s]) : '') +
        '</span>' +
        title +
        '<span class="sumMeta">' +
        meta +
        '</span></div>';
      const empty = '<span class="rvEmpty">暂无' + label + '安排</span>';
      const track = grid() + (bars || empty);
      const graph = total
        ? '<div class="rvTrack totalStrip" data-act="expandAds" data-s="' +
          esc(s) +
          '" aria-hidden="true">' +
          track +
          '</div>'
        : '<div class="rvTrack" role="group" aria-label="' + esc(subjects[s] + label) + '">' + track + '</div>';
      return (
        '<div class="rvLine sumline ' +
        (total ? 'adLine' : child ? 'subAd' : 'naturalLine') +
        '" data-branch="' +
        which +
        '">' +
        cap +
        graph +
        '</div>'
      );
    }
    return (
      '<div class="subjectBox" data-tone="' +
      tone(s) +
      '" data-subject="' +
      esc(s) +
      '">' +
      makeRow('ad') +
      '<div class="branchDrop ' +
      (opened ? 'isOpen' : '') +
      '" id="ads-' +
      s +
      '" ' +
      (opened ? '' : 'inert') +
      '><div class="branchBody">' +
      makeRow('h') +
      makeRow('s') +
      '</div></div>' +
      makeRow('n') +
      '</div>'
    );
  }
  function toggleAds(s) {
    const drop = q('#ads-' + s);
    const button = q('[data-subject="' + esc(s) + '"] .totToggle');
    const opening = !expandedAds.has(s);
    if (opening) expandedAds.add(s);
    else expandedAds.delete(s);
    drop.inert = !opening;
    drop.classList.toggle('isOpen', opening);
    button.setAttribute('aria-expanded', String(opening));
    button.setAttribute('aria-label', (opening ? '收起' : '展开') + subjects[s] + '的硬推广和软推广');
    button.focus({ preventScroll: true });
  }
  function bar(r, b, i) {
    if (!overlaps(b.a, b.b)) return '';
    const paid = fees(b).filter(([x, y]) => overlaps(x, y)),
      label = dateName(b) + ' · ' + labelMode(b),
      a = angle(b.a),
      width = angle(b.b, 1) - a;
    const cl =
      (r.kind === 'n' ? 'neutral' : b.mode === '' ? 'pending' : b.mode === 'org' ? 'organicOnly' : 'organic') +
      (b.guess ? ' approximate' : '') +
      (b.a === b.b ? ' single' : '');
    const layer =
      paid
        .map(
          ([l, h]) =>
            '<i style="left:' +
            ((angle(l) - a) / width) * 100 +
            '%;width:' +
            ((angle(h, 1) - angle(l)) / width) * 100 +
            '%">' +
            (b.mode === 'full' ? '' : rangeTag(l, h, boundsOf(b,l,h))) +
            '</i>',
        )
        .join('') +
      (['two', 'old'].includes(b.mode)
        ? subtract([[b.a, b.b]], fees(b))
            .filter(([x, y]) => overlaps(x, y))
            .map(
              ([l, h]) =>
                '<i class="afterFee" style="left:' +
                ((angle(l) - a) / width) * 100 +
                '%;width:' +
                ((angle(h, 1) - angle(l)) / width) * 100 +
                '%">' +
                rangeTag(l, h, boundsOf(b,l,h)) +
                '</i>',
            )
            .join('')
        : '');
    const dates = rangeTag(b.a,b.b,boundsOf(b));
    const lines = [
      rLabel(r),
      label,
      b.mode === 'two' ? '付费至 ' + pretty(b.stop) + '，次日起看自然流' : '',
      b.caption,
    ]
      .filter(Boolean)
      .join('\n');
    return rangeBar(
      b.a,
      b.b,
      cl + (b.mode === 'full' ? ' full' : ''),
      layer + (b.mode === 'two' || b.mode === 'old' ? '' : dates),
      'inspect',
      lines,
      val('id', r.id) + val('idx', i),
    );
  }
  const hnd =
    '<svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor">' +
    [4, 10, 16]
      .map((y) => [5, 11].map((x) => '<circle cx="' + x + '" cy="' + y + '" r="1.35"/>').join(''))
      .flat()
      .join('') +
    '</svg>';
  function shortTitle(r) {
    const title = rowTitle(r).replace(/\s*\[帖集\]$/, '');
    const prefixes = r.s === 'interview' ? [subjects[r.s], legacyInterviewCourse] : [subjects[r.s]];
    for (const prefix of prefixes) {
      if (!title.startsWith(prefix)) continue;
      const rest = title.slice(prefix.length);
      if (/^\s+[^\s·]/.test(rest)) return rest.trimStart();
    }
    return title || rowTitle(r);
  }
  const otherYears = (r) =>
    r.raw.year !== year || r.blocks.some((b) => +b.a.slice(0, 4) !== year || +b.b.slice(0, 4) !== year);
  function line(r) {
    const members = family(r),
      picked = members.some((x) => x.id === selected),
      a = val('id', r.id),
      name = esc(rowTitle(r)),
      links = members.some((x) => x.links.length);
    const canPause = r.active && data.permissions['annual.toggle'] === 'direct';
    return (
      '<div class="rvLine rvRow plan-row ' +
      (picked ? 'picked ' : '') +
      (!r.active ? 'muted' : '') +
      '" data-row="' +
      r.id +
      '" data-row-id="' +
      r.id +
      '" data-tone="' +
      tone(r.s) +
      '"><div class="rvLeft">' +
      btn(
        'order',
        hnd,
        'rvGrip',
        'data-order-handle aria-label="调整顺序" aria-pressed="false" data-row-name="' +
          name +
          '" aria-describedby="annual-order-help" ' +
          (canPause || data.canDelete ? val('trash-label', '「' + rowTitle(r) + '」') : '') +
          (canPause ? val('pause', 1) : '') +
          (data.canDelete ? val('delete', 1) : '') +
          a,
      ) +
      btn(
        members.length > 1 ? 'readSop' : 'sop',
        links ? icon('stack', 16) : '—',
        'rvSop ' + (links ? 'has' : ''),
        a + 'aria-label="查看或添加 SOP" title="SOP 链接与备注"',
      ) +
      btn(
        'inspect',
        '<span>'+esc(shortTitle(r))+'</span>'+(name.includes('[帖集]')?'<small class="seriesLabel">帖集</small>':'') + (!r.active ? stamp('已停用') : ''),
        'rvName',
        a + 'aria-label="' + name + '" data-inspect-id="' + r.id + '" title="' + name + '" aria-expanded="' + picked + '"',
      ) +
      '</div>' +
      '<div class="rvTrack" data-openrow="' +
      r.id +
      '">' +
      grid() +
      members.map((x) => x.blocks.map((b, i) => bar(x, b, i)).join('')).join('') +
      (!members.some((x) => onBoard(x).length) ? btn('time', '＋ 安排时间', 'plusTime', a) : '') +
      '</div></div>'
    );
  }
  const eventName=e=>e.title.startsWith(subjects[e.subject]+' ')?e.title:subjects[e.subject]+' · '+e.title;
  const eventDate=e=>e.starts?(e.estimated?'预计 ':'')+span(e.starts,e.ends):'已公布，日期未注明';
  const inYear=e=>e.starts?overlaps(e.starts,e.ends):e.cycle===year;
  const eventsFor=s=>data.exam.events.filter(e=>e.subject===s&&inYear(e));
  const byEvent=id=>data.exam.events.find(e=>e.id===id);
  const linkedIds=id=>data.exam.links.filter(l=>l.eventId===id).map(l=>l.blockId);
  const linkedTo=b=>data.exam.events.filter(e=>linkedIds(e.id).includes(b.blockId));
  const showExam=(id,el)=>{if(selected===id)drawPanel(id);else inspector.open(id,el)};
  const stepDates=(s)=>records.filter(r=>r.active&&r.s===s).flatMap(r=>r.blocks.map((b,i)=>({b,r,i}))).filter(({b})=>overlaps(b.a,b.b));
  const mini=d=>+d.slice(0,4)===year?smallDate(d):longdate(d);
  function nodeRow(s){
    const events=eventsFor(s),dated=events.filter(e=>e.starts).sort((a,b)=>a.starts.localeCompare(b.starts));
    return '<div class="rvLine nodeLine" data-tone="'+tone(s)+'"><div class="rvLeft nodeCap">'+
      '<h2>'+esc(subjects[s])+'</h2>'+
      btn('examList','重要节点'+icon('right',14),'nodeSwitch',val('s',s))+
      (can('edit')?btn('newExam',icon('more',16),'link',val('s',s)+' aria-label="新增节点" title="新增节点"'):'')+
      '</div><div class="rvTrack nodeTrack">'+grid()+
      (dated.length?dated.map(e=>{
        const pos=Math.min(99.5,Math.max(0.5,(angle(e.starts)+angle(e.ends,1))/2));
        const name = e.title.replace(' 考试','');
        const date = (e.estimated?'约 ':'') + shortRange(e.starts,e.ends).replaceAll(' ','');
        const title = esc(e.title+' · '+eventDate(e));
        return btn('examShow','<i aria-hidden="true"></i><span><strong>'+esc(name)+'</strong><small>'+esc(date)+'</small></span>',
          'eventPin'+(e.estimated?' guess':'')+(/报名/.test(name)?' registration':''),
          val('id',e.id)+'style="left:'+pos+'%" title="'+title+'" aria-label="'+title+'"');
      }).join(''):'')+'</div></div>';
  }
  const nodeEntry=e=>btn('examShow','<strong>'+esc(e.title)+'</strong><span>'+esc(eventDate(e))+'</span>','nodeEntry',val('id',e.id));
  function examPanel(key){
    const box=q('.inspector-body',panel),buttons=q('footer',panel);
    buttons.hidden=true;box.classList.add('rvDetail');
    const id=key.slice(5),e=byEvent(id),s=e?.subject||id;
    panel.dataset.tone=tone(s);
    q('#inspector-title',panel).textContent=e?eventName(e):subjects[s]+' · 重要节点';
    if(!e){
      box.innerHTML='<div class="between"><h3>'+year+' 年</h3>'+btn('newExam','＋ 新增节点','link',val('s',s))+'</div>'+
      (eventsFor(s).map(nodeEntry).join('')||'<p>还没有录入节点。</p>');return;
    }
    const related=stepDates(s).filter(({b})=>linkedIds(id).includes(b.blockId));
    box.innerHTML='<div class="nodeSummary"><div class="between"><strong>'+esc(eventDate(e))+'</strong>'+btn('editExam','修改节点','link',val('id',id))+'</div>'+
     (e.note?'<p>'+esc(e.note)+'</p>':'')+(e.source?'<a href="'+esc(e.source)+'" target="_blank" rel="noopener noreferrer">查看官方来源 ↗</a>':'')+'</div>'+
     '<div class="between"><h3>关联的规划</h3>'+btn('examMatch','关联规划','link',val('id',id))+'</div>'+
     (related.map(({b,r,i})=>btn('inspect','<strong>'+esc(r.name)+'</strong><span>'+esc(dateName(b))+'</span>','nodeEntry',val('id',r.id)+val('idx',i))).join('')||'<p class="rvSoft">尚未关联本表的时间安排。</p>')+
     '<div class="between footLinks">'+btn('examList','查看全部节点','link',val('s',s))+btn('removeExam','删除节点','link removePeriod',val('id',id))+'</div>';
  }
  function scheduleBlock(r,b,i){
    if(!r.active||!b.blockId)return '';
    const ref=val('id',r.id)+val('idx',i);
    const entries=data.exam.bookings.filter(x=>!x.cancelledAt&&x.annualPlanId===r.id&&x.publishOn>=b.a&&x.publishOn<=b.b).sort((a,b)=>a.publishOn.localeCompare(b.publishOn));
    return '<div class="nodeBind">'+
      '<div class="linksPair">'+btn('matchExam',icon('more',15)+'关联节点','link',ref+'aria-label="为 '+esc(dateName(b))+' 关联节点，可多选"')+
      (r.raw.categoryId&&data.permissions['schedule.create']==='direct'?btn('book',icon('more',15)+'提前排期','link',ref):'')+'</div>'+
      linkedTo(b).map(nodeEntry).join('')+
      entries.map(x=>btn('moveBooking',esc(mini(x.publishOn)+'　'+x.title)+(x.changes.length?' · 已调整':''),'entryDate',val('id',x.id)+' title="修改日期或取消提前排期"'+(data.permissions['schedule.edit']==='disabled'?' disabled':''))).join('')+
      [...new Set(entries.map(x=>x.publishOn.slice(0,7)))].map(m=>'<a class="toMonth" href="/business/operations-schedule?month='+m+'">查看 '+m.replace('-',' 年 ')+' 月的安排 →</a>').join('')+'</div>';
  }
  const legendPlus='<span><i class="est"></i>预估时间</span><span><b class="diamond">◆</b>重要节点</span>';
  const eventForm=q('#exam-form'),eventDialog=q('#exam-dialog');
  const eventBody=q('.examBody',eventForm),err=q('[role=alert]',eventForm);
  let eventSave=null,eventBusy=false,eventDirty=false;
  on(eventDialog,'close',()=>{eventDirty=false;syncDirty()});
  const closeExam=async()=>{if(!eventBusy&&(!eventDirty||await businessConfirm('放弃本次未保存的修改？')))await closeBusinessDialog(eventDialog)};
  bindBusinessBackdrop(eventDialog,closeExam,signal);
  on(eventDialog,'cancel',ev=>{ev.preventDefault();closeExam()});
  on(eventForm,'input',()=>{eventDirty=true;syncDirty()});
  on(eventForm,'click',ev=>{
    if(ev.target.closest('[data-exit]'))closeExam();
    if(ev.target.closest('[data-another]')){const last=all('[name=publishOn]',eventForm).at(-1);const day=last.value&&last.value<last.max?shift(last.value,1):last.value;const row=q('.bookLine',eventForm).cloneNode(true);row.querySelector('input[type=text]').value='';row.querySelector('input[type=date]').value=day;row.querySelector('select').value=last.closest('.bookLine').querySelector('select').value;q('.books',eventForm).append(row);row.querySelector('input[type=text]').focus();eventDirty=true}
    if(ev.target.closest('[data-omit]')&&all('.bookLine',eventForm).length>1){ev.target.closest('.bookLine').remove();eventDirty=true}
  });
  function examInput(title,content,action,save,extra=''){
    eventSave=save;eventDirty=false;err.textContent='';
    q('#exam-title',eventForm).textContent=title;
    eventBody.innerHTML=content;
    q('footer',eventForm).innerHTML=extra+'<button class="quiet-button" type="button" data-exit>取消</button><button class="primary-action" type="submit">'+action+'</button>';
    if(!eventDialog.open)showBusinessDialog(eventDialog,true);
  }
  const postExam=async(body,api='/api/exam-events')=>{
    const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await res.json();if(!res.ok)throw Error(result.message||'未保存，请重试。');
    if(res.status===202){toast('已提交审核');return}
    if(result.events)data.exam=result;else data.exam=await fetch('/api/exam-events').then(r=>r.json());
  };
  on(eventForm,'submit',async ev=>{
    ev.preventDefault();if(eventBusy)return;
    const formData=new FormData(eventForm);eventBusy=true;err.textContent='';const done=q('[type=submit]',eventForm);
    done.disabled=true;eventBody.inert=true;
    try{
      const next=await eventSave(formData);eventDirty=false;await closeBusinessDialog(eventDialog);
      render();if(selected)drawPanel(selected);if(next)next();else toast('已保存');
    }catch(error){err.textContent=error.message||'未保存，请重试。'}
    finally{eventBusy=false;done.disabled=false;eventBody.inert=false}
  });
  function editExam(s,e){
    const d=e?.starts||'',end=e?.ends||'';
    examInput((e?'修改':'新增')+'重要节点 · '+subjects[s],
     '<label>节点名称<input name="title" maxlength="80" required placeholder="如 STEP 2 考试" value="'+esc(e?.title)+'"></label>'+
     '<div class="pair"><label>开始日期<input name="starts" type="date" value="'+d+'"></label><label>结束日期（单日可留空）<input name="ends" type="date" value="'+end+'"></label></div>'+
     '<label class="checkopt"><input name="estimated" type="checkbox" '+(e?.estimated?'checked':'')+'>日期为预估范围</label>'+
     '<label class="checkopt"><input name="unknown" type="checkbox" '+(e&&!d?'checked':'')+'>已公布，首次公布日期不详</label>'+
     '<label>官方链接（选填）<input name="source" type="url" value="'+esc(e?.source)+'" placeholder="https://"></label>'+
     '<label>备注（选填）<textarea name="note" rows="2" maxlength="1500">'+esc(e?.note)+'</textarea></label>'+
     (e&&linkedIds(e.id).length?'<small>修改节点日期会更新关联处的显示。已安排的发帖日期保持原样。</small>':''),
     e?'保存修改':'保存节点',async fd=>{
       const start=fd.has('unknown')?null:fd.get('starts');
       if(!start&&!fd.has('unknown'))throw Error('请选择日期。');
       const end=start?fd.get('ends')||start:null;
       if(start&&!overlaps(start,end))throw Error('请在对应年度的总表录入这个日期。');
       const prev=data.exam.events.map(x=>x.id);
       await postExam({action:'event',id:e?.id,revision:e?.revision,subject:s,cycle:e?.cycle||year,starts:start,ends:end,title:fd.get('title'),note:fd.get('note'),source:fd.get('source'),estimated:!!start&&fd.has('estimated')});
       return ()=>showExam('exam-'+(e?.id||data.exam.events.find(x=>!prev.includes(x.id))?.id||s));
     });
    const unknown=q('[name=unknown]',eventBody);
    const sync=()=>all('[type=date],[name=estimated]',eventBody).forEach(n=>n.disabled=unknown.checked);
    unknown.onchange=sync;sync();
  }
  const checkRow=(id,label,hint,chosen)=>'<label class="checkRow"><input type="checkbox" name="keys" value="'+esc(id)+'" '+(chosen?'checked':'')+'><b>'+esc(label)+'</b><span>'+esc(hint)+'</span></label>';
  function choosePlans(e){
    const prior=linkedIds(e.id);
    const priority=({b})=>prior.includes(b.blockId)?0:e.starts&&b.a<=e.ends&&b.b>=e.starts?1:2;
    const rows=stepDates(e.subject).sort((a,b)=>priority(a)-priority(b)||a.b.a.localeCompare(b.b.a));
    examInput('关联规划 · '+e.title,'<p>'+esc(subjects[e.subject]+'　'+eventDate(e))+'</p><div class="examChoices">'+(rows.map(({b,r})=>checkRow(b.blockId,r.name,dateName(b),prior.includes(b.blockId))).join('')||'当前学科没有可关联的时间安排。')+'</div>','保存关联',fd=>postExam({action:'link',id:e.id,revision:e.revision,prior,blockIds:[...prior.filter(id=>!rows.some(x=>x.b.blockId===id)),...fd.getAll('keys')]}))
  }
  function chooseEvents(r,b){
    const choices=data.exam.events.filter(e=>e.subject===r.s&&(inYear(e)||linkedIds(e.id).includes(b.blockId)));
    const rank=e=>e.starts&&e.starts<=b.b&&e.ends>=b.a?0:1;
    choices.sort((a,b)=>rank(a)-rank(b));
    examInput('关联重要节点','<p>'+esc(r.name+'　'+dateName(b))+'</p><small>可多选。只关联这次安排，发帖日期保持不变。</small><div class="examChoices">'+(choices.map(e=>checkRow(e.id,e.title,eventDate(e),linkedIds(e.id).includes(b.blockId))).join('')||'当前学科还没有节点，请在表格的「重要节点」一行新增。')+'</div>','保存关联',fd=>postExam({action:'match',blockId:b.blockId,prior:linkedTo(b).map(e=>e.id),eventIds:fd.getAll('keys')}));
  }
  function addBookings(r,b){
    const reference=linkedTo(b);
    const day=reference.find(e=>e.starts&&e.starts>=b.a&&e.starts<=b.b)?.starts||b.a;
    const initial=configuredOperationType(data.categories,r.s,r.raw.categoryId);
    const options=bookingTypeGroups(initial).map(group=>'<optgroup label="'+group.label+'">'+group.options.map(k=>opt(k,k===initial)+esc(operationTypeLabels[k])+'</option>').join('')+'</optgroup>').join('');
    examInput('提前排期 · '+r.name,
      '<p>规划时间　'+esc(dateName(b))+'</p>'+reference.map(e=>'<small>◆ '+esc(e.title+'　'+eventDate(e))+'</small>').join('')+
      '<div class="books"><div class="bookLine"><label>发布日期<input required type="date" name="publishOn" min="'+b.a+'" max="'+b.b+'" value="'+day+'"></label><label>帖子标题<input name="title" type="text" required maxlength="200" placeholder="填写帖子标题"></label><label>运营类型<select name="type">'+options+'</select></label><button type="button" data-omit aria-label="移除这一篇">×</button></div></div>'+
      '<button type="button" class="link" data-another>＋ 再加一篇</button><small>每篇按所选日期计入月会和排期日历。</small>',
      '确认提前排期',async fd=>{
       const entries=fd.getAll('title').map((title,i)=>({id:crypto.randomUUID(),title,publishOn:fd.getAll('publishOn')[i],operationType:fd.getAll('type')[i]}));
       await postExam({action:'book',blockId:b.blockId,entries});
       return ()=>toast('已提前排期，共 '+entries.length+' 篇');
      });
  }
  function moveBooking(id,cancel=false){
    const b=data.exam.bookings.find(x=>x.id===id);
    examInput(cancel?'取消提前排期':'修改发布日期','<p>'+esc(b.title)+'　原定 '+longdate(b.publishOn)+'</p>'+
     (cancel?'':'<label>调整至<input name="day" type="date" required value="'+b.publishOn+'"></label>')+
     '<label>调整原因<textarea name="reason" required maxlength="800" rows="3"></textarea></label>',cancel?'确认取消提前排期':'保存调整',async fd=>{
      if(!cancel&&b.publishOn===fd.get('day'))throw Error('请先修改日期。');
      await postExam({id:b.id,revision:b.revision,reason:fd.get('reason'),...(cancel?{action:'cancel'}:{action:'save',title:b.title,subjectId:b.subjectId,categoryId:b.categoryId,annualPlanId:b.annualPlanId,operationType:b.operationType||undefined,publishOn:fd.get('day')})},'/api/schedule-bookings');
     },cancel?'':'<button type="button" class="link removePeriod" data-cancel-booking>取消提前排期</button>');
    const release=q('[data-cancel-booking]',eventForm);if(release)release.onclick=()=>moveBooking(id,true);
  }

  function section(s) {
    return '<div class="subjectChunk" data-tone="'+tone(s)+'">'+
      (showOff?'<div class="rvSub"><h2>'+esc(subjects[s])+'</h2></div>':nodeRow(s))+
      groupRows(s)+'</div>';
  }
  function groupRows(s) {
    return (
      Object.entries(kinds)
        .map(([k, title]) => {
          const tools =
            '<div class="annual-order-toolbar"><output data-order-announcement class="annual-order-sr-only"></output><output data-order-message></output><div data-order-recovery hidden><button type="button" data-retry-order>重试</button><button type="button">恢复原顺序</button></div></div>';
          const id = s + '-' + k,
            open = !folded.has(id),
            items = lines(s, k, !showOff);
          if (showOff && !items.length) return '';
          const add=!showOff&&k!=='n'?btn('add',icon('more',16),'link addGroup',val('s',s)+val('k',k)+' aria-label="新建'+title+'" title="新建'+title+'"'):'';
          const toggle=items.length?btn('fold',icon('right',14)+title,'rvFold',val('grp',id)+' aria-expanded="'+open+'" aria-controls="items-'+id+'"'):'<span class="emptyGroup">'+title+'</span>';
          const collapsed=('<div class="closedCaption">'+
            (items.length?btn('fold',esc(items.map(shortTitle).join('、')),'closedNames',val('grp',id)+' tabindex="-1"'):'')+'</div>');
          return '<div class="planGroup'+(open?'':' isClosed')+'" data-kind="'+k+'">'+
            '<div class="rvBand">'+toggle+add+'</div>'+collapsed+
            '<div class="groupMotion"'+(open?'':' inert')+'><section id="items-'+id+'" data-section="'+
            esc(sections.find((t)=>(t.subjectId||t.key)===s).key)+'" data-reorderable="'+
            (data.permissions['annual.edit']==='direct')+'">'+tools+items.map(line).join('')+'</section></div></div>';
        })
        .join('')
    );
  }
  // 日期点固定。相邻文字挤在一起时，向两侧均分空隙，只有挪不开时才换行。
  function placePins(){
    for(const track of all('.nodeTrack')){
      const width=track.clientWidth;
      if(!width)continue;
      track.classList.toggle('nearby',width<900);
      const lanes=[];
      for(const el of all('.eventPin',track)){
        const x=el.offsetLeft, w=q('span',el).offsetWidth;
        const half=w/2+(width<900?2:4);
        const p={el,x,w,half};
        let level=0;
        for(;;level++){
          const lane=lanes[level]??=[];
          if(lane.some(o=>Math.abs(o.x-x)<(width<900?8:13)))continue;
          const points=[...lane,p];
          const groups=[];
          let space=0;
          // 先给每个标签留出自身的宽度，再将相撞的标签一起居中。
          for(const pin of points){
            const offset=space+pin.half;
            const group={items:[{pin,offset}],start:pin.x-offset};
            while(groups.length && groups.at(-1).start>group.start){
              const before=groups.pop();
              group.start=(before.start*before.items.length+group.start*group.items.length)/
                (before.items.length+group.items.length);
              group.items.unshift(...before.items);
            }
            groups.push(group);
            space+=pin.half*2;
          }
          if(lane.length && space>width)continue;
          const labels=groups.flatMap(({items,start})=>items.map(({pin,offset})=>({
            pin, center:offset+Math.max(0,Math.min(start,width-space)),
          })));
          if(lane.length && labels.some(({pin,center})=>Math.abs(pin.x-center)>Math.max(pin.w/2+7,44)))continue;
          labels.forEach(({pin,center})=>pin.center=center);
          lane.push(p);
          break;
        }
      }
      const paired=lanes.length===2 && !lanes[1].some(p=>lanes[0].some(q=>Math.abs(p.x-q.x)<8));
      track.classList.toggle('paired',paired);
      lanes.forEach((lane,level)=>lane.forEach(p=>{
        const dx=p.center-p.x;
        p.el.style.setProperty('--shift',dx+'px');
        const dy=11;
        // 只连到标签下方最近的位置，避免相邻考试之间出现两道长斜线。
        const stem = Math.sign(dx)*Math.max(0,Math.abs(dx)-p.w/2+14);
        const link = Math.hypot(stem,dy);
        p.el.style.setProperty('--connector',link+'px');
        p.el.style.setProperty('--tilt',Math.atan2(-dy,stem)+'rad');
        p.el.classList.toggle('lower',paired && level===1);
        p.el.style.top=(paired?0:level*58)+'px';
      }));
      track.parentElement.style.height=(paired?92:lanes.length?lanes.length*58:44)+'px';
    }
  }
  const annualPins=new ResizeObserver(placePins);
  signal.addEventListener('abort',()=>annualPins.disconnect());
  function highlightLinks(ev){
    const item=ev.target.closest('.eventPin,.rvRow .rvBar');
    if(!item||item.contains(ev.relatedTarget))return;
    const chunk=item.closest('.subjectChunk'),pin=item.matches('.eventPin');
    if(!chunk)return;
    const block=bar=>rowBy(bar.dataset.id)?.blocks[Number(bar.dataset.idx)]?.blockId;
    const targets=pin
      ?all('.rvRow .rvBar',chunk).filter(bar=>linkedIds(item.dataset.id).includes(block(bar)))
      :all('.eventPin',chunk).filter(p=>linkedIds(p.dataset.id).includes(block(item)));
    const source=ev.type==='pointerover'?'isHoverLink':'isFocusLink';
    targets.forEach(t=>t.classList.add(source));
    let guide;
    if(pin&&ev.type==='pointerover'){
      guide=document.createElement('div');
      guide.className='eventGuide';
      guide.style.left=(q('i',item).getBoundingClientRect().left-chunk.getBoundingClientRect().left+5)+'px';
      guide.style.top=(item.getBoundingClientRect().bottom-chunk.getBoundingClientRect().top)+'px';
      chunk.append(guide);
    }
    item.addEventListener(ev.type==='pointerover'?'pointerleave':'blur',()=>{
      guide?.remove();targets.forEach(t=>t.classList.remove(source));
    },{once:true});
  }
  on(app,'pointerover',highlightLinks);
  on(app,'focusin',ev=>{if(ev.target.matches(':focus-visible'))highlightLinks(ev)});
  function render() {
    const scroll = q('.rvScroll')?.scrollLeft ?? scroller;
    outerNav.innerHTML =
      Object.entries({ all: '全部学科', ...subjects })
        .map(([s, n]) =>
          btn('subject', esc(n), sub === s ? 'active' : '', val('s', s) + 'aria-pressed="' + (sub === s) + '"'),
        )
        .join('') +
      btn('inactive', showOff ? '返回使用中' : '查看已停用', 'textOnly', 'aria-pressed="' + showOff + '"');
    const list = subjectsShown().filter((s) => !showOff || records.some((r) => r.s === s && !r.active));
    const hasPending = list.some((s) => phaseData(s).tracks.undecided.length);
    const color = tone(sub === 'all' ? 'step' : sub);
    const legend =
      '<div class="rvLegend ' +
      (sub === 'all' ? 'multi' : '') +
      '" data-tone="' +
      color +
      '"><span><i></i>付费投放</span><span><i class="organicOnly"></i>自然流观察</span>' +
      (hasPending ? `<span><i class="unknownMark"></i>${stageNames.undecided}</span>` : '') +
      '<span><i class="free"></i>非推广</span></div>';
    const group = '';
    const sharedKey=legend.replace('</div>',legendPlus+'</div>');
    q('.rvBody').innerHTML =
      (showOff
        ? '<h3 class="offHeading">' + (list.length ? '已停用的规划' : '没有已停用的规划') + '</h3>'
        : '<section class="rvSummary"><div class="summaryTop">' +
          btn(
            'summary',
            arrow(true) + '<strong>学科总览</strong>',
            'rvTitle',
            'aria-controls="subjectList" aria-expanded="' + summary + '"',
          ) +
          sharedKey +
          group +
          '</div><div class="expander ' +
          (summary ? 'visible' : '') +
          '" id="subjectList" ' +
          (summary ? '' : 'inert') +
          '><div class="rvWindow"><div class="rvScroll"><div class="rvSheet"><div class="rvLine topRow"><div class="sumCaption mainCap"><b>学科</b><span>规划类别</span></div>' +
          hdr() +
          '</div>' +
          list.map(subjectLine).join('') +
          shades +
          '</div></div></div></div></section>') +
      '<section class="rvMatrix"><div class="rvScroll"><div class="rvSheet"><div class="rvLine topRow"><div class="rvLeft matrixLabels"><b>分类</b><b>排序</b><b>SOP</b><b>规划项目</b></div>' +
      hdr() +
      '</div>' +
      list.map(section).join('') +
      shades +
      '</div></div></section>';
    annualPins.disconnect();
    for(const track of all('.nodeTrack')){annualPins.observe(track);for(const pin of all('.eventPin span',track))annualPins.observe(pin);}

    dateLayout.disconnect();
    all('.rvBody .rvTrack').forEach((track) => dateLayout.observe(track));
    document.dispatchEvent(new Event('annual:visibility-change'));
    let containers = all('.rvScroll');
    containers.forEach((el) => {
      el.scrollLeft = scroll;
      el.addEventListener(
        'scroll',
        () => {
          scroller = el.scrollLeft;
          containers.forEach((o) => {
            if (o !== el && o.scrollLeft !== scroller) o.scrollLeft = scroller;
          });
        },
        { passive: true },
      );
    });
  }
  const prodStr = (arr) =>
    arr
      .map(
        (p) =>
          (p.year !== year ? p.year + ' · ' : '') +
          p.name +
          (p.classes.length ? ' · ' + p.classes.join('、') : ''),
      )
      .join('、');
  const fact = (k, v) => '<div class="fact"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
  // 只筛选要显示的安排。编辑仍按完整列表中的位置取值，避免改到没显示的早期安排。
  const visiblePeriods = (r, render) => r.blocks.map((b, i) => (overlaps(b.a, b.b) ? render(b, i) : '')).join('');
  function drawPanel(id) {
    const editButton = q('[data-edit-row]', panel);
    const month = id.match(/^month-([0-9]|1[0-3])$/);
    const actions = q('footer', panel);
    if(id.startsWith('exam-'))return examPanel(id);
    actions.hidden = !!month;
    if (month) return monthPanel(Number(month[1]));
    editButton.hidden = !can('edit');
    const r = rowBy(id);
    if (!r) {
      q('#inspector-title', panel).textContent = '规划行不可用';
      q('.inspector-body', panel).textContent = '请重新选择规划行';
      actions.hidden = true;
      return;
    }
    panel.dataset.tone = String(tone(r.s));
    const title = q('#inspector-title', panel);
    title.textContent = title.title = r.name;
    const body = q('.inspector-body', panel);
    body.classList.add('rvDetail');
    const prod =
      r.kind !== 'h'
        ? r.type && r.type !== r.name && r.name !== subjects[r.s]+' '+r.type
          ? fact('帖子类型', r.type)
          : ''
        : '<section class="planProduct"><div class="between"><h3>推广产品</h3>' +
          btn('bind', r.products.length ? '更改产品' : '选择产品', 'link', val('id', id)) +
          '</div><div class="productValue">' +
          (r.products.length ? esc(prodStr(r.products)) : '<span class="rvSoft">暂未关联</span>') +
          '</div></section>';
    const members = family(r);
    const choices =
      members.length > 1
        ? '<div class="yearChoice" aria-label="选择要查看的安排">' +
          members
            .map((x) =>
              btn(
                'inspect',
                x.raw.year + ' 年安排',
                '',
                val('id', x.id) + 'aria-pressed="' + (x === r) + '"',
              ),
            )
            .join('') +
          '</div>'
        : '';
    body.innerHTML =
      choices +
      (!r.active ? stamp('已停用') : '') +
      prod +
      '<div class="between"><h3>时间安排</h3>' +
      btn('time', icon('more', 16) + '添加时间段', 'link', val('id', id)) +
      '</div>' +
      (visiblePeriods(r, (b, i) => {
        const f = fees(b),
          n = days(b.a, b.b);
        const segments =
          b.mode === 'two'
            ? '<div class="rvSplit"><i style="width:' +
              (days(b.a, b.stop) * 100) / n +
              '%"></i></div>' +
              fact('付费投放', formatted(boundsOf(b,b.a,b.stop),'phase')) +
              fact('自然流观察', formatted(boundsOf(b,shift(b.stop,1),b.b),'phase'))
            : b.mode === 'old'
              ? f.map((pair) => fact('付费投放', span(...pair))).join('')
              : '';
        return (
          '<section class="dcard ' +
          (selectBlock === i ? 'active' : '') +
          '" data-block="' +
          i +
          '"><div class="between periodHeading"><h4>' +
          esc(b.guess ? formatted(boundsOf(b),'detail') : dateName(b)) +
          '</h4><div class="between periodInfo"><div class="rvSoft">' +
          (b.guess ? '' : (n === 1 ? '当日' : '共 ' + n + ' 天') + '　·　') +
          labelMode(b) +
          '</div><div class="periodActions">' +
          btn('time', '修改时间', 'link', val('id', id) + val('idx', i)) +
          btn(
            'deletePeriod',
            '删除',
            'link removePeriod',
            val('id', id) + val('idx', i) + ' aria-label="删除时间段 ' + esc(fullDates(b)) + '"',
          ) +
          '</div></div></div>' +
          segments +
          (b.caption ? '<p class="periodNote">' + esc(b.caption) + '</p>' : '') +scheduleBlock(r,b,i)+
          '</section>'
        );
      }) || '<div class="rvSoft">还没有安排时间</div>') +
      '<details class="dcard" id="dsop"><summary>SOP 链接与备注' +
      (r.links.length ? ' · ' + r.links.length : '') +
      '</summary><p>' +
      esc(r.note || '暂无备注') +
      '</p>' +
      r.links.map((t, i) => btn('visit', esc(t.title || t.url), 'link', val('i', i))).join('') +
      btn('sop', '编辑资料', 'link', val('id', id)) +
      '</details>' +
      '<details class="dcard" data-history><summary>版本历史</summary><div></div></details>' +
      '<div class="rowStatus">' +
      btn('activate', r.active ? '暂停使用' : '重新启用', 'link') +
      (data.canDelete ? btn('deletePlan', '删除规划', 'link removePlan', val('id', r.id)) : '') +
      '</div>';
    const foot = q('footer', panel);
    foot.classList.add('rvPanelFoot');
    q('[data-edit-row]', foot).dataset.act = 'edit';

    const versions = q('[data-history]', body);
    versions.addEventListener('toggle', () => {
      if (versions.open) void historyList(r, q('div', versions));
    });
  }
  function monthPanel(m) {
    const body = q('.inspector-body', panel);
    body.classList.add('rvDetail');
    const html = subjectsShown()
      .map((s) => {
        const items = Object.entries(kinds)
          .map(([kind, title]) => {
            const list = lines(s, kind, true)
              .map((row) => {
                const matches = (b) => indexOfDate(b.a) <= m && indexOfDate(b.b) >= m;
                const group = family(row);
                return {
                  r: group.find((x) => x.blocks.some(matches)),
                  periods: group.flatMap((x) => x.blocks.filter(matches)),
                };
              })
              .filter((o) => o.periods.length);
            return list.length
              ? '<div class="monthKind">' +
                  title +
                  '</div>' +
                  list
                    .map(({ r, periods }) =>
                      btn(
                        'inspect',
                        '<strong>' +
                          esc(r.name) +
                          '</strong><span>' +
                          periods.map((b) => esc(dateName(b))).join('、') +
                          '</span>',
                        'monthEntry',
                        val('id', r.id),
                      ),
                    )
                    .join('')
              : '';
          })
          .join('');
        return items
          ? '<section class="dcard" data-tone="' +
              tone(s) +
              '"><h3>' +
              esc(subjects[s]) +
              '</h3>' +
              items +
              '</section>'
          : '';
      })
      .join('');
    const monthKey=at(m,1).slice(0,7);
    const due=data.exam.events.filter(e=>e.starts&&subjectsShown().includes(e.subject)&&e.starts.slice(0,7)<=monthKey&&e.ends.slice(0,7)>=monthKey);
    body.innerHTML=(due.length?'<div class="dcard"><h3>本月重要节点</h3>'+due.map(e=>nodeEntry({...e,title:eventName(e)})).join('')+'</div>':'')+
    '<a class="toMonth" href="/business/operations-schedule?month='+monthKey+'">查看本月排期日历 →</a>'+(html||'<p>本月暂无规划。</p>');
    q('#inspector-title', panel).textContent =
      yOf(m) + ' 年 ' + mo(m) + ' 月安排 · ' + all('.monthEntry', body).length + ' 项';
  }
  const api = '/api/operations-annual-plans';
  async function historyList(r, out) {
    out.textContent = '读取中…';
    const path = api + '/' + r.id + '/versions';
    try {
      const response = await fetch(path, { signal });
      if (!response.ok) throw Error();
      const { versions } = await response.json();
      out.innerHTML = versions
        .map(
          (v) =>
            '<article class="timelineVersion"><strong>V' +
            v.versionNumber +
            '　' +
            businessDateTime(v.createdAt) +
            '</strong><p>' +
            esc(v.changeSummary) +
            '</p><small>' +
            esc(v.changedByLabel) +
            ' · ' +
            esc(v.diffSummary.join('、')) +
            '</small><details data-version="' +
            v.versionNumber +
            '"><summary>查看内容</summary><div></div></details>' +
            (v.versionNumber !== r.ver ? btn('restore', '恢复此版本', 'link', val('i', v.versionNumber)) : '') +
            '</article>',
        )
        .join('');
      for (const el of all('[data-version]', out))
        el.addEventListener('toggle', async () => {
          if (!el.open) return;
          const area = q('div', el);
          area.textContent = '读取中…';
          try {
            const res = await fetch(path + '/' + el.dataset.version, { signal });
            if (!res.ok) throw Error();
            const snap = normalizeSnapshot((await res.json()).version.snapshot);
            area.innerHTML =
              fact('名称', snap.row.rowName) +
              (snap.row.productTargets?.length ? fact('推广产品', prodStr(snap.row.productTargets)) : '') +
              snap.blocks
                .map((b) =>
                  fact(
                    formatSlotRange(b),
                    [b.timing && labelMode(b.timing), b.timing?.stop, b.note].filter(Boolean).join(' · ') ||
                      b.label,
                  ),
                )
                .join('') +
              fact('备注', snap.row.note || '—') +
              snap.links.map((t) => fact(t.label, t.url)).join('');
          } catch {
            area.textContent = '暂时无法读取，收起后可重试。';
          }
        });
    } catch {
      out.textContent = '暂时无法读取，收起后可重试。';
    }
  }
  const setSelected = (id) => {
    selected = id;
    all('.rvRow').forEach((n) => {
      const r = rowBy(id);
      const on = n.dataset.row === (r ? primary(r).id : id);
      n.classList.toggle('picked', on);
      q('.rvName', n).setAttribute('aria-expanded', String(on));
    });
  };
  const inspector = getInspector(panel, { parameter: 'row', select: setSelected, render: drawPanel });
  function inspect(id, idx = -1, historyOn = true) {
    if (!rowBy(id)) return;
    const trigger = q('[data-inspect-id="' + primary(rowBy(id)).id + '"]');
    selectBlock = idx;
    if (selected === id) drawPanel(id);
    inspector.open(id, trigger, historyOn);
    if (idx >= 0) q('[data-block="' + idx + '"]', panel)?.scrollIntoView({ block: 'nearest' });
  }

  function hidePanel() {
    if (selected) inspector.close();
  }

  function hardType(r) {
    const product = data.products.find((p) => p.id === r.products[0]?.id);
    const byFormat = /一对一|小班/.test(product?.format)
      ? 'small-class-or-tutoring'
      : /冲刺/.test(product?.format)
        ? 'intensive-course'
        : r.s === 'interview'
          ? 'interview-course'
          : 'large-class';
    const list = options(r);
    return list.find((t) => t.id === byFormat)?.id || list[0]?.id;
  }
  function payload(r, preserveDetails) {
    const ownerYear = r.raw?.year ?? year;
    const slot = (date) => annualSlot(date, ownerYear);
    const raw = r.raw,
      section = sections.find((t) => t.key === raw?.sectionKey) || sections.find((t) => t.subjectId === r.s);
    const keepKind =
      preserveDetails ||
      (r.past && !r.products.length && r.blocks.every((b) => b.fromHalf) && r.type === rowBy(r.id)?.type);
    const categoryId =
      r.kind === 'h'
        ? !r.past && r.products.length
          ? hardType(r)
          : raw?.categoryId || hardType(r)
        : options(r).find((t) => t.title === r.type)?.id || raw?.categoryId;
    if (!preserveDetails && r.kind !== 'h' && raw && r.type !== rowBy(r.id)?.type && !r.type)
      throw Error('请选择帖子类型。');
    if (
      !r.id &&
      r.kind !== 'h' &&
      rows().some((x) => x.raw.year === year && !x.active && x.s === r.s && x.name === r.name)
    )
      throw Error('同名规划已停用。请修改行名，或在「查看已停用」中重新启用。');
    if (!categoryId && !raw) throw Error('请先在系统设置中维护该学科的帖子分类。');
    return {
      year: ownerYear,
      sectionKey: section.key,
      sectionLabel: raw?.sectionLabel || section.label,
      subjectId: section.subjectId,
      categoryId: keepKind ? raw.categoryId : categoryId,
      rowName: r.name,
      note: r.note,
      sortOrder: raw?.sortOrder ?? 0,
      isActive: r.active,
      ...(r.id?{periodIds:r.blocks.map(t=>t.blockId||null)}:{}),
      expectedVersionNumber: r.ver ?? 0,
      promotionKind: keepKind ? raw.promotionKind : r.kind,
      productTargets: keepKind ? raw.productTargets : r.products.map(({ specific, ...p }) => p),
      links: r.links.map((t, i) => ({ url: t.url.trim(), label: t.title || 'SOP', sortOrder: t.order ?? i })),
      blocks: r.blocks.map((t, i) => {
        const { a, b, mode, guess } = t;
        const legacy = t.fromHalf;
        if (!legacy && mode === 'old') throw Error('修改旧日期时，请重新选择投放方式。');
        return {
          startSlot: slot(a),
          endSlot: slot(b),
          label: t.label || r.name,
          note: t.caption || '',
          sortOrder: preserveDetails ? t.order : i,
          promotionRanges: fees(t).map(([left, right]) => ({ startSlot: slot(left), endSlot: slot(right) })),
          ...(!legacy ? { timing: { a, b, mode, stop: mode === 'two' ? t.stop : '', guess } } : {}),
        };
      }),
    };
  }
  let saving = false;
  async function writePlan(path, method, body, headers = {}) {
    const response = await fetch(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: fmt(body),
    });
    const result = await response.json();
    if (!response.ok)
      throw Error(Object.values(result.fields || {})[0] || result.message || '保存失败，请稍后重试。');
    return { result, pending: response.status === 202 };
  }
  // 复用当前年度的读取规则，表格、详情和待审核记录在一次重绘中同步。保留原来的工作台和筛选状态。
  async function refreshBoard(target, removed, message) {
    const response = await fetch('/business/annual-plan?year=' + year, { cache: 'no-store', signal });
    if (!response.ok || response.redirected) throw Error();
    const view = new DOMParser().parseFromString(await response.text(), 'text/html');
    const snapshot = view.getElementById('annual-data');
    if (!snapshot || !view.querySelector('.rvBody')) throw Error();
    const latest = JSON.parse(snapshot.textContent);
    if (latest.selectedYear !== year || signal.aborted) return;
    const top = window.scrollY, inner = app.scrollTop, detail = q('.inspector-body', panel).scrollTop;
    const same = !!target && selected === target;
    const opened = same ? all('details[open][id]', panel).map(el => el.id) : [];
    // 排序控制器持有原数组和校验值的引用。
    const { rows: incoming, orderFingerprints, ...rest } = latest;
    Object.assign(data, rest);
    data.rows.splice(0, data.rows.length, ...incoming);
    Object.assign(data.orderFingerprints, orderFingerprints);
    records.splice(0, records.length, ...incoming.map(toRecord));
    source.textContent = snapshot.textContent;
    const header = q('.business-page-header', app);
    const pending = q('.business-pending-changes', app);
    const freshPending = q('.business-pending-changes', view);
    if (freshPending) {
      freshPending.open = !!pending?.open;
      header.before(freshPending);
    }
    pending?.remove();
    if(header)header.replaceWith(q('.business-page-header', view));
    render();
    if (target && rowBy(target)) {
      inspect(target);
      for (const id of opened) {
        const section = document.getElementById(id);
        if (section) section.open = true;
      }
      if (same) q('.inspector-body', panel).scrollTop = detail;
    } else if (selected && (selected === removed || (!rowBy(selected) && !selected.startsWith('month-')))) {
      hidePanel();
    } else if (selected) {
      drawPanel(selected);
      setSelected(selected);
    }
    app.scrollTop = inner;
    window.scrollTo({ top, behavior: 'instant' });
    toast(message);
  }
  async function syncAfterWrite(target, removed, message) {
    try {
      await refreshBoard(target, removed, message);
    } catch (error) {
      if (signal.aborted) return;
      // 写入已成功。重试只读数据，不能再发一遍删除或新建。
      clearTimeout(toastid);
      notice.textContent = message + '，列表暂时没更新。';
      const retry = document.createElement('button');
      retry.textContent = '重新读取';
      retry.onclick = async () => {
        if (saving || draft || order.busy()) return;
        saving = true;
        retry.disabled = true;
        try {
          await syncAfterWrite(target, removed, message);
        } finally {
          saving = false;
          order.controls();
        }
      };
      notice.append(retry);
      notice.classList.add('on', 'retry');
    }
  }
  async function send(path, method, body, message, id) {
    if (saving) return;
    const button = (draft ? q('.go', footer) : null) || document.activeElement;
    const write = button instanceof HTMLButtonElement ? beginWrite(button, method === 'DELETE' ? '删除' : '保存') : null;
    saving = true;
    order.controls();
    try {
      const { result, pending } = await writePlan(path, method, body, { 'X-Business-Feedback': 'local' });
      if (signal.aborted) return;
      if (path.endsWith('/copy') && !pending)
        message = result.count ? '已为 ' + body.targetYear + ' 年补齐 ' + result.count + ' 项规划' : '目标年度已有这些安排，没有重复添加';
      document.documentElement.dataset.unsaved = 'false';
      if (draft) {
        draft = null;
        await closeBusinessDialog(modal);
      }
      if (signal.aborted) return;
      const removed = method === 'DELETE' ? path.slice(1) : null;
      if (removed && !pending) q('[data-undo="' + removed + '"]', undoStack)?.parentElement.remove();
      await syncAfterWrite(pending ? id : result.id || id, pending ? null : removed, pending ? '已提交审核' : message);
    } catch (error) {
      if (!signal.aborted) (draft ? say : toast)(error.message || '保存失败，请稍后重试。');
    } finally {
      write?.finish();
      saving = false;
      if (!signal.aborted) order.controls();
    }
  }
  async function commit(r, message, open = true) {
    try {
      await send(r.id ? '/' + r.id : '', r.id ? 'PATCH' : 'POST', payload(r, !open), message, open ? r.id : null);
    } catch (error) {
      (draft ? say : toast)(error.message);
    }
  }
  let startRef = null,
    rawState = '';
  const plainData = (d) => fmt({ row: d.r, block: d.block || d.hold, memo: d.memo, links: d.links });
  const dirty = () => draft && rawState !== plainData(draft);
  const fly = (d) => {
    startRef = document.activeElement;
    draft = d;
    rawState = plainData(d);
    refresh();
    showBusinessDialog(modal, true);
  };
  function refresh() {
    const d = draft;
    const [title, html, actions, wide = 820] = pageFor(d);
    q('#row-dialog-title').textContent = title;
    modal.style.setProperty('--form-dialog-width', wide + 'px');
    main.innerHTML = html + '<p data-rverror hidden role="alert"></p>';
    footer.className = 'dialog-actions rvActions';
    footer.innerHTML = actions;
    main.scrollTop = 0;
    if (d.stage === 'prod' || d.stage === 'bind') filterProducts();
  }
  const say = (m) => {
    let t = q('[data-rverror]', main);
    t.hidden = false;
    t.textContent = m;
    t.scrollIntoView({ block: 'nearest' });
  };
  async function shut(force = false) {
    if (!draft || saving) return false;
    if (!force && dirty() && !(await businessConfirm('要放弃这次修改吗？已保存的安排会保留。'))) return false;
    draft = null;
    document.documentElement.dataset.unsaved = 'false';
    await closeBusinessDialog(modal);
    if (startRef?.isConnected) startRef.focus({ preventScroll: true });
    return true;
  }
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    void shut();
  });
  q('[data-close-row]', modal).dataset.act = 'cancel';
  bindBusinessBackdrop(modal, () => void shut(), signal);
  form.addEventListener('submit', (e) => e.preventDefault());
  on(window, 'beforeunload', (e) => {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  const field = (lab, x) => '<label class="vField"><span>' + lab + '</span>' + x + '</label>';
  const input = (key, value, hint = '', extra = '') =>
    '<input data-field="' + key + '" value="' + esc(value) + '" placeholder="' + esc(hint) + '" ' + extra + '>';
  const note = (s) => '<span class="hint">' + s + '</span>';
  const card = (...parts) => '<div class="paper">' + parts.join('') + '</div>';
  const pair = (x, y) => '<div class="between">' + x + y + '</div>';
  const call = (act, label, more = '') => btn(act, label, 'primary go', more);
  const across = (x, y) => '<div class="frow">' + x + y + '</div>';
  const end = (act, label, left = '', prev = '') =>
    '<div class="rvFootMsg">' +
    left +
    '</div>' +
    (prev ? btn(prev, '上一步', 'secondary') : '') +
    btn('cancel', act ? '取消' : '关闭', 'secondary') +
    (act ? call(act, label) : '');
  function start(r, action = 'edit', idx) {
    let d = {
      r: clone(r),
      idx,
      oldName: productTitle(r),
      act: action,
      isNew: !r.id,
      stage: action,
      choice: r.products.length || !r.id ? 'yes' : 'no',
      focusMonth: 0,
    };
    if (action === 'time') picktime(d, idx);
    fly(d);
  }

  const productTitle = (r) => (r.products.length ? prodStr(r.products) + '推广' : '');
  const sourceName = (r) =>
    r.name.trim() ||
    productTitle(r) ||
    r.type ||
    (r.blocks.length ? month(r.blocks[0].a) + ' 月硬推广' : '硬推广');
  const emptyRow = (s, kind) => {
    const r = {
      s,
      kind,
      name: '',
      type: '',
      note: '',
      links: [],
      active: true,
      past: false,
      products: [],
      blocks: [],
    };
    if (kind === 's') r.type = listed(r)[0] || '';
    return r;
  };
  function listed(r) {
    return [...new Set([...options(r).map((t) => t.title), r.type].filter(Boolean))];
  }
  const available = (d) =>
    data.products.filter((p) => p.series === subjects[d.r.s] && p.year === (d.catalogYear || year));
  function productUI(d) {
    const r = d.r;
    return card(
      pair('<h3>这次推广哪些产品？</h3>', note('可多选')),
      across(
        select(
          'catalogYear',
          [...new Set([year, ...data.products.map((p) => p.year), ...r.products.map((k) => k.year)])].map((y) => [
            y,
            y + ' 年',
          ]),
          d.catalogYear || year,
          '产品年度',
        ),
        input('search', d.search, '搜索产品名称'),
      ),
      '<div class="prodlist">' +
        available(d)
          .map(({ name, classes: list, id }, i) => {
            const checked = r.products.find((p) => p.id === id);
            const specific = checked?.specific || checked?.classes.length > 0;
            const pick =
              list.length && checked
                ? '<select data-field="scope" data-i="' +
                  i +
                  '" aria-label="推广范围">' +
                  opt('all', !specific) +
                  '整个产品</option>' +
                  opt('some', specific) +
                  '指定班别</option></select>'
                : note(list.length ? '整个产品或指定班别' : '整个产品');
            return (
              '<div class="prodBox" data-product="' +
              esc(name) +
              '"><div class="prod ' +
              (checked ? 'on' : '') +
              '"><label><input type="checkbox" data-field="product" data-i="' +
              i +
              '" ' +
              (checked ? 'checked' : '') +
              '><span class="name">' +
              esc(name) +
              '</span></label>' +
              pick +
              '</div>' +
              (checked && specific
                ? '<div class="classlist">' +
                  list
                    .map(
                      (n) =>
                        '<label><input type="checkbox" data-field="klass" data-i="' +
                        i +
                        '" value="' +
                        esc(n) +
                        '" ' +
                        (checked.classes.includes(n) ? 'checked' : '') +
                        '>' +
                        esc(n) +
                        '</label>',
                    )
                    .join('') +
                  '</div>'
                : '') +
              '</div>'
            );
          })
          .join('') +
        '<p class="missing" hidden>没有匹配的产品</p></div>',
      '<div class="picklist">' +
        note('已选 ' + r.products.length + ' 个产品') +
        r.products
          .map((p, i) => btn('unpick', esc(p.year + ' · ' + p.name) + ' ×', 'chip', val('i', i)))
          .join('') +
        '</div>',
    );
  }
  const method = (d) =>
    '<div class="approach"><div class="rail">' +
    ['按产品新建', '不关联产品']
      .map((n, i) => btn('method', n, (d.choice === 'yes') === !i ? 'on' : '', val('choice', i ? 'no' : 'yes')))
      .join('') +
    '</div>' +
    note(d.choice === 'yes' ? '行名跟随产品，选好后直接排时间。' : '可以先保存时间，产品以后再补。') +
    '</div>';
  const steps = (d) =>
    '<div class="steps">' +
    ['选择产品', '安排时间']
      .map(
        (n, i) =>
          '<div class="h ' +
          (d.stage === ['prod', 'time'][i] ? 'on' : '') +
          '"><span class="num">' +
          (i + 1) +
          '</span>' +
          n +
          '</div>',
      )
      .join('<i></i>') +
    '</div>';
  function fallbackName(r, d) {
    if (r.kind !== 'h') return r.type || '';
    if (d?.choice !== 'no' && r.products.length) return productTitle(r);
    const a = d?.block?.a || r.blocks.find((b) => overlaps(b.a, b.b))?.a;
    return a ? month(a) + ' 月硬推广' : '';
  }
  function nameUI(r, d) {
    const auto = fallbackName(r, d);
    const inp = input(
      'name',
      r.name || auto,
      auto || (r.kind === 'h' ? '选定日期后自动命名' : '选择帖子类型后自动填写'),
      'maxlength="90" aria-describedby="nameHelp"',
    );
    const words =
      r.kind === 'h'
        ? d?.choice === 'no' || !r.products.length
          ? '留空时按月份命名'
          : '留空时按产品命名'
        : '留空时使用帖子类型名称';
    return (
      '<div class="nameArea">' +
      field('规划行名称（选填）', inp) +
      '<span class="nameHint" id="nameHelp">' +
      words +
      '，' +
      (r.kind === 'h' ? '可直接修改。' : '按 <kbd>Tab</kbd> 可直接改名。') +
      '</span></div>'
    );
  }
  main.addEventListener('focusin', (e) => {
    if (e.target.dataset.field === 'name' && draft?.r && !draft.r.name) e.target.select();
  });
  main.addEventListener('focusout', (e) => {
    if (e.target.dataset.field === 'name' && draft?.r && !e.target.value.trim())
      e.target.value = fallbackName(draft.r, draft);
  });
  function contentUI(r) {
    if (r.kind === 'h')
      return card(
        pair('<h3>关联产品</h3>', btn('chooseProd', esc(prodStr(r.products) || '未绑定产品') + '　›', 'link')),
        nameUI(r),
      );
    const types = listed(r);
    return card(
      field(
        '帖子类型',
        select('type', [['', '请选择帖子类型'], ...types.map((v) => [v, v])], r.type, '帖子类型'),
      ),
      nameUI(r),
    );
  }
  function timesUI(r) {
    return card(
      pair('<h3>时间安排</h3>', btn('addblock', icon('more', 15) + '添加时间段', 'link')),
      visiblePeriods(
        r,
        (b, i) =>
          '<div class="rangeRow"><div><strong>' +
          esc(dateName(b)) +
          '</strong><div class="rvSoft">' +
          labelMode(b) +
          (b.mode === 'two' ? ' · 付费至 ' + pretty(b.stop) : '') +
          '</div></div>' +
          btn('editblock', '修改时间', 'link', val('idx', i)) +
          btn('removeblock', '移除', 'rem', val('idx', i)) +
          '</div>',
      ) || note('可以先建行，日期确定后再添加。'),
    );
  }

  // 新时间跟随正在看的年表。编辑已有跨年安排时，两端原日期仍可选。
  function calendarRange(d) {
    const start = Math.min(-11, d.block?.a ? indexOfDate(d.block.a) : 0);
    const end = Math.max(24, d.block?.b ? indexOfDate(d.block.b) : 0);
    return { start, lastPair: end - 1 };
  }
  function clampMonth(d, m) {
    const { start, lastPair } = calendarRange(d);
    return Math.min(lastPair, Math.max(start, m));
  }
  function picktime(d, idx) {
    const r = d.r;
    d.idx = idx;
    d.block = clone(
      r.blocks[idx] || {
        a: '',
        b: '',
        mode: r.kind === 'n' ? 'na' : r.kind === 'h' && !r.products.length ? '' : 'full',
        stop: '',
      },
    );
    d.stage = 'time';
    d.dateField = d.block.a ? 'b' : 'a';
    d.focusMonth = clampMonth(d, d.block.a ? indexOfDate(d.block.a) : 0);
  }
  const speed = (text, act, token, cl, attrs = '') => btn(act, text, cl, val('v', token) + attrs);
  function monthFaces(d) {
    const b = d.block;
    const { start, lastPair } = calendarRange(d);
    const roughStart = roughDate(b,'a'), roughEnd = roughDate(b,'b');
    const cal = (m) => {
      const dow = (new Date(year, m - 1, 1).getDay() + 6) % 7,
        total = last(m),
        useLeft = m === d.focusMonth;
      const prev = speed(
        '‹',
        'turnMonth',
        -1,
        'mv',
        d.focusMonth === start ? ' disabled aria-label="上一月"' : ' aria-label="上一月"',
      );
      const next = speed(
        '›',
        'turnMonth',
        1,
        'mv',
        d.focusMonth === lastPair ? ' disabled aria-label="下一月"' : ' aria-label="下一月"',
      );
      const monthbar =
        '<div class="monthbutton">' +
        (useLeft ? prev : '<i></i>') +
        select(
          'month',
          Array.from({ length: lastPair - start + 2 }, (_, i) => [start + i, yOf(start + i) + ' 年 ' + mo(start + i) + ' 月']),
          m,
          '选择月份',
        ) +
        (useLeft ? '<i></i>' : next) +
        '</div>';
      const fast = presets
        .map((v, i) => {
          const name = preName(m, i);
          const selected = (roughStart.endsWith(v) && indexOfDate(b.a) === m) ||
            (roughEnd.endsWith(v) && indexOfDate(b.b) === m);
          return speed(
            v,
            'quick',
            m + ':' + i,
            selected ? 'sel' : '',
            ' aria-label="' + name + '" aria-pressed="' + !!selected + '"',
          );
        })
        .join('');
      const cells =
        dates.map((n) => '<div class="dayName">' + n + '</div>').join('') +
        '<div></div>'.repeat(dow) +
        Array.from({ length: total }, (_, i) => {
          const date = at(m, i + 1);
          // 快捷时间只选中快捷按钮。混选时，日历只点亮手选的那一天。
          const cls = roughStart || roughEnd
            ? ((!roughStart && date === b.a) || (!roughEnd && date === b.b)) ? 'edge single' : ''
            : date === b.a || date === b.b
              ? 'edge ' + (b.a === b.b ? 'single' : date === b.a ? 'begin' : 'end')
              : date > b.a && date < b.b
                ? 'middle'
                : '';
          return speed(i + 1, 'day', date, cls, ' aria-label="' + date + '"');
        }).join('');
      return (
        '<div class="calendarFace">' +
        monthbar +
        '<div class="calbar">' +
        fast +
        '</div><div class="calDays">' +
        cells +
        '</div></div>'
      );
    };
    return cal(d.focusMonth) + cal(d.focusMonth + 1);
  }
  const dateHint = (key) =>
    key === 'a' ? '在日历上选开始日期。' : '在日历上选结束日期。要改开始日期，请点「开始」。';
  function markDateField(key) {
    draft.dateField = key;
    q('.rvDatePair', main).dataset.picking = key;
    q('#rv-date-hint', main).textContent = dateHint(key);
  }
  function targetDateInput(e) {
    if (e.target.matches('.rvDatePair input')) markDateField(e.target.dataset.field);
  }
  on(main, 'focusin', targetDateInput);
  on(main, 'click', targetDateInput);

  function dateSummary(b) {
    if (!b.a || !b.b) return note('可用快捷时间或日期');
    if (b.a > b.b) return note('结束日期不能早于开始日期');
    if (b.fromHalf) return stamp('原计划 · ' + dateName(b));
    if (b.guess) {
      const left = roughDate(b,'a'), right = roughDate(b,'b');
      return stamp(left && right ? '预计时间' : left ? '开始时间为预估' : '结束时间为预估');
    }
    return stamp(b.a === b.b ? '当日' : '共 ' + days(b.a, b.b) + ' 天');
  }
  function dateCover(b,k) {
    if(!b[k])return '';
    const approx=roughDate(b,k);
    const samePart=approx && k==='b' && !b.guess.includes(' 至 ');
    const md=approx ? approx.replace('月',' 月') : month(b[k])+' 月 '+day(b[k])+' 日';
    const text=samePart?'可选结束时间':b[k].slice(0,4)+' 年 '+md;
    return '<span class="approxValue'+(samePart?' optionalEnd':'')+'">'+esc(text)+'</span>';
  }
  function calendarUI(d) {
    const b = d.block;
    const { start, lastPair } = calendarRange(d);
    const dateInput = (k, title) => {
      const approx = roughDate(b,k);
      return field(title, '<span class="dateControl">' +
        input(k, approx ? '' : b[k], '',
          'type="date" aria-describedby="rv-date-hint" min="' + yOf(start) +
          '-01-01" max="' + yOf(lastPair) + '-12-31"') +
        dateCover(b,k) +
        '</span>');
    };
    const paid =
      d.r.kind !== 'n'
        ? '<div class="feeOptions">' +
          field(
            '投放方式',
            select(
              'mode',
              [
                ...(d.r.kind === 'h' && (d.choice === 'no' || !d.r.products.length || !b.mode)
                  ? [['', stageNames.undecided]]
                  : []),
                ['full', '全程付费'],
                ['two', '先付费后看自然流'],
                ...(['old', 'org'].includes(b.mode) ? [[b.mode, labelMode(b)]] : []),
              ],
              b.mode,
              '投放方式',
            ),
          ) +
          (b.mode === 'two'
            ? field(
                '最后付费日',
                input(
                  'stop',
                  b.stop,
                  '',
                  'type="date" min="' +
                    (b.a || year + '-01-01') +
                    '" max="' +
                    (b.b ? shift(b.b, -1) : year + '-12-31') +
                    '"',
                ),
              ) + note('次日起观察自然流')
            : '') +
          '</div>'
        : '';
    return (
      '<div class="rvDatePair" data-picking="' +
      d.dateField +
      '">' +
      dateInput('a', '开始') +
      icon('arr') +
      dateInput('b', '结束') +
      '<div class="rvDateSummary">' +
      dateSummary(b) +
      '</div></div>' +
      card('<div class="cals">' + monthFaces(d) + '</div>') +
      pair(
        '<span class="hint" id="rv-date-hint" aria-live="polite">' + dateHint(d.dateField) + '</span>',
        btn('clearDate', '清空日期', 'link'),
      ) +
      paid +
      field('时间段备注（选填）', input('caption', b.caption, '补充这次安排的说明'))
    );
  }
  function pageFor(d) {
    const { stage, r } = d;
    const title = r ? (d.isNew ? '新建' + kinds[r.kind] : '编辑规划行') + '　·　' + subjects[r.s] : '';
    switch (stage) {
      case 'chooseDates':
        return [
          d.action === 'delete' ? '要删除哪一年的安排？' : '要暂停哪一年的安排？',
          card(
            '<h3>' + esc(rowTitle(r)) + '</h3>',
            ...family(r).map((x) =>
              btn(
                'chooseOwner',
                '<b>' + x.raw.year + ' 年规划</b><span>' + esc(allDates(x)) + '</span>',
                'ownerOption',
                val('id', x.id),
              ),
            ),
          ),
          end('', ''),
          590,
        ];
      case 'choose':
        return [
          '新建规划行',
          card(
            field('学科', select('pickS', Object.entries(subjects), d.s, '学科')),
            field('推广类别', select('pickK', Object.entries(kinds), d.k, '推广类别')),
          ),
          end('chooseNext', '下一步 →'),
          530,
        ];
      case 'prod':
        return [
          '新建硬推广　·　' + subjects[r.s],
          method(d) + steps(d) + productUI(d),
          end('nextInfo', '下一步　安排时间 →', esc(productTitle(r) || '请选择产品')),
          848,
        ];
      case 'bind':
        return [
          '关联产品　·　' + subjects[r.s],
          productUI(d),
          end('savebind', d.act === 'bind' ? '保存关联' : '使用所选产品', note('可多选产品和班别。')),
          804,
        ];
      case 'info':
        return [title, contentUI(r), end('nextPeriod', '下一步　安排时间 →', ''), 650];
      case 'periods':
        return [
          title,
          timesUI(r) + btn('editsop', 'SOP 链接与备注　›', 'link'),
          end('save', '保存规划行', esc(sourceName(r)), 'prevInfo'),
          848,
        ];
      case 'edit':
        return [
          title,
          contentUI(r) + timesUI(r) + btn('editsop', 'SOP 链接与备注　›', 'link'),
          end('save', '保存修改', r.past ? '原规划名称会保留，除非手动改名。' : ''),
          836,
        ];
      case 'time': {
        const creating = d.isNew && d.act === 'prod',
          just = creating && d.choice === 'no';
        const heading = creating ? (just ? method(d) : steps(d)) + nameUI(r, d) : '';
        const headingName = creating ? title : '安排时间　·　' + sourceName(r);
        return [
          headingName,
          heading + calendarUI(d),
          end(
            'saveTime',
            d.back ? '使用此时间段' : creating ? '保存规划行' : '保存时间',
            just ? '产品可以稍后关联' : kinds[r.kind] + '　·　' + esc(subjects[r.s]),
            d.back ? 'backTime' : creating && !just ? 'prevProd' : '',
          ),
          848,
        ];
      }
      case 'sop':
        return [
          'SOP 链接与备注',
          card(
            field(
              '规划行备注（选填）',
              '<textarea data-field="note" rows="3" placeholder="填写说明">' + esc(r.note) + '</textarea>',
            ),
            pair('<h3>SOP 链接</h3>', btn('newLink', '＋ 添加链接', 'link')),
            r.links
              .map(
                (a, i) =>
                  '<div class="rangeRow">' +
                  input('url', a.url, 'https://…', val('i', i)) +
                  btn('removeLink', '移除', 'rem', val('i', i)) +
                  '</div>',
              )
              .join(''),
            note('可添加多个链接，例如企微文档地址。'),
          ),
          end('saveSop', d.sopBack ? '完成' : '保存资料', esc(r.name)),
          640,
        ];
      case 'memo':
        return [
          year + ' 年度说明',
          field(
            '年度安排',
            '<textarea rows="9" data-field="memo" placeholder="填写年度说明">' + esc(d.memo) + '</textarea>',
          ),
          end('saveMemo', '保存说明'),
          670,
        ];

      case 'copy':
        return [
          '复制年度',
          card(
            across(
              field('来源年度', input('src', year, '', 'readonly')),
              field('目标年度', input('target', d.target, '', 'type="number" min="2000" max="9999"')),
            ),
            note('按年份平移日期，保留产品、班别和投放方式。已有安排原样保留，只补没有安排的日期。'),
          ),
          end('saveCopy', '复制年度'),
          610,
        ];
    }
  }
  function showTimeWithin(idx) {
    const d = draft;
    d.back = d.stage;
    picktime(d, idx);
    refresh();
  }
  function useTime(d) {
    const t = d.block;
    if (!t.a || !t.b || t.a > t.b) return say('请选起止日期，结束不能早于开始。');
    if (!overlaps(t.a, t.b)) return say('这段时间不在 ' + year + ' 年表内，请切换到 ' + t.a.slice(0, 4) + ' 年安排。');
    if (t.mode === 'two' && (!t.stop || t.stop < t.a || t.stop >= t.b))
      return say('最后付费日须在这段时间内，并至少留一天观察自然流。');
    if (t.mode === 'old' && t.fee.some(([a, b]) => a < t.a || b > t.b))
      return say('旧付费段超出所选日期，请重新选择投放方式。');
    if (!t.fromHalf && t.mode === 'old') return say('修改旧日期时，请重新选择投放方式。');
    if (!t.fromHalf) delete t.fee;
    const conflict = d.r.blocks.find((v, i) => i !== d.idx && t.a <= v.b && t.b >= v.a);
    if (conflict) return say('这段时间与同一行的「' + dateName(conflict) + '」重叠，请调整起止日期。');
    if (!d.back && d.r.id && d.r.active) {
      const existing = family(d.r)
        .filter((row) => row.id !== d.r.id)
        .flatMap((row) => row.blocks)
        .find((b) => t.a <= b.b && t.b >= b.a);
      if (existing) return say('「' + rLabel(d.r) + '」已有 ' + fullDates(existing) + ' 的安排，日期不能重复。');
    }
    // 直接保存时用副本组装请求，断网或冲突后仍可在原表单修改、重试。
    if (!d.back) d = clone(d);
    if (d.idx >= 0) d.r.blocks[d.idx] = t;
    else d.r.blocks.push(t);
    d.r.blocks.sort((x, y) => x.a.localeCompare(y.a));
    delete d.block;
    if (d.back) {
      d.stage = d.back;
      d.back = null;
      refresh();
    } else saveRow(d);
  }
  async function saveRow(d) {
    const r = clone(d.r);
    if (r.kind === 'h' && d.choice === 'no' && d.isNew) r.products = [];
    if (r.products.some((p) => p.specific && !p.classes.length)) return say('请指定至少一个班别。');
    r.name = r.name.trim() || fallbackName(r, d) || sourceName(r);

    await commit(r, '已保存' + kinds[r.kind]);
  }

  function switchMonth(m) {
    draft.focusMonth = clampMonth(draft, m);
    refresh();
  }
  // 修改一端时，只保留另一端仍适用的快捷时间名称。
  function updateDate(b, key, value, tag = '') {
    const other = key === 'a' ? 'b' : 'a';
    const labels = b.guess?.split(' 至 ');
    const label = labels?.at(other === 'a' ? 0 : -1);
    const keep =
      b[other] &&
      label &&
      presets.some((preset, i) => {
        if (!label.endsWith(preset)) return false;
        const [a, z] = refDay(indexOfDate(b[other]), i);
        return other === 'a' ? a === b.a && a <= value : z === b.b && z >= value;
      });
    b[key] = value;
    b.fromHalf = false;
    delete b.guess;
    if (value && b[other] && (tag || keep)) {
      const here = tag || pretty(value);
      const there = keep ? label : pretty(b[other]);
      b.guess = here === there ? here : key === 'a' ? here + ' 至 ' + there : there + ' 至 ' + here;
    }
  }
  function chooseDate(ymd, i) {
    const d = draft,
      b = d.block;
    const [a, z] = i == null ? [ymd, ymd] : refDay(ymd, i);
    const tag = i == null ? '' : preName(ymd, i);
    const start = d.dateField === 'a';
    // 空白时一次点击即可安排一天或一个快捷时段。此后只改蓝框标出的日期。
    if (!(start ? b.b : b.a)) {
      b.a = a;
      b.b = z;
      b.fromHalf = false;
      b.guess = tag;
    } else {
      if (start && a > b.b) return say('开始日期不能晚于结束日期。请先改结束日期，或清空日期重新选。');
      if (!start && z < b.a) return say('结束日期不能早于开始日期。要改开始日期，请点「开始」。');
      updateDate(b, d.dateField, start ? a : z, tag);
    }
    d.dateField = 'b';
    refresh();
  }
  function filterProducts() {
    const d = draft;
    all('.prodBox', main).forEach(
      (n) => (n.hidden = !n.dataset.product.toLowerCase().includes((d.search || '').toLowerCase().trim())),
    );
    q('.missing', main).hidden = !!q('.prodBox:not([hidden])', main);
  }
  function takeInputs(e) {
    const el = e.target,
      k = el.dataset.field,
      d = draft;
    if (!k || !d) return;
    const v = el.value,
      r = d.r,
      b = d.block,
      i = +el.dataset.i;
    if (e.type === 'input') {
      if (k === 'search') {
        d.search = v;
        filterProducts();
      }
      if (k === 'name' || k === 'note') r[k] = v;
      if (k === 'url') r.links[i].url = v;
      if (k === 'caption') b.caption = v;
      if (k === 'target' || k === 'memo') d[k] = v;
      if (k === 'a' || k === 'b') {
        el.nextElementSibling?.remove();
        updateDate(b, k, v);
      }
      if (k === 'stop') {
        b.stop = v;
        b.fromHalf = false;
      }
      return;
    }
    if (k === 'src') d[k] = +v;
    if (k === 'pickS') d.s = v;
    if (k === 'pickK') d.k = v;
    if (k === 'month') switchMonth(+v);
    if (k === 'mode') {
      b.mode = v;
      b.fromHalf = false;
      delete b.fee;
      if (v === 'two' && !b.stop && b.a && b.b && b.a < b.b) b.stop = '';
      refresh();
    }
    if (k === 'a' || k === 'b') {
      // 保留正在输入的日期框，避免键盘输入或用 Tab 切换时丢失焦点。
      const other = k === 'a' ? 'b' : 'a';
      if (v && !b[other]) {
        b[other] = v;
        q('[data-field=' + other + ']', main).value = v;
      }
      for (const side of [k,other]) {
        const control=q('[data-field=' + side + ']',main);
        control.nextElementSibling?.remove();
        if (side===other && !roughDate(b,other)) control.value=b[other]||'';
        control.insertAdjacentHTML('afterend',dateCover(b,side));
      }
      if (v) d.focusMonth = clampMonth(d, indexOfDate(v));
      markDateField(v ? 'b' : k);
      q('.cals', main).innerHTML = monthFaces(d);
      q('.rvDateSummary', main).innerHTML = dateSummary(b);
      q('[data-rverror]', main).hidden = true;
      const stop = q('[data-field=stop]', main);
      if (stop) {
        stop.min = b.a || year + '-01-01';
        stop.max = b.b ? shift(b.b, -1) : year + '-12-31';
      }
    }
    if (k === 'type') {
      const previous = r.type;
      r.type = v;
      const el = q('[data-field=name]', main);
      if (!r.name.trim() || (!r.past && r.name === previous)) {
        r.name = '';
        el.value = v;
      }
      el.placeholder = v || '选择帖子类型后自动填写';
    }
    if (k === 'catalogYear') {
      d.catalogYear = +v;
      d.search = '';
      refresh();
    }
    if (['product', 'scope', 'klass'].includes(k)) {
      const { id, name, year: y, revision } = available(d)[i];
      const p = r.products.find((p) => p.id === id);
      if (k === 'product') {
        if (el.checked) r.products.push({ id, name, year: y, revision, classes: [] });
        else r.products.splice(r.products.indexOf(p), 1);
      }
      if (k === 'scope') {
        p.specific = v === 'some';
        if (!p.specific) p.classes = [];
      }
      if (k === 'klass') p.classes = el.checked ? [...p.classes, v] : p.classes.filter((x) => x !== v);
      refresh();
      filterProducts();
    }
  }
  main.addEventListener('input', takeInputs);
  main.addEventListener('change', takeInputs);
  const yes = (title, body, action, red = false) =>
    businessConfirm(body, { title, confirmLabel: action, cancelLabel: '取消', danger: red });
  const tip = document.createElement('div');
  tip.className = 'barTip';
  tip.hidden = true;
  document.body.append(tip);
  let tipTarget = null;
  const hideTip = () => {
    tip.hidden = true;
    tipTarget = null;
  };
  function showTip(node) {
    if (!node || tipTarget === node || modal.open) return;
    if (node.classList.contains('totalBar')) return;
    const base = node.getAttribute('data-hint') || node.title;
    const label = base;
    if (!label) return;
    node.removeAttribute('title');
    node.dataset.hint = label;
    tipTarget = node;
    const [title, ...parts] = label.split('\n');
    tip.innerHTML = '<b>' + esc(title) + '</b>' + parts.map((p) => '<span>' + esc(p) + '</span>').join('');
    tip.hidden = false;
    const box = node.getBoundingClientRect(),
      b = tip.getBoundingClientRect();
    tip.style.left =
      Math.max(10, Math.min(window.innerWidth - b.width - 12, box.left + (box.width - b.width) / 2)) + 'px';
    tip.style.top = (box.top >= b.height + 16 ? box.top - b.height - 10 : box.bottom + 10) + 'px';
  }
  for (const [a, b] of [
    ['pointerover', 'pointerout'],
    ['focusin', 'focusout'],
  ]) {
    app.addEventListener(a, (e) => showTip(labelOwners.get(e.target) || e.target.closest('.rvBar,.itemNote')));
    app.addEventListener(b, (e) => {
      if (tipTarget && !tipTarget.contains(e.relatedTarget)) hideTip();
    });
  }
  on(window, 'scroll', hideTip, true);
  on(window, 'resize', hideTip);
  on(document, 'pointerdown', hideTip, true);

  const lens = document.createElement('dialog');
  lens.id = 'rvFocus';
  lens.setAttribute('aria-labelledby', 'rvFocusTitle');
  lens.setAttribute('data-dialog-cancel-managed', 'true');
  document.body.append(lens);
  let anchor = null,
    focusedSpan = null,
    exiting = false;
  function focusItems({ s, k, a, b, branch }) {
    const relevant = rows().filter((r) => r.active && r.s === s && r.kind === branch);
    const items = relevant
      .map((r) => {
        const pieces = r.blocks
          .flatMap((t, i) => {
            if (!overlaps(t.a, t.b) || t.a > b || t.b < a) return [];
            const parts =
              r.kind === 'n'
                ? [[t.a, t.b, 'free']]
                : t.mode === ''
                  ? [[t.a, t.b, 'undecided']]
                  : [
                      ...fees(t).map((p) => [...p, 'paid']),
                      ...subtract([[t.a, t.b]], fees(t)).map((p) => [...p, 'organicOnly']),
                    ];
            return parts
              .filter(([l, h]) => l <= b && h >= a)
              .map(([l, h, code]) => ({ t, i, x: l < a ? a : l, y: h > b ? b : h, code, l, h }));
          })
          .sort((a, b) => a.x.localeCompare(b.x));
        return { r, pieces };
      })
      .filter((item) => item.pieces.length);
    const rank = ({ pieces }) => Number(!pieces.some((p) => p.code === k));
    return items.sort(
      (u, v) =>
        rank(u) - rank(v) ||
        u.pieces[0].x.localeCompare(v.pieces[0].x) ||
        u.pieces[0].y.localeCompare(v.pieces[0].y) ||
        u.r.name.localeCompare(v.r.name),
    );
  }
  function renderFocus(f, width) {
    const { s, k, a, b } = f;
    const list = focusItems(f);
    const l = rawAngle(a),
      total = rawAngle(b, 1) - l;
    const pos = (d, end = 0) => (100 * (rawAngle(d, end) - l)) / total;
    const len = (x, y) => pos(y, 1) - pos(x);
    const marks = [];
    const months = indexOfDate(b) - indexOfDate(a) + 1;
    if (months >= 3 || (months === 2 && days(a, b) > 35)) {
      for (let m = indexOfDate(a); m <= indexOfDate(b); m++) {
        const x = m === indexOfDate(a) ? a : at(m),
          y = m === indexOfDate(b) ? b : at(m, last(m));
        marks.push([pos(x), len(x, y), mo(m) + ' 月']);
      }
    } else {
      const n = days(a, b);
      let count = Math.min(n, Math.max(2, Math.floor(width / 68)));
      while (count > 1 && (Math.floor(n / count) * width) / n < Math.min(64, width / count - 3)) count--;
      for (let i = 0; i < count; i++) {
        const x = shift(a, Math.round((i * n) / count)),
          y = shift(a, Math.round(((i + 1) * n) / count) - 1);
        const name =
          x === y
            ? months === 1
              ? day(x) + ' 日'
              : smallDate(x)
            : months === 1
              ? day(x) + '–' + day(y) + ' 日'
              : month(x) === month(y)
                ? smallDate(x) + '–' + day(y)
                : smallDate(x) + '–' + smallDate(y);
        marks.push([pos(x), len(x, y), name]);
      }
    }
    const scale = marks
      .map(
        ([x, w, t]) =>
          '<span style="left:' + x + '%;width:' + w + '%">' + ((w * width) / 100 >= 37 ? t : '') + '</span>',
      )
      .join('');
    const guide = marks.map(([x, w], i) => '<i style="left:' + x + '%;width:' + w + '%"></i>').join('');
    const summary = ['h', 's', 'n']
      .map((kind) => {
        const n = list.filter((o) => o.r.kind === kind).length;
        return n ? kinds[kind] + ' ' + n + ' 项' : '';
      })
      .filter(Boolean)
      .join('　');
    const stages = ['paid', 'organicOnly', 'free', 'undecided'].filter((t) =>
      list.some((o) => o.pieces.some((p) => p.code === t)),
    );
    const head = subjects[s] + '　·　' + kinds[f.branch] + (f.branch === 'n' ? '' : '　' + stageNames[k]);
    const shown = formatted(summaryBounds(phaseData(s,f.branch==='n'?null:f.branch).items,k,a,b));
    const title = btn(
      'dismissFocus',
      '<strong id="rvFocusTitle">' + esc(head) + '</strong><b>' + esc(shown) + '</b>' + icon('close', 18),
      'floatBar ' + k,
      'aria-label="' + esc(head + ' ' + shown + '，点击收起') + '" autofocus',
    );
    const content = list
      .map(({ r, pieces }, j) => {
        const name = shortTitle(r);
        const whom = btn(
          'focusedRow',
          '<b>' + esc(name) + '</b>',
          'focusLabel',
          val('id', r.id) +
            val('idx', pieces[0].i) +
            'title="' +
            esc(r.name + '　' + pieces.map(({t,x,y}) => formatted(boundsOf(t,x,y))).join('、')) +
            '"',
        );
        const bars = pieces
          .map(({ x, y, t, i, code, l, h }, ind) => {
            const start = pos(x),
              w = len(x, y);
            const segment = boundsOf(t,x,y);
            const actual = stageNames[code] + '　' + formatted(segment);
            const full = dateName(t);
            const clipped = l < x || h > y;
            const help = esc(
              r.name +
                '\n' +
                actual +
                (clipped || t.a !== x || t.b !== y || t.fromHalf ? '\n完整安排　' + full : '') +
                (t.caption ? '\n' + t.caption : ''),
            );
            const previous = pieces[ind - 1],
              next = pieces[ind + 1],
              left = previous && shift(previous.y, 1) === x,
              right = next && shift(y, 1) === next.x;
            const text = formatted(segment,'short').replace(' – ', '–');
            const tiny = (w * width) / 100 < text.length * 6.65 + 10 + (clipped ? 9 : 0);
            const gapL = ((start - (previous ? pos(previous.y, 1) : 0)) * width) / 100;
            const gapR = (((next ? pos(next.x) : 100) - start - w) * width) / 100;
            const outside = tiny && (gapL > (previous ? 165 : 85) || gapR > (next ? 165 : 85));
            const before = gapL > gapR;
            const offset = before ? 'right:' + (100 - start) + '%' : 'left:' + (start + w) + '%';
            const tag = outside ? '<span class="beside" style="' + offset + '">' + text + '</span>' : '';
            return (
              btn(
                'focusedRow',
                tiny ? '' : '<span>' + text + '</span>',
                'childBar ' +
                  code +
                  (l < x ? ' continuesBefore' : '') +
                  (h > y ? ' continuesAfter' : '') +
                  (left ? ' adjacentLeft' : '') +
                  (right ? ' adjacentRight' : ''),
                val('id', r.id) +
                  val('idx', i) +
                  'title="' +
                  help +
                  '" aria-label="' +
                  help +
                  '" style="left:' +
                  start +
                  '%;width:' +
                  w +
                  '%"',
              ) + tag
            );
          })
          .join('');
        return (
          '<div class="focusLine" data-kind="' +
          r.kind +
          '" style="--lag:' +
          Math.min(j, 6) * 15 +
          'ms">' +
          whom +
          '<div class="focusTrack">' +
          guide +
          bars +
          '</div></div>'
        );
      })
      .join('');
    const continuations = list.some((o) => o.pieces.some((p) => p.x !== p.l || p.y !== p.h));
    const legend = stages.map((t) => '<span><i class="' + t + '"></i>' + stageNames[t] + '</span>').join('');
    return (
      title +
      '<div class="fall"><div class="focusPaper"><div class="focusLine focusHeader"><strong>' +
      summary +
      '</strong><div class="focusTrack">' +
      scale +
      '</div></div><div class="focusList">' +
      content +
      '</div><div class="focusFooter">' +
      legend +
      '<small>' +
      (continuations ? '‹  › 跨出所选时段　·　' : '') +
      '点时间条看完整安排</small></div></div></div>'
    );
  }
  function positionFocus(f, source) {
    const rect = source.getBoundingClientRect();
    const vw = document.documentElement.clientWidth,
      vh = window.innerHeight;
    const mobile = vw < 670;
    const margin = mobile ? 6 : 10;
    const label = mobile ? Math.min(vw * 0.35, 165) : vw < 1100 ? 206 : 246;
    const inset = mobile ? 6 : 14;
    const minw = mobile ? 0 : rect.width >= 450 ? 450 : Math.min(532, Math.max(448, vw * 0.39));
    const track = Math.min(Math.max(rect.width, minw), vw - margin * 2 - label - inset * 2);
    const width = track + label + inset * 2;
    const cx = rect.left + rect.width * 0.5;
    const x = Math.max(margin, Math.min(vw - width - margin, cx - track / 2 - label - inset));
    const h = Math.min(50, Math.max(38, rect.height + 14));
    const goal = rect.top + rect.height / 2 - h / 2 - 7;
    const height = focusItems(f).length * (mobile ? 37 : 40) + h + 105;
    const y = Math.max(
      margin,
      Math.min(goal, Math.max(36, vh - height - margin, Math.min(vh - 278, goal - 155))),
    );
    const origin = mobile ? 0 : label + inset;
    const realW = mobile ? width : track;
    const body = lens.style;
    for (const [prop, n] of Object.entries({
      left: x,
      top: y,
      width,
      '--headH': h,
      '--label': label,
      '--inset': inset,
      '--avail': Math.max(80, vh - y - h - 103 - margin),
      '--fromX': cx - x - origin - realW / 2,
      '--fromY': rect.top + rect.height / 2 - y - h / 2,
      '--start': origin,
      '--barW': realW,
    })) {
      body.setProperty(prop, n + 'px');
    }
    body.setProperty('--ratioX', Math.min(1, rect.width / realW));
    body.setProperty('--ratioY', rect.height / h);
    lens.dataset.tone = tone(f.s);
    lens.innerHTML = renderFocus(f, track);
  }
  function openFocus(source) {
    if (lens.open) return;
    hideTip();
    const { s, k, a, b, branch } = source.dataset;
    focusedSpan = { s, k, a, b, branch };
    anchor = source;
    source.setAttribute('aria-expanded', 'true');
    positionFocus(focusedSpan, anchor);
    setBusinessScrollLock(lens, true);
    showBusinessDialog(lens, true);
  }
  async function closeFocus(toRow = false) {
    if (!lens.open || exiting) return;
    exiting = true;
    const fold = lens.querySelector('.fall');
    const foldStyle = getComputedStyle(fold);
    const bar = lens.querySelector('.floatBar');
    fold.style.setProperty('--fold-height', foldStyle.gridTemplateRows);
    fold.style.setProperty('--fold-alpha', foldStyle.opacity);
    fold.style.setProperty('--fold-offset', foldStyle.transform);
    bar.style.setProperty('--bar-position', getComputedStyle(bar).transform);
    bar.style.setProperty('--letter-alpha', getComputedStyle(bar.firstElementChild).opacity);
    await closeBusinessDialog(lens);
    anchor?.setAttribute('aria-expanded', 'false');
    if (!toRow && anchor?.isConnected) anchor.focus({ preventScroll: true });
    hideTip();
    anchor = null;
    focusedSpan = null;
    exiting = false;
  }
  lens.addEventListener('cancel', (e) => {
    e.preventDefault();
    void closeFocus();
  });
  bindBusinessBackdrop(lens, () => void closeFocus(), signal);
  lens.addEventListener('click', (e) => {
    if (e.target === lens || e.target.classList.contains('fall')) void closeFocus();
  });
  on(window, 'resize', () => {
    if (lens.open && anchor && !exiting) {
      positionFocus(focusedSpan, anchor);
      q('.floatBar', lens)?.focus({ preventScroll: true });
    }
  });
  on(window, 'popstate', () => {
    if (lens.open) void closeFocus();
  });
  async function act(el) {
    hideTip();
    const { act: a, id, s, k, v, grp: g } = el.dataset,
      idx = el.dataset.idx === undefined ? -1 : +el.dataset.idx;
    if (el.hasAttribute('data-order-handle')) return;
    const r = rowBy(id || selected),
      d = draft;
    switch (a) {
      case 'examShow':showExam('exam-'+id,el);break;
      case 'examList':showExam('exam-'+s,el);break;
      case 'newExam':editExam(s);break;
      case 'editExam':editExam(byEvent(id).subject,byEvent(id));break;
      case 'removeExam':{
        const e=byEvent(id);
        if(await businessConfirm('删除「'+e.title+'」和它的关联？原有规划和帖子会保留。',{title:'删除重要节点',danger:true,confirmLabel:'删除节点',cancelLabel:'取消'})){
         try{await postExam({action:'remove',id,revision:e.revision});render();showExam('exam-'+e.subject,el)}catch(ex){toast(ex.message)}
        }break;
      }
      case 'matchExam':chooseEvents(r,r.blocks[idx]);break;
      case 'examMatch':choosePlans(byEvent(id));break;
      case 'book':addBookings(r,r.blocks[idx]);break;
      case 'moveBooking':moveBooking(id);break;
      case 'inspect':
        inspect(id, idx);
        break;

      case 'monthList':
        selectBlock = -1;
        inspector.open('month-' + el.dataset.month, el);
        break;
      case 'readSop':
        inspect(id);
        q('#dsop', panel).open = true;
        break;
      case 'subject':
        hidePanel();
        sub = s;
        render();
        q('[data-act=subject][data-s="' + s + '"]')?.focus({ preventScroll: true });
        break;
      case 'inactive':
        hidePanel();
        showOff = !showOff;
        render();
        break;
      case 'summary': {
        summary = !summary;
        el.setAttribute('aria-expanded', String(summary));
        const area = q('#subjectList');
        area.inert = !summary;
        area.classList.toggle('visible', summary);
        break;
      }
      case 'expandAds':
        if (selected) hidePanel();
        toggleAds(s);
        break;
      case 'phase':
        if (selected) hidePanel();
        openFocus(el);
        break;
      case 'dismissFocus':
        await closeFocus();
        break;
      case 'focusedRow':
        if (!exiting) {
          await closeFocus(true);
          const wasClosed=folded.delete(r.s + '-' + r.kind);
          if (wasClosed||!q('[data-row="' + id + '"]')) render();
          inspect(id, idx);
        }
        break;
      case 'fold':
        if (folded.has(g)) folded.delete(g);
        else {
          folded.add(g);
          if (rowBy(selected) && rowBy(selected).s + '-' + rowBy(selected).kind === g) hidePanel();
        }
        {
          const group=el.closest('.planGroup'),open=!folded.has(g);
          group.classList.toggle('isClosed',!open);
          q('.groupMotion',group).inert=!open;
          q('.rvFold',group).setAttribute('aria-expanded',String(open));
        }
        break;
      case 'memo':
        fly({ stage: 'memo', memo: yr().memo });
        break;

      case 'saveMemo':
        await send(
          '/year/' + year,
          'PATCH',
          { instructions: d.memo.trim() || null, expectedUpdatedAt: data.yearInfo?.updatedAt || null },
          '年度说明已保存',
        );
        break;
      case 'copy':
        fly({ stage: 'copy', src: year, target: year + 1 });
        break;
      case 'saveCopy':
        await send('/year/' + year + '/copy', 'POST', { targetYear: Number(d.target) }, '已复制年度规划');
        break;
      case 'add':
        if (!s) fly({ stage: 'choose', s: sub === 'all' ? Object.keys(subjects)[0] : sub, k: 'h' });
        else start(emptyRow(s, k), k === 'h' ? 'prod' : 'info');
        break;
      case 'chooseNext':
        await shut(true);
        start(emptyRow(d.s, d.k), d.k === 'h' ? 'prod' : 'info');
        break;
      case 'bind':
      case 'edit':
      case 'sop':
        start(r, a);
        break;
      case 'time':
        start(r, 'time', idx);
        break;
      case 'deletePeriod': {
        const period = r?.blocks[idx];
        if (!period || !can('edit') || draft || order.busy()) return;
        const confirmed = await yes(
          '删除这个时间段？',
          '「' + rowTitle(r) + '」的 ' + fullDates(period) + ' 将被删除。规划行和其他时间段都会保留。',
          '删除时间段',
          true,
        );
        if (confirmed) {
          // 用原始下标移除，保留当前年表没有显示的时间段。
          const copy = clone(r);
          copy.blocks.splice(idx, 1);
          await send('/' + id, 'PATCH', payload(copy, true), '已删除时间段', id);
        }
        break;
      }
      case 'chooseOwner': {
        const { action, keyboard } = d;
        if (await shut(true)) await applyRemoval(r, action, keyboard);
        break;
      }
      case 'deletePlan':
        await applyRemoval(r, 'delete', false);
        break;
      case 'activate':
        if (
          !r.active ||
          (await yes(
            '暂停「' + rowTitle(r) + '」',
            allDates(r) + '。暂停后可在「查看已停用」中恢复。',
            '暂停',
          ))
        ) {
          if (data.permissions['annual.toggle'] === 'direct') await setActive(r, !r.active, el, false);
          else await commit({ ...r, active: !r.active }, r.active ? '已停用' : '已启用', false);
        }
        break;

      case 'restore':
        if (
          await yes(
            '恢复历史版本',
            '将 V' + el.dataset.i + ' 恢复为新版本，当前及历史版本都会保留。',
            '恢复为新版本',
          )
        )
          await send(
            '/' + r.id + '/restore',
            'POST',
            { expectedVersionNumber: r.ver, versionNumber: Number(el.dataset.i) },
            '已恢复历史版本',
            r.id,
          );
        break;
      case 'visit': {
        const item = r.links[+el.dataset.i];
        if (/^https?:\/\//i.test(item.url)) window.open(item.url, '_blank', 'noopener,noreferrer');
        break;
      }
      case 'cancel':
        await shut();
        break;
      case 'method':
        if (el.dataset.choice === d.choice) return;
        d.choice = el.dataset.choice;
        if (d.choice === 'no') {
          if (d.hold) {
            d.block = d.hold;
            delete d.hold;
          } else {
            picktime(d, -1);
            d.block.mode = '';
          }
          d.stage = 'time';
        } else {
          d.hold = d.block;
          delete d.block;
          d.stage = 'prod';
        }
        refresh();
        break;
      case 'unpick':
        d.r.products.splice(+el.dataset.i, 1);
        refresh();
        filterProducts();
        break;
      case 'nextInfo':
      case 'savebind': {
        const rr = d.r;
        if (a === 'nextInfo' && !rr.products.length) return say('请选择产品，或者切换到「不关联产品」。');
        if (rr.products.some((p) => p.specific && !p.classes.length))
          return say('请至少选择一个班别，或选整个产品。');
        if (a === 'nextInfo') {
          if (d.hold) {
            d.block = d.hold;
            delete d.hold;
            d.stage = 'time';
            if (!d.block.mode) d.block.mode = 'full';
          } else picktime(d, -1);
          refresh();
          break;
        }
        if (!rr.past && !rr.products.length && rr.name === d.oldName && rr.name)
          rr.name = rr.blocks.length ? month(rr.blocks[0].a) + ' 月硬推广' : '硬推广';
        if (
          !rr.past &&
          rr.products.length &&
          (!rr.name || rr.name === d.oldName || rr.name === '硬推广' || /^\d+ 月硬推广$/.test(rr.name))
        )
          rr.name = productTitle(rr);
        if (d.act === 'bind') {
          await commit(rr, rr.products.length ? '产品已关联' : '已取消关联');
        } else {
          d.stage = d.bindBack;
          refresh();
        }
        break;
      }
      case 'chooseProd':
        d.oldName = productTitle(d.r);
        d.bindBack = d.stage;
        d.stage = 'bind';
        refresh();
        break;
      case 'prevProd':
        d.hold = d.block;
        delete d.block;
        d.stage = 'prod';
        refresh();
        break;
      case 'nextPeriod':
        if (!d.r.type) return say('请选择内容。');
        d.stage = 'periods';
        refresh();
        break;
      case 'prevInfo':
        d.stage = 'info';
        refresh();
        break;
      case 'addblock':
      case 'editblock':
        showTimeWithin(idx);
        break;
      case 'backTime':
        d.stage = d.back;
        d.back = null;
        delete d.block;
        refresh();
        break;
      case 'removeblock':
        if (
          await yes(
            '移除时间段',
            '从本次编辑中移除「' + dateName(d.r.blocks[idx]) + '」，保存后生效。',
            '移除',
            true,
          )
        ) {
          d.r.blocks.splice(idx, 1);
          refresh();
        }
        break;
      case 'editsop':
        d.sopBack = d.stage;
        d.stage = 'sop';
        refresh();
        break;
      case 'newLink':
        d.r.links.push({ url: '' });
        refresh();
        all('[data-field=url]', main).at(-1)?.focus();
        break;
      case 'removeLink':
        d.r.links.splice(+el.dataset.i, 1);
        refresh();
        break;
      case 'saveSop':
        d.r.links = d.r.links.filter((t) => t.url.trim());
        if (d.r.links.some((t) => !/^https?:\/\//i.test(t.url) || !URL.canParse(t.url)))
          return say('请填写完整的 http 或 https 链接。');
        if (d.sopBack) {
          d.stage = d.sopBack;
          refresh();
        } else {
          await commit(d.r, '资料已保存');
        }
        break;
      case 'turnMonth':
        switchMonth(d.focusMonth + +v);
        break;
      case 'quick': {
        const [m, i] = v.split(':').map(Number);
        chooseDate(m, i);
        break;
      }
      case 'day':
        chooseDate(v);
        break;
      case 'clearDate':
        d.block.a = d.block.b = d.block.guess = d.block.stop = '';
        d.block.fromHalf = false;
        d.dateField = 'a';
        refresh();
        break;
      case 'saveTime':
        useTime(d);
        break;
      case 'save':
        saveRow(d);
        break;
    }
  }
  on(document, 'click', (e) => {
    if (saving) return;
    const el = labelOwners.get(e.target) || e.target.closest('[data-act]');
    if (
      el &&
      ([app, modal, panel, lens].some((host) => host.contains(el)) ||
        el.matches('[data-open-new],[data-edit-year],[data-copy-year]'))
    ) {
      e.preventDefault();
      act(el).catch((err) => {
        console.error(err);
        toast('操作未完成，请检查输入后重试。');
      });
      return;
    }
    const t = e.target.closest('[data-openrow]');
    if (t) inspect(t.dataset.openrow);
  });
  render();
  const undoStack = q('[data-annual-undo]');
  const order = initializeAnnualOrder(data.rows, year, data.orderFingerprints, {
    busy: () => saving || !!draft,
    remove: async (handle, keyboard, action) => {
      const row = rowBy(handle.dataset.id);
      if (!row || saving || draft) return;
      if (family(row).length > 1) return fly({ stage: 'chooseDates', r: row, action, keyboard });
      await applyRemoval(row, action, keyboard);
    },
  });
  function fullDates(b) {
    if(b.guess) return formatted(boundsOf(b),'full');
    return b.a === b.b ? longdate(b.a) : longdate(b.a) + ' — ' + longdate(b.b);
  }
  function allDates(row) {
    return row.blocks.map(fullDates).join('、') || row.raw.year + ' 年，暂未安排时间';
  }
  async function applyRemoval(row, action, keyboard) {
    if (!row || draft || saving || order.busy()) return;
    if (action === 'delete') {
      if (!data.canDelete) return;
      if (
        await yes(
          '删除「' + rowTitle(row) + '」？',
          allDates(row) + '。规划、SOP 链接、备注和版本记录将永久删除。已排的帖子和月会记录都会保留。',
          '永久删除',
          true,
        )
      )
        await send('/' + row.id, 'DELETE', { expectedVersionNumber: row.ver }, '已删除规划');
      return;
    }
    if (!row.active || data.permissions['annual.toggle'] !== 'direct') return;
    if (
      otherYears(row) &&
      !(await yes(
        '暂停「' + rowTitle(row) + '」？',
        allDates(row) + '。涉及这些日期的年表都会同步暂停，可以重新启用。',
        '暂停',
      ))
    )
      return;
    await setActive(row, false, gripFor(primary(row).id), keyboard);
  }
  const gripFor = (id) => q('.rvMatrix [data-order-handle][data-id="' + id + '"]');
  const focusAfterRemoval = (id) => (gripFor(id) || q('[data-act="inactive"]'))?.focus({ preventScroll: true });
  function offerUndo(row, keyboard) {
    const item = document.createElement('div');
    item.className = 'undo-alert';
    item.innerHTML =
      '<span>「' +
      esc(rLabel(row)) +
      '」已停用</span><button type="button" data-undo="' +
      row.id +
      '">撤销</button>';
    undoStack.append(item);
    const button = q('button', item);
    const timer = setTimeout(() => {
      if (document.activeElement === button) focusAfterRemoval(row.id);
      item.remove();
    }, 5000);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    button.onclick = async () => {
      if (saving || draft || order.busy()) return;
      if (await setActive(row, true, button, keyboard)) {
        clearTimeout(timer);
      }
    };
    if (keyboard) button.focus({ preventScroll: true });
  }
  async function setActive(row, active, button, keyboard) {
    if (signal.aborted || saving || draft || order.busy() || row.active === active) return false;
    const write = beginWrite(button, active ? '恢复' : '停用');
    saving = true;
    order.controls();
    try {
      const key = row.raw.sectionKey;
      const { result, pending } = await writePlan(
        '/' + row.id + '?boardYear=' + year,
        'PATCH',
        payload({ ...row, active }, true),
        { 'X-Annual-Order': data.orderFingerprints[key], 'X-Business-Feedback': 'local' },
      );
      if (signal.aborted) return false;
      if (pending) {
        toast('已提交审核，通过后生效。');
        return false;
      }
      row.active = row.raw.isActive = active;
      row.ver = row.raw.currentVersionNumber = result.version;
      if (result.fingerprint) data.orderFingerprints[key] = result.fingerprint;
      if (selected) hidePanel();
      render();
      if (active) {
        q('[data-undo="' + row.id + '"]', undoStack)?.parentElement.remove();
        toast('已恢复「' + rLabel(row) + '」');
      } else offerUndo(row, keyboard);
      return true;
    } catch (error) {
      if (!signal.aborted) toast(error instanceof TypeError ? '未收到保存结果，请刷新核对。' : error.message);
      return false;
    } finally {
      write.finish();
      saving = false;
      if (!signal.aborted) {
        order.controls();
        if (keyboard && (active || row.active)) focusAfterRemoval(row.id);
      }
    }
  }
  const initialId = new URL(location.href).searchParams.get('row');
  if(initialId?.startsWith('exam-')&&(byEvent(initialId.slice(5))||subjects[initialId.slice(5)]))inspector.open(initialId,null,false);
  else if (rowBy(initialId)) {
    if (!rowBy(initialId).active) {
      showOff = true;
      render();
    }
    inspect(initialId, -1, false);
  } else if (/^month-([0-9]|1[0-3])$/.test(initialId)) inspector.open(initialId, null, false);
  function syncDirty() {
    document.documentElement.dataset.unsaved = String(!!dirty()||eventDirty);
  }
  on(form, 'input', syncDirty);
  on(form, 'change', syncDirty);
  on(form, 'click', () => queueMicrotask(syncDirty));
  on(document, 'astro:before-swap', () => {
    controller.abort();
    clearTimeout(toastid);
    tip.remove();
    notice.remove();
    lens.remove();
    setBusinessScrollLock(lens, false);
  });
}
