import { linkFor, selectedBooks } from './batch.js';
export const course = (name, parts = {}, options = {}) => ({
  id: options.id || crypto.randomUUID(),
  cols: [name, ''],
  kind: '子课程',
  unit: '小时',
  count: true,
  offer: '包含在学费内',
  scope: 'all',
  picks: [],
  parts,
  note: '',
  ...options,
});
export const support = (name, parts = {}, options = {}) =>
  course(name, parts, {
    kind: '配套',
    unit: '次',
    count: false,
    offer: '赠送',
    ...options,
  });
export const taught = (r) => r.unit === '小时' && r.count;
export const applies = (r, s) => r.scope === 'all' || (r.scope === 'some' && r.picks.includes(s.id));
export function parse(q, unit = '小时', range = false) {
  const v = String(q ?? '').trim();
  if (!v) return null;
  if (unit === '次') return /^\d{1,5}$/.test(v) ? [Number(v), Number(v)] : false;
  const ns = v.split(/\s*[-–—至~]\s*/);
  if (ns.length > (range ? 2 : 1) || ns.some((n) => !/^\d{1,4}(?:\.\d{1,2})?$/.test(n))) return false;
  const a = Math.round(Number(ns[0]) * 100),
    b = Math.round(Number(ns.at(-1)) * 100);
  return a > b ? false : [a, b];
}
function total(items) {
  if (items.includes(false)) return false;
  if (items.includes(null) || !items.length) return null;
  return items.reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
}
export function text(n, unit = '小时') {
  if (!n) return '';
  const f = (x) => x / (unit === '次' ? 1 : 100);
  return f(n[0]) + (n[0] === n[1] ? '' : '–' + f(n[1])) + '';
}
export function display(n, unit = '小时') {
  return n === false ? '请核对' : !n ? '待补' : text(n, unit) + ' ' + unit;
}

// 单阶段旧课保留原来的归属和时长。只编辑其它项目时不改写旧课。
export function asItem(u) {
  if (u.kind) return u;
  const [name, hours] = u.cols;
  return course(name, u.stageId ? { [u.stageId]: hours } : {}, {
    id: u.id,
    scope: u.stageId ? 'some' : 'none',
    picks: u.stageId ? [u.stageId] : [],
    cols: [name, u.stageId ? '' : hours],
  });
}
export function snapshot(r, result) {
  return JSON.stringify([r.cols[0], r.unit, text(result, r.unit), r.note, r.offer, r.count]);
}
export function tally(body, run = '') {
  const steps = body.study.stages,
    flex = body.overview.mode !== '固定时长';
  const marks = body.courses.units.map((raw) => {
    const r = asItem(raw);
    const direct = !steps.length || r.scope === 'none';
    const skip = r.unit === '不计量';
    const inputs = steps.map((s) => (applies(r, s) ? parse(r.parts[s.id], r.unit, flex) : [0, 0]));
    const active = steps.filter((s, i) => applies(r, s) && (skip || inputs[i]?.[1] !== 0));
    const result = skip
      ? null
      : direct
        ? parse(r.cols[1], r.unit, flex)
        : !steps.some((s) => applies(r, s))
          ? null
          : total(inputs);
    const link = linkFor(body.courses, r.id, run);
    const target = link ? parse(link.hours, '小时', flex) : null;
    const conflict = !!link && (!target || !result || target[0] !== result[0] || target[1] !== result[1]);
    const books = [
      ...new Set(
        active.flatMap((s) =>
          body.overview.handouts?.some((h) => h.isGroup && s.books?.includes(h.id))
            ? selectedBooks(body.overview, s).map((h) => h.id)
            : s.books || [],
        ),
      ),
    ];
    return {
      raw,
      r,
      direct,
      skip,
      inputs,
      active,
      result,
      link,
      conflict,
      books,
    };
  });
  const hours = marks.filter((m) => taught(m.r));
  // 旧记录的所属阶段只表示资料关联。首次明确分配授课小时后，才用交叉表代替手填时长。
  const allocated = hours.filter((m) => !m.direct);
  const derive = !!steps.length && allocated.some((m) => m.raw.kind);
  const stages = steps.map((s, i) =>
    derive ? total(allocated.map((m) => m.inputs[i])) : parse(s.cols[1], '小时', flex),
  );
  const expected = parse(body.overview.fixed);
  const hSum = total(hours.map((m) => m.result)),
    sSum = total(stages);

  const errors = [],
    draftErrors = [];
  const diff = (num) =>
    !expected || !num || expected[0] === num[0]
      ? ''
      : (num[0] > expected[0] ? '多 ' : '少 ') + Math.abs(num[0] - expected[0]) / 100 + ' 小时';
  const problem = (value, unit, name) => {
    if (parse(value, unit, true) === false)
      draftErrors.push(
        name + (unit === '次' ? '请填整数次数。' : '请填小时数或从小到大的区间，例如 2 或 2–4。'),
      );
    else if (!flex && unit === '小时' && parse(value) === false) errors.push(name + '请填固定时长。');
  };
  if (!flex && !expected?.[0]) errors.push('请填写固定的预计总时长。');
  for (const m of marks) {
    const { r, skip, direct, result, inputs, link, conflict } = m;
    const name = '「' + (r.cols[0] || '未命名项目') + '」';
    if (!r.cols[0].trim()) draftErrors.push('请给新添加的项目命名。');
    if (skip) continue;
    if (direct) problem(r.cols[1], r.unit, name);
    else
      steps.forEach((s) => {
        if (applies(r, s)) problem(r.parts[s.id], r.unit, name + ' · ' + s.cols[0] + ' ');
      });
    if (conflict) errors.push(name + '的合班时长是 ' + (link.hours || '待补') + ' 小时，请核对本班的分配。');
    if (!flex && taught(r)) {
      if (derive && direct) errors.push(name + '请把课时分配到教学阶段。');
      else if (result === null || result?.[0] === 0)
        errors.push(
          name +
            (!direct && inputs.includes(null)
              ? steps[inputs.indexOf(null)].cols[0] + '未填时长。'
              : '未填时长。'),
        );
    }
  }
  const invalidStage = stages.findIndex((n) => !n?.[0]);
  const stageIssue =
    invalidStage < 0
      ? ''
      : '「' +
        steps[invalidStage].cols[0] +
        '」' +
        (stages[invalidStage] === false ? '请填固定时长' : '未填时长');
  const totals = [];
  function check(key, name, sum, issue) {
    if (flex) return;
    const value = display(sum);
    issue =
      issue || (!sum ? '时长待补' : !expected ? '请填写预计总时长' : diff(sum) ? '比总时长' + diff(sum) : '');
    totals.push({ key, name, value: sum ? value : '', issue });
    if (issue) {
      const message = name + (sum ? '合计 ' + value + '，' : '') + issue + '。';
      if (key === 'study' && !derive && stageIssue) errors.unshift(message);
      else errors.push(message);
    }
  }
  if (steps.length) check('study', '教学阶段', sSum, stageIssue);
  if (hours.length) check('courses', '授课', hSum, '');
  return {
    steps,
    marks,
    derive,
    stages,
    hSum,
    hours,
    flex,
    expected,
    errors,
    draftErrors,
    totals,
  };
}

