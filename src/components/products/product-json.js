import { absent, fieldsBySection, payLabels, tiers, uid, eq } from './model.js';
import { effective, edited, runCode, selectedBooks } from './batch.js';
import { tally, applies, course, support, text, parse } from './composition.js';
import { validateBody, hourParts } from './validate.js';

// 只逐项选取可交给老师的内容。草稿凭据、内部报酬、历史和引用快照不能放入交换文件。
const plain = {
  产品定位: 'fit',
  授课与服务: 'service',
  售后与服务边界: 'policy',
  资料使用范围: 'usage',
};
const priceKeys = payLabels.slice(0, 3);
const scopeNames = { none: '不分阶段', some: '指定阶段', all: '全部阶段' };
const topKeys = [
  ...Object.keys(plain),
  '课程概览',
  '教学阶段',
  '产品组成',
  '无子课程或配套项目',
  '师资与定价',
  '题库说明',
];
const title = (r) => r.cols[0];
const tag = (r, k) => ({ 标识: r.id, [k]: title(r) });
const filled = (o) => (typeof o === 'string' ? !!o.trim() : Array.isArray(o) ? o.some(filled) : !!o);
const fields = (group, data, show) =>
  Object.fromEntries(fieldsBySection[group].map(([k, label]) => [label, show(data[k])]));
