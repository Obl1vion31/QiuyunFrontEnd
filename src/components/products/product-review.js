import { absent, fieldsBySection, groups, payLabels, stageLabels, tiers } from './model.js';
import { effective } from './batch.js';
import { tally } from './composition.js';
import { projectBody, projectMaterials } from './product-json.js';

export const uncertain = (value) =>
  typeof value === 'string' && /待确认|未确认|没确定|未确定|待定|待补|代补/.test(value);

// 页面和老师清单都从同一份对外字段判断。管理员专属字段只在 documentNeeds 中追加。
export function publicNeeds(body, materials) {
  const rows = [];
  function check(g, k, label, value, focus, shared = false) {
    const ask = !absent(value);
    if (ask && !uncertain(value)) return;
    rows.push({ g, k, label, focus, shared, ask, detail: ask ? value : '' });
  }
  function fields(g) {
    for (const [k, label] of fieldsBySection[g]) check(g, k, label, body[groups[g]][label]);
  }
  fields('fit');
  check('overview', 'duration', '预计总时长', body.课程概览.预计总时长);
  check('overview', 'schedule', '排课原则', body.课程概览.排课原则);
  if (!Array.isArray(materials) || !materials.length) {
    check('overview', 'catalogue', '课件资料', null, '添加资料类型', true);
  } else {
    materials.forEach(({ 类型, 资料 }, i) => {
      const name = 类型 || '第 ' + (i + 1) + ' 类';
      check(
        'overview',
        'catalogue',
        '第 ' + (i + 1) + ' 类 · 类型名称',
        类型,
        '类型' + (i + 1) + '名称',
        true,
      );
      if (!资料.length && !absent(类型))
        check('overview', 'catalogue', name + ' · 资料名称', null, name + '添加资料', true);
      资料.forEach(({ 名称 }, j) =>
        check(
          'overview',
          'catalogue',
          name + ' · 第 ' + (j + 1) + ' 份资料名称',
          名称,
          (类型 || '新类型') + '资料' + (j + 1) + '名称',
          true,
        ),
      );
    });
  }

  const study = body.教学阶段;
  const stages = Array.isArray(study.正课阶段) ? study.正课阶段 : [];
  if (!stages.length && !study.不分阶段教学)
    rows.push({ g: 'study', k: 'study', ask: true, label: '是否分阶段教学', focus: '添加教学阶段' });
  stages.forEach((stage, i) => {
    const prefix = '第 ' + (i + 1) + ' 阶段' + (stage.阶段名称 ? '「' + stage.阶段名称 + '」' : '');
    for (const j of [0, 1, 2, 4]) {
      const key = stageLabels[j];
      if (j === 1 && !Object.hasOwn(stage, key)) continue;
      check('study', 'hrs-' + stage.标识, prefix + ' · ' + key, stage[key], '阶段' + (i + 1) + key);
    }
  });
  if (!body.产品组成.length && !body.无子课程或配套项目)
    rows.push({
      g: 'courses',
      k: 'courses',
      ask: true,
      label: '是否有子课程或配套项目',
      focus: '添加子课程',
    });
  for (const item of body.产品组成) {
    const { 项目名称: name, 单位: unit } = item;
    if (unit === '不计量') continue;
    const quantity = unit === '次' ? '次数' : '时长';
    const parts = item.阶段分配 ?? [item];
    parts.forEach((part) => {
      const stage = part.阶段?.名称 || part.阶段;
      const label = name + ' · ' + (stage || quantity);
      check(
        'courses',
        'composition',
        label + (stage ? ' · ' + quantity : ''),
        part.数量,
        label + '（' + unit + '）',
      );
    });
  }
  fields('price');
  const price = body.师资与定价;
  function quotes(group, values, tier = '') {
    for (const key of payLabels.slice(0, 3))
      check('price', 'rates', group + ' · ' + key, values[key], tier + key);
  }
  if (price.学生报价) quotes(price.购买方案?.length ? '完整方案' : '学生报价', price.学生报价);
  for (const [i, p] of (price.购买方案 || []).entries()) {
    const key = '方案 ' + (i + 2);
    const label = absent(p.方案名称) ? key : p.方案名称;
    check('price', 'rates', label + ' · 方案名称', p.方案名称, key + ' 方案名称');
    if (Array.isArray(body.教学阶段.正课阶段) && body.教学阶段.正课阶段.length && !p.教学阶段.length)
      check('price', 'rates', label + ' · 教学阶段', null, key + ' 教学阶段');
    quotes(label, p, key + ' ');
  }
  if (price.教师档位) for (const tier of tiers) quotes(tier, price.教师档位[tier], tier);

  fields('service');
  fields('policy');
  const bank = body.题库说明;
  check('bank', 'coverage', '统计范围', bank.统计范围);
  const columns = bank.题量列;
  if (!columns.length) check('bank', 'qtable', '题量统计', null, '添加题量列');
  else {
    columns.forEach((c, j) => check('bank', 'qtable', '第 ' + (j + 1) + ' 列名称', c, '列名 ' + (j + 1)));
    if (!bank.题量统计.length) check('bank', 'qtable', '题量统计', null, '添加统计项目');
    bank.题量统计.forEach((r, i) => {
      const row = '第 ' + (i + 1) + ' 行';
      ['用途', '来源及年份', ...columns].forEach((c, j) => {
        const value = j < 2 ? r[c] : r.题数[c];
        const name = c || '第 ' + (j - 1) + ' 列';
        check('bank', 'qtable', row + ' · ' + name, value, row + ' ' + name);
      });
    });
  }
  check('bank', 'selection', '选题规则', bank.选题规则);
  fields('usage');
  return rows;
}

export function documentNeeds(body, table) {
  const rows = publicNeeds(projectBody(body, table), projectMaterials(body.overview.handouts));
  const duration = rows.find((row) => row.k === 'duration');
  if (duration && body.overview.mode === '区间')
    duration.focus = body.overview.min ? '时长区间终点' : '时长区间起点';
  if (body.price.unit) {
    const rates = tiers.flatMap((tier, i) =>
      absent(body.price.rows[i][3])
        ? [
            {
              g: 'price',
              k: 'rates',
              label: tier + ' · 教师到手价',
              focus: tier + '教师到手价',
              shared: true,
              internal: true,
            },
          ]
        : [],
    );
    const last = rows.findLastIndex((row) =>
      ['fit', 'overview', 'study', 'courses', 'price'].includes(row.g),
    );
    rows.splice(last + 1, 0, ...rates);
  }
  return rows;
}

// 一次导入可能影响多个班别。共用资料和教师到手价只统计一次。
export function reviewScopes(doc) {
  const shared = new Map();
  const scopes = (doc.runs.length ? doc.runs : [null]).map((run) => {
    const body = effective(doc, run?.id);
    const rows = documentNeeds(body, tally(body, run?.id));
    for (const row of rows) if (row.shared) shared.set(row.focus, row);
    return { name: run?.name || '当前产品', rows: run ? rows.filter((row) => !row.shared) : rows };
  });
  if (doc.runs.length) scopes.push({ name: '各班别共用', rows: [...shared.values()] });
  return scopes;
}