// 保存阶段删除后的对应关系。其余列按阶段 ID 保留，移除最后一个关联时保留该项目总量。
export function pruneStages(u, ids) {
  if (!u.kind) {
    if (u.stageId && !ids.has(u.stageId)) u.stageId = '';
    return;
  }
  if (u.scope === 'none') return;
  const picks = u.picks.filter((id) => ids.has(id));
  if (!ids.size || (u.scope === 'some' && !picks.length)) {
    const amounts = Object.values(u.parts).map((v) => parse(v, u.unit, true));
    u.cols[1] = text(total(amounts), u.unit);
    u.scope = 'none';
    u.picks = [];
    u.parts = {};
  } else {
    u.picks = picks;
    for (const id of Object.keys(u.parts)) if (!ids.has(id)) delete u.parts[id];
  }
}

export const optionalService = (u) => u.kind === '配套' && !u.count && u.offer !== '额外付费';

// 只取已购阶段的分配量。次、小时分别相加，未分阶段的整课服务只出现一次。
export function planContents(table, plan, overview) {
  const { steps, marks, stages } = table;
  const chosen = (s) => !plan || plan.stages.includes(s.id);
  const included = steps.filter(chosen);
  const hours = steps.length
    ? total(stages.filter((_, i) => chosen(steps[i])))
    : (table.hSum ??
      (overview.mode === '区间' ? parse(overview.min + '–' + overview.max, '小时', true) : table.expected));
  const courses = [],
    services = [],
    excluded = [];
  for (const { r, active, result, inputs, skip, direct } of marks) {
    const applicable = direct || active.some(chosen);
    const offered = r.offer !== '额外付费';
    const selected = applicable && offered && !plan?.omit.includes(r.id);
    const quantity = direct || !applicable ? result : total(inputs.filter((_, i) => chosen(steps[i])));
    const label =
      r.cols[0] +
      (skip ? '' : ' ' + display(quantity, r.unit)) +
      (r.offer === '赠送'
        ? '（赠送）'
        : !offered
          ? '（额外付费）'
          : skip && !direct && r.scope === 'all' && included.length < steps.length && applicable
            ? '（已购阶段）'
            : '');
    if (!selected) excluded.push(label);
    if (taught(r)) {
      if (selected) courses.push(label);
    } else if (applicable && offered) services.push({ id: r.id, label, selected });
  }
  return { included, hours, courses, services, excluded };
}

export function validateItems(body, run) {
  const table = tally(body, run),
    stages = new Set(table.steps.map((s) => s.id));
  if (table.draftErrors.length) throw Error(table.draftErrors[0]);
  const refs = new Set();
  for (const { raw, r, link, direct, skip } of table.marks) {
    if (!raw.kind) continue;
    if (
      (r.kind === '子课程' && !taught(r)) ||
      (r.count && r.unit !== '小时') ||
      (link && r.kind !== '子课程')
    )
      throw Error('只有按小时授课的项目可以计入课时，合班请选择子课程。');
    if (
      (r.scope !== 'none' && !stages.size) ||
      (r.scope === 'some' && !r.picks.length) ||
      (r.scope === 'none' && r.picks.length) ||
      r.picks.some((id) => !stages.has(id)) ||
      Object.keys(r.parts).some((id) => skip || !stages.has(id) || !applies(r, { id })) ||
      ((!direct || skip) && raw.cols[1])
    )
      throw Error('请检查「' + r.cols[0] + '」的阶段和数量。');
    if (r.src) {
      const key = [r.src.pid, r.src.run, r.src.id].join('/');
      if (refs.has(key) || r.kind !== '配套') throw Error('请核对重复引用的项目。');
      refs.add(key);
    }
  }
}

export function sourceItems(body, source) {
  return tally(body, source.run)
    .marks.filter((m) => !m.r.src)
    .map(({ r, result }) => ({
      name: r.cols[0],
      unit: r.unit,
      quantity: text(result, r.unit),
      note: r.note,
      count: r.count,
      offer: r.offer,
      src: { ...source, id: r.id, snapshot: snapshot(r, result) },
    }));
}