function hasBody(v) {
  const { overview: o, study: s, price: p, bank: b } = v;
  return filled([
    o.schedule,
    o.mode === '区间' ? [o.min, o.max] : o.fixed,
    o.handouts.length,
    s.preclass,
    s.stages.length,
    v.courses.units.length,
    p.unit,
    p.cycle,
    p.bill,
    p.perPerson,
    p.rows.map((row) => row.slice(0, 3)),
    b.categories,
    b.sets.length,
    b.coverage,
    b.selection,
    ...Object.values(plain).flatMap((k) => Object.values(v[k])),
  ]);
}
function ref(row, rows) {
  return rows.filter((r) => title(r) === title(row)).length === 1
    ? title(row)
    : { 标识: row.id, 名称: title(row) };
}
export function projectBody(v, table = tally(v), legacy = false) {
  const { overview: o, study: s, price: p, bank: b } = v;
  const blank = hasBody(v) ? '待补' : '';
  const show = (x) => (absent(x) ? blank : x);
  const quote = (row) => Object.fromEntries(priceKeys.map((k, i) => [k, show(row[i])]));
  const hours = o.mode === '区间' ? (o.min && o.max ? o.min + '–' + o.max : '') : o.fixed;
  const types = o.handouts.filter((h) => h.isGroup),
    items = o.handouts.filter((h) => !h.isGroup);
  const stages = s.stages.map((r, i) => {
    const selected = (h) => r.books?.includes(h.id);
    return {
      ...tag(r, '阶段名称'),
      ...(table.derive
        ? { '授课合计（自动）': legacy ? show(text(table.stages[i])) : text(table.stages[i]) }
        : { 预计时长: show(r.cols[1]) }),
      教学安排: show(r.cols[2]),
      使用材料: absent(r.cols[3]) ? '' : r.cols[3],
      阶段交付: show(r.cols[4]),
      关联类型: types.filter(selected).map((h) => ref(h, types)),
      关联资料: items.filter(selected).map((h) => ref(h, items)),
    };
  });
  const units = table.marks.map(({ r, skip, direct, link, result }) => ({
    ...tag(r, '项目名称'),
    种类: r.kind,
    单位: r.unit,
    提供方式: r.offer,
    计入课时: r.count,
    安排: scopeNames[r.scope],
    ...(direct
      ? skip
        ? {}
        : { 数量: show(r.cols[1]) }
      : {
          阶段分配: table.steps
            .filter((s) => applies(r, s))
            .map((s) => ({
              阶段: ref(s, table.steps),
              ...(skip ? {} : { 数量: show(r.parts[s.id]) }),
            })),
          ...(!skip ? { '合计（自动）': legacy ? show(text(result, r.unit)) : text(result, r.unit) } : {}),
        }),
    ...(link ? { 合班: v.runs.filter((t) => link.ids.includes(t.id)).map(runCode) } : {}),
    ...(r.src ? { 引用来源: r.src.title } : {}),
    备注: r.note,
  }));
  return {
    产品定位: fields('fit', v.fit, show),
    课程概览: { 预计总时长: show(hours), 排课原则: show(o.schedule) },
    教学阶段: {
      课前安排: s.preclass ? fields('study', s, (x) => x) : {},
      正课阶段: legacy && !stages.length && blank ? blank : stages,
      ...(s.unsegmented && { 不分阶段教学: true }),
    },
    产品组成: units,
    ...(v.courses.noItems && { 无子课程或配套项目: true }),
    师资与定价: {
      ...fields('price', p, show),
      ...(p.unit === '按人'
        ? {
            学生报价: quote(p.perPerson),
            ...(p.plans?.length && {
              购买方案: p.plans.map((plan) => ({
                ...tag(plan, '方案名称'),
                教学阶段: s.stages.filter((r) => plan.stages.includes(r.id)).map((r) => ref(r, s.stages)),
                不含配套: v.courses.units
                  .filter((r) => plan.omit.includes(r.id))
                  .map((r) => ref(r, v.courses.units)),
                ...quote(plan.quote),
              })),
            }),
          }
        : p.unit
          ? {
              教师档位: Object.fromEntries(tiers.map((t, i) => [t, quote(p.rows[i])])),
            }
          : {}),
    },
    授课与服务: fields('service', v.service, show),
    售后与服务边界: fields('policy', v.policy, show),
    题库说明: {
      ...fields('bank', b, show),
      题量列: b.categories,
      题量统计: b.sets.map((r) => ({
        ...tag(r, '用途'),
        来源及年份: legacy ? r.cols[1] : show(r.cols[1]),
        题数: Object.fromEntries(b.categories.map((name, i) => [name, show(r.cols[i + 2])])),
      })),
    },
    资料使用范围: fields('usage', v.usage, show),
  };
}
export function projectMaterials(rows) {
  return rows
    .filter((h) => h.isGroup)
    .map((h) => ({
      ...tag(h, '类型'),
      资料: rows.filter((r) => !r.isGroup && r.cols[1] === h.id).map((r) => tag(r, '名称')),
    }));
}
function projection(doc, { year, admins = [] }, legacy = false) {
  const project = (body, run) => projectBody(body, tally(body, run?.id), legacy);
  const i = doc.info,
    rows = doc.overview.handouts;
  const runs = doc.runs.map((r) => ({
    班别代码: runCode(r),
    班别名称: r.name,
    编号: i.stem + '-' + runCode(r) + '-' + year,
    ...project(effective(doc, r.id), r),
  }));
  const resources = projectMaterials(rows);
  return {
    产品编号: i.stem + '-' + year,
    年度: year,
    产品名称: i.series + ' ' + i.format,
    产品档案: {
      学科: '数学',
      课程系列: i.series,
      班型: i.format,
      别名: i.alias,
      负责人: i.owners.map((id) => admins.find((a) => a.id === id)?.name || '原负责人'),
    },
    课件资料: resources.length
      ? resources
      : (doc.runs.length ? doc.runs.some((r) => hasBody(effective(doc, r.id))) : hasBody(doc))
        ? '待补'
        : [],
    ...(runs.length ? { 班别: runs } : project(doc)),
  };
}
// 校对码仅用于提示旧副本。写入仍由服务器核对版本和草稿令牌。
function stamp(value) {
  // 旧版把空的材料说明写成「待补」。保持已复制文件的校对码有效。
  const json = JSON.stringify(value, (key, v) => (key === '使用材料' && v === '' ? '待补' : v));
  let hash = 0;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}
export function exportProduct(doc, ctx) {
  const out = projection(doc, ctx);
  return structuredClone({ ...out, 校对码: stamp(out) });
}

const privateKey = (key) => /到手|教师报酬|教师课酬/.test(key);
function checkKeys(o, allowed, label) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw Error(label + '请用一组带字段名的内容填写。');
  for (const key of Object.keys(o))
    if (!allowed.includes(key) && !privateKey(key))
      throw Error(label + '里没有「' + key + '」。请沿用复制时的字段名。');
}
function list(value, label) {
  if (absent(value)) return [];
  if (!Array.isArray(value)) throw Error('「' + label + '」请用方括号列出各项。');
  return value.filter((x) => !absent(x));
}
function scalar(value, label) {
  if (absent(value)) return '';
  if (!['string', 'number'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)))
    throw Error('请检查「' + label + '」的填写格式。');
  const s = String(value).trim();
  if (s.length > 30000) throw Error(label + '的内容过长。');
  return s;
}
function one(value, options, label) {
  if (!options.includes(value)) throw Error(label + '请选择' + options.join('、') + '。');
  return value;
}
function same(value, expected, label) {
  if (
    !absent(value) &&
    !(Array.isArray(value) && !value.length) &&
    !eq(value, expected) &&
    !(typeof expected === 'number' && String(expected) === value)
  )
    throw Error(label + '与当前产品不一致，请检查产品和班别。此项请在网站修改。');
}
function writeFields(patch, v, key, extra = []) {
  const rows = fieldsBySection[key];
  checkKeys(patch, [...rows.map((r) => r[1]), ...extra], key === 'price' ? '师资与定价' : '填写内容');
  for (const [k, label, , , choices] of rows)
    if (!absent(patch[label]) && patch[label] !== v[k])
      v[k] = Array.isArray(choices) ? one(patch[label], choices, label) : scalar(patch[label], label);
}
function find(rows, id, name, label) {
  const choices = rows.filter((r) => (id ? r.id === id : title(r).trim() === name));
  if (choices.length > 1) throw Error(label + '「' + name + '」重名，请带上复制时的标识。');
  if (!choices.length && id) throw Error(label + '的标识已失效，请重新复制。');
  return choices[0];
}
function resolve(rows, value, label) {
  if (typeof value !== 'string') checkKeys(value, ['标识', '名称'], label);
  const name = scalar(typeof value === 'string' ? value : value.名称, label);
  const row = find(rows, scalar(value.标识, '标识'), name, label);
  if (!row) throw Error('找不到' + label + '「' + name + '」。请先添加，或核对名称。');
  if (value.标识 && name && title(row) !== name) throw Error(label + '的名称和标识不匹配。');
  return row;
}
function upsert(rows, patch, key, create, seen) {
  const name = scalar(patch[key], key);
  let row = find(rows, scalar(patch.标识, '标识'), name, key);
  if (!row) {
    if (!name) throw Error('请填写' + key + '。');
    row = create({ id: uid(), cols: [name] });
  }
  if (seen.has(row.id)) throw Error('「' + title(row) + '」重复出现，请合并成一项。');
  seen.add(row.id);
  if (name && name !== title(row)) {
    if (rows.some((r) => title(r) === name)) throw Error('「' + name + '」已存在，请核对名称。');
    row.cols[0] = name;
  }
  return row;
}
function add(rows, row) {
  rows.push(row);
  return row;
}
function resources(rows, data) {
  const seen = new Set();
  for (const g of list(data, '课件资料')) {
    checkKeys(g, ['类型', '标识', '资料'], '课件资料');
    const group = upsert(
      rows.filter((r) => r.isGroup),
      g,
      '类型',
      (r) => add(rows, { ...r, isGroup: true, cols: [...r.cols, ''] }),
      seen,
    );
    for (const item of list(g.资料, '资料')) {
      const p = typeof item === 'string' ? { 名称: item } : item;
      checkKeys(p, ['名称', '标识'], '资料');
      upsert(
        rows.filter((r) => !r.isGroup && r.cols[1] === group.id),
        p,
        '名称',
        (r) => add(rows, { ...r, cols: [...r.cols, group.id] }),
        seen,
      );
    }
  }
}
function patchBank(b, data) {
  writeFields(data, b, 'bank', ['题量列', '题量统计']);
  function column(name) {
    if (!name) throw Error('请填写题量列名。');
    if (!b.categories.includes(name)) {
      b.categories.push(name);
      for (const row of b.sets) row.cols.push('');
    }
    return b.categories.indexOf(name) + 2;
  }
  for (const c of list(data.题量列, '题量列')) column(scalar(c, '列名'));
  const seen = new Set();
  for (const p of list(data.题量统计, '题量统计')) {
    checkKeys(p, ['用途', '标识', '来源及年份', '题数'], '题量统计');
    const row = upsert(
      b.sets,
      p,
      '用途',
      (r) =>
        add(b.sets, {
          ...r,
          cols: [...r.cols, '', ...b.categories.map(() => '')],
        }),
      seen,
    );
    if (!absent(p.来源及年份)) row.cols[1] = scalar(p.来源及年份, '来源及年份');
    if (!absent(p.题数)) {
      checkKeys(p.题数, Object.keys(p.题数), '题数');
      for (const [k, v] of Object.entries(p.题数)) if (!absent(v)) row.cols[column(k.trim())] = scalar(v, k);
    }
  }
}
function patchPrice(v, data) {
  const p = v.price;
  const old = p.unit,
    cycle = p.cycle,
    bill = p.bill;
  writeFields(data, p, 'price', ['学生报价', '教师档位', '购买方案']);
  if (bill && bill === p.bill && (cycle !== p.cycle || old !== p.unit))
    throw Error('收费方式变了，请一起提供新的收费规则，或在网站修改。');
  if (
    old &&
    p.unit !== old &&
    (p.plans?.length || p.perPerson.some(Boolean) || p.rows.some((row) => row.slice(0, 3).some(Boolean)))
  )
    throw Error('切换缴费模式会替换已有报价，请先在网站确认。');
  function prices(values, row) {
    checkKeys(values, priceKeys, '学生报价');
    priceKeys.forEach((k, i) => {
      if (!absent(values[k])) row[i] = scalar(values[k], k);
    });
  }
  if (!absent(data.学生报价)) {
    one(p.unit, ['按人'], '缴费模式');
    prices(data.学生报价, p.perPerson);
  }
  const seen = new Set();
  for (const entry of list(data.购买方案, '购买方案')) {
    one(p.unit, ['按人'], '缴费模式');
    checkKeys(entry, ['标识', '方案名称', '教学阶段', '不含配套', ...priceKeys], '购买方案');
    p.plans ??= [];
    const plan = upsert(
      p.plans,
      entry,
      '方案名称',
      (row) => add(p.plans, { ...row, stages: [], omit: [], quote: ['', '', ''] }),
      seen,
    );
    for (const [i, key] of priceKeys.entries())
      if (!absent(entry[key])) plan.quote[i] = scalar(entry[key], key);
    // 同其他列表，只合并明确给出的新选择，不用空数组或省略项删除原来的关联。
    for (const [key, choices, ids] of [
      ['教学阶段', v.study.stages, plan.stages],
      ['不含配套', v.courses.units, plan.omit],
    ]) {
      const refs = list(entry[key], key).map((value) => resolve(choices, value, key).id);
      if (new Set(refs).size !== refs.length) throw Error('购买方案中有重复的' + key + '。');
      if (refs.length) {
        if (ids.some((id) => !refs.includes(id)))
          throw Error('请在网站中修改购买方案的' + key + '，避免移除已有选择。');
        for (const id of refs) if (!ids.includes(id)) ids.push(id);
      }
    }
  }
  if (!absent(data.教师档位)) {
    checkKeys(data.教师档位, tiers, '教师档位');
    for (const [i, t] of tiers.entries())
      if (!absent(data.教师档位[t])) {
        if (!p.unit || p.unit === '按人') throw Error('分档报价请先选择按小时或按人按小时。');
        prices(data.教师档位[t], p.rows[i]);
      }
  }
}
function patchStudy(v, data) {
  const s = v.study;
  checkKeys(data, ['课前安排', '正课阶段', '不分阶段教学'], '教学阶段');
  if (!absent(data.课前安排)) {
    writeFields(data.课前安排, s, 'study');
    if (s.test || s.trial) s.preclass = true;
  }
  const seen = new Set(),
    hours = [];
  for (const p of list(data.正课阶段, '正课阶段')) {
    checkKeys(
      p,
      [
        '阶段名称',
        '标识',
        '教学安排',
        '使用材料',
        '阶段交付',
        '预计时长',
        '授课合计（自动）',
        '关联类型',
        '关联资料',
      ],
      '正课阶段',
    );
    const row = upsert(
      s.stages,
      p,
      '阶段名称',
      (r) => add(s.stages, { ...r, cols: [...r.cols, '', '', '', ''] }),
      seen,
    );
    if (!absent(p.预计时长)) hours.push([row, scalar(p.预计时长, '预计时长')]);
    for (const [j, k] of ['教学安排', '使用材料', '阶段交付'].entries())
      if (!absent(p[k]) && p[k] !== row.cols[2 + j]) row.cols[2 + j] = scalar(p[k], k);
    for (const k of ['关联类型', '关联资料']) {
      const rows = v.overview.handouts.filter((h) => !!h.isGroup === (k === '关联类型'));
      for (const entry of list(p[k], k)) {
        const { id } = resolve(rows, entry, k);
        if (!row.books?.includes(id)) (row.books ??= []).push(id);
      }
    }
  }
  return hours;
}
function patchUnits(v, data, run) {
  const seen = new Set();
  for (const p of list(data, '产品组成')) {
    checkKeys(
      p,
      [
        '标识',
        '项目名称',
        '种类',
        '单位',
        '提供方式',
        '计入课时',
        '安排',
        '阶段分配',
        '合计（自动）',
        '数量',
        '合班',
        '备注',
        '引用来源',
      ],
      '产品组成',
    );
    const units = v.courses.units;
    const raw = upsert(
      units,
      p,
      '项目名称',
      (r) => {
        const make = one(p.种类, ['子课程', '配套'], '种类') === '配套' ? support : course;
        return add(units, make(title(r), {}, { id: r.id, scope: 'none' }));
      },
      seen,
    );
    const m = tally(v, run?.id).marks.find((m) => m.raw === raw);
    const r = structuredClone(m.r);
    same(p.种类, r.kind, '项目种类');
    same(p.引用来源, r.src?.title, '引用来源');
    same(p.合班, m.link ? v.runs.filter((t) => m.link.ids.includes(t.id)).map(runCode) : [], '合班安排');
    if (!absent(p.单位)) {
      if (p.单位 !== r.unit && (r.cols[1] || Object.values(r.parts).some(Boolean)))
        throw Error('更换单位会影响已有数量，请在网站修改。');
      r.unit = one(p.单位, ['小时', '次', '不计量'], '单位');
    }
    if (!absent(p.提供方式)) r.offer = one(p.提供方式, ['包含在学费内', '赠送', '额外付费'], '提供方式');
    if (!absent(p.计入课时)) r.count = one(p.计入课时, [true, false], '计入课时');
    if (!absent(p.备注) && p.备注 !== r.note) r.note = scalar(p.备注, '备注');
    const entries = list(p.阶段分配, '阶段分配');
    if (!absent(p.安排)) {
      const scope = Object.keys(scopeNames).find((k) => scopeNames[k] === p.安排);
      if (!scope) throw Error('安排请写全部阶段、指定阶段或不分阶段。');
      if (scope !== r.scope && (r.cols[1] || Object.keys(r.parts).length || r.picks.length))
        throw Error('改动阶段安排会影响原来的分配，请在网站调整。');
      r.scope = scope;
    } else if (entries.length && r.scope === 'none' && !r.cols[1]) r.scope = 'some';
    if ((entries.length && r.scope === 'none') || (!absent(p.数量) && r.scope !== 'none'))
      throw Error('请按阶段填数量，或选不分阶段填总数。');
    const stageIds = new Set();
    for (const part of entries) {
      checkKeys(part, ['阶段', '数量'], '阶段分配');
      const { id } = resolve(v.study.stages, part.阶段, '阶段');
      if (stageIds.has(id)) throw Error('同一项目下每个阶段只填一次。');
      stageIds.add(id);
      if (r.scope === 'some' && !r.picks.includes(id)) r.picks.push(id);
      if (!absent(part.数量)) r.parts[id] = scalar(part.数量, '数量');
    }
    if (!absent(p.数量) && r.unit === '不计量') throw Error('不计量的项目不用填写数量。');
    if (!absent(p.数量)) {
      if (m.link) same(String(p.数量), r.cols[1], '合班时长');
      r.cols[1] = scalar(p.数量, '数量');
    }
    if (!eq(r, m.r)) units[units.indexOf(raw)] = r;
  }
}
function patchBody(doc, patch, run, original) {
  // 老师可能交回整份文件。沿用原关联时跳过未改的板块，避免课件或阶段改名后按旧名称再次查找。
  const p = Object.fromEntries(Object.entries(patch).filter(([key, value]) => !eq(value, original[key])));
  checkKeys(p, [...topKeys, '班别名称', '班别代码', '编号'], '课程内容');
  const v = structuredClone(effective(doc, run?.id));
  const touched = new Set();
  for (const [label, k] of Object.entries(plain))
    if (!absent(p[label])) {
      writeFields(p[label], v[k], k);
      touched.add(k);
    }
  const o = p.课程概览;
  if (!absent(o)) {
    checkKeys(o, ['预计总时长', '排课原则'], '课程概览');
    if (!absent(o.排课原则) && o.排课原则 !== v.overview.schedule)
      v.overview.schedule = scalar(o.排课原则, '排课原则');
    if (!absent(o.预计总时长)) {
      const parts = hourParts(scalar(o.预计总时长, '预计总时长'));
      if (parts.length > 2 || parts.some((t) => !t))
        throw Error('预计总时长请填一个数或完整区间，例如 20–60。');
      if (parts.length === 2)
        Object.assign(v.overview, {
          mode: '区间',
          min: parts[0],
          max: parts[1],
        });
      else Object.assign(v.overview, { mode: '固定时长', fixed: parts[0] });
    }
    touched.add('overview');
  }
  const hours = absent(p.教学阶段) ? [] : patchStudy(v, p.教学阶段);
  if (!absent(p.教学阶段)) touched.add('study');
  if (!absent(p.产品组成)) {
    patchUnits(v, p.产品组成, run);
    touched.add('courses');
  }
  // 缺省、空数组和占位符都不表示用户已确认没有。明确的否定也不能删除已有记录。
  function choice(answer, group, key, entries, label) {
    if (absent(answer)) return;
    if (typeof answer !== 'boolean') throw Error(label + '请填 true 或 false。');
    if (answer && entries.length) throw Error('已有记录，不能同时选择「' + label + '」。');
    v[group][key] = answer;
    touched.add(group);
  }
  choice(p.教学阶段?.不分阶段教学, 'study', 'unsegmented', v.study.stages, '不分阶段教学');
  choice(p.无子课程或配套项目, 'courses', 'noItems', v.courses.units, '无子课程或配套项目');
  const table = tally(v, run?.id);
  for (const [row, h] of hours) {
    if (table.derive) {
      if (!eq(parse(h, '小时', true), table.stages[v.study.stages.indexOf(row)]))
        throw Error(title(row) + '的课时来自产品组成，请在「阶段分配」中填写。');
    } else row.cols[1] = h;
  }
  if (!absent(p.师资与定价)) {
    patchPrice(v, p.师资与定价);
    touched.add('price');
  }
  if (!absent(p.题库说明)) {
    patchBank(v.bank, p.题库说明);
    touched.add('bank');
  }
  for (const k of touched) doc[k] = edited(doc, k, run?.id, v[k]);
}
function describe(v) {
  if (absent(v)) return '待补';
  if (Array.isArray(v)) return v.map(describe).join('、') || '无';
  if (typeof v === 'object')
    return (
      v.名称 ||
      Object.entries(v)
        .filter(([k, val]) => k !== '标识' && !absent(val))
        .map(([k, val]) => k + ' ' + describe(val))
        .join('，')
    );
  return typeof v === 'boolean' ? (v ? '是' : '否') : String(v);
}
// 导出的数组只追加，旧行顺序不变。比较两次可见结果，避免把缺省值或金额占比当成改动。
function differences(before, after, path = [], out = []) {
  if (
    eq(before, after) ||
    (absent(before) && absent(after)) ||
    (Array.isArray(before) && !before.length && absent(after))
  )
    return out;
  if (Array.isArray(after) && after.some((v) => v && typeof v === 'object' && !v.名称)) {
    after.forEach((v, i) => {
      const name =
        v.班别名称 || v.方案名称 || v.阶段名称 || v.项目名称 || v.类型 || v.用途 || describe(v.阶段);
      differences(Array.isArray(before) ? before[i] : undefined, v, [...path, name], out);
    });
  } else if (
    (after && typeof after === 'object' && !Array.isArray(after) && !after.标识) ||
    (after?.标识 && !after.名称)
  ) {
    for (const [k, v] of Object.entries(after))
      if (k !== '标识') {
        if (k === '类型' && !before && after.资料?.length) continue;
        // 保留 JSON 原字段名，预览直接从「教学阶段」进入具体轮次。
        differences(before?.[k], v, k === '正课阶段' ? path : [...path, k], out);
      }
  } else if (
    describe(before) !== describe(after) &&
    !(Array.isArray(after) && !after.length && absent(before))
  ) {
    out.push({
      field: path
        .filter((k, i) => !(k === '资料' && path[0] === '课件资料' && i === path.length - 1))
        .join(' / '),
      before: describe(before),
      after: describe(after),
      added: absent(before) || (Array.isArray(before) && !before.length),
    });
  }
  return out;
}
function impacts(before, doc) {
  const changes = [];
  for (const run of doc.runs.length ? doc.runs : [null]) {
    const old = effective(before, run?.id),
      next = effective(doc, run?.id);
    for (const s of next.study.stages) {
      const previous = old.study.stages.find((r) => r.id === s.id);
      const existing = previous ? selectedBooks(old.overview, previous) : [];
      const added = selectedBooks(next.overview, s).filter(
        (h) => !existing.some((o) => o.id === h.id && eq(o.cols, h.cols)),
      );
      if (added.length)
        changes.push((run ? run.name + ' · ' : '') + title(s) + ' 将使用 ' + added.map(title).join('、'));
    }
  }
  return changes;
}
export function importProduct(base, p, ctx) {
  const before = projection(base, ctx),
    doc = structuredClone(base);
  const common = ['产品编号', '产品名称', '年度', '产品档案', '校对码', '课件资料'];
  checkKeys(p, [...common, ...(doc.runs.length ? ['班别'] : topKeys)], '产品 JSON');
  for (const k of ['产品编号', '产品名称', '年度']) same(p[k], before[k], k);
  if (!absent(p.产品档案)) {
    checkKeys(p.产品档案, Object.keys(before.产品档案), '产品档案');
    for (const [k, v] of Object.entries(p.产品档案)) {
      if (privateKey(k)) continue;
      if (k === '别名') {
        if (!absent(v) && v !== doc.info.alias) doc.info.alias = scalar(v, k);
        if (doc.info.alias.length > 150) throw Error('别名最多 150 个字。');
      } else same(v, before.产品档案[k], k);
    }
  }
  if (!eq(p.课件资料, before.课件资料)) resources(doc.overview.handouts, p.课件资料);
  if (doc.runs.length) {
    const seen = new Set();
    for (const entry of list(p.班别, '班别')) {
      const i = doc.runs.findIndex((r) => runCode(r) === entry.班别代码);
      if (i < 0 || seen.has(i)) throw Error('请填写当前产品的班别代码，每个班别只列一次。');
      seen.add(i);
      same(entry.班别名称, before.班别[i].班别名称, '班别名称');
      same(entry.编号, before.班别[i].编号, '班别编号');
      patchBody(doc, entry, doc.runs[i], before.班别[i]);
    }
  } else patchBody(doc, Object.fromEntries(topKeys.map((k) => [k, p[k]])), null, before);
  validateBody(doc);
  const after = projection(doc, ctx);
  const changes = differences(before, after);
  // 旧副本把空的阶段写成「待补」，题目来源留空。仍按当前文档核对，不放过过期内容。
  if (
    changes.length &&
    !absent(p.校对码) &&
    p.校对码 !== stamp(before) &&
    p.校对码 !== stamp(projection(base, ctx, true))
  )
    throw Error('复制后产品内容已变化。请重新复制最新版，让 AI 只合入这次确认的改动。');
  return {
    doc,
    changes,
    impacts: impacts(base, doc),
    warnings: (doc.runs.length ? doc.runs : [null]).flatMap((run) =>
      tally(effective(doc, run?.id), run?.id).errors.map((msg) => (run ? run.name + ' · ' : '') + msg),
    ),
  };
}
