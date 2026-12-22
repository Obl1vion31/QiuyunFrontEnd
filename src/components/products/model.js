import { effective, linkFor, allUnits, materials } from './batch.js';
export const groups = {
  info: '产品档案',
  fit: '产品定位',
  enroll: '招生',
  overview: '课程概览',
  study: '教学阶段',
  courses: '子课程',
  price: '师资与定价',
  service: '授课与服务',
  policy: '售后与服务边界',
  bank: '题库说明',
  usage: '资料使用范围',
};
export const keys = Object.keys(groups);
export const payLabels = ['最高对外价', '优惠价', '底价', '教师到手价'];
export const tiers = ['一档', '二档', '三档'];
export const positions = ['基础教师', '特级教师', '资深教师、教研组长、Sean'];
export const leads = ['contact', 'first', 'second', 'promo'];

export const assignedNames = (ids, people) =>
  ids.map((id) => people.find(([key]) => id === key)?.[1] || '原负责人').join('、');
export const dateHint =
  '可填写大致时间（如 12 月中旬）或具体日期（如 12 月 15 日）。没有明确的时间请填「无」，尚未确认可留空。';
export const fieldsBySection = {
  fit: [
    ['focus', '课程目标与形式', '', '填写学习目标、授课形式和课程特点'],
    ['students', '目标学生', '', '填写申请阶段、考试目标或录取条件'],
    ['foundation', '建议基础', '', '列出建议的先修课程和时间投入'],
  ],
  enroll: [
    ['opens', '开始招生', '', '如 12 月中旬', '新增待补'],
    ['closes', '招生结束', '', '如 6 月初或无'],
    ['opening', '备注', '', '填写报名、开课时间或其他安排'],
    [
      'workflow',
      '招生工作流',
      '',
      '写明前端何时开始推广、一级销售何时转交、二级销售如何跟进成交。',
      '管理层确认',
    ],
    ['contact', '报名联系负责人', []],
    ['first', '一级销售负责人', [], '', '新增待补'],
    ['second', '二级销售负责人', [], '', '新增待补'],
    ['promo', '前端推广负责人', [], '', '新增待补'],
  ],
  overview: [
    ['mode', '总时长类型', ''],
    ['min', '时长区间起点', ''],
    ['max', '时长区间终点', ''],
    ['fixed', '固定时长', ''],
    ['start', '开课时间', '', '如 1 月上旬'],
    ['end', '结课时间', '', '如 2 月下旬'],
    ['schedule', '备注', '', '如正课 48 小时，讲评 12 小时'],
  ],
  study: [
    ['test', '摸底测试', '', '可填写测试形式、时间和目的，没有则填「无」。'],
    ['trial', '试课安排', '', '写明试课形式、时长、费用和反馈，没有则填「无」。', '母文档 · 免费试课'],
  ],
  courses: [],
  price: [
    ['unit', '缴费模式', '', '', ['按人', '按小时', '按人按小时']],
    ['cycle', '收款方式', '', '', ['按月预缴', '按阶段收款', '一次性收款', '按次结算', '其他']],
    ['bill', '收费规则', '', '说明何时收款、用什么单价和数量计算'],
  ],
  service: [
    ['delivery', '授课方式', '', '说明平台、上课形式和授课语言'],
    ['replay', '录播与回放说明', '', '写明观看方式、期限和起算时间。', '母文档 · 授课和回放'],
    ['help', '批改与答疑', '', '谁负责批改、答疑，有无额外安排', '管理层确认'],
    ['gift', '赠送服务', '', '仅列出随课赠送的项目', '管理层确认'],
    ['distribution', '资料与课表', '', '说明资料的发放方式和课表入口'],
  ],
  policy: [
    ['change', '通知期限', '', '填写最晚通知时间'],
    ['late', '逾期处理', '', '超过通知时限后如何计费'],
    ['carry', '续课顺延', '', '未用完的小时数如何处理'],
    ['refund', '结课退费', '', '写明退费条件和计算依据'],
    ['limits', '服务边界', '', '列出课程不能保证的事项'],
  ],
  bank: [
    ['coverage', '统计范围', '', '写明来源、统计年份及去重范围'],
    ['selection', '选题规则', '', '说明课堂、作业和模考如何分配试题'],
  ],
  usage: [
    ['public', '可以公开', '', '经确认可公开的内容和使用条件'],
    ['permit', '授权后使用', '', '写明所需授权和应隐去的信息'],
    ['internal', '仅限内部', '', '出处仅供内部查阅的材料'],
  ],
};
export const stageLabels = ['阶段名称', '预计时长', '教学安排', '使用材料', '阶段交付'];
export const handoutLabels = ['资料名称', '资料类型'];
export const bankLabels = ['用途与年份', '纯数', '力学', '概率与统计'];

export const specs = {
  study: ['stages', stageLabels],
  overview: ['handouts', handoutLabels],
  courses: ['units', ['子课程名称', '预计时长']],
  bank: ['sets', bankLabels],
};
export function emptyBody() {
  const data = { runs: [] };
  for (const [g, rows] of Object.entries(fieldsBySection)) {
    data[g] = Object.fromEntries(rows.map(([k, l, v]) => [k, Array.isArray(v) ? [] : '']));
    if (specs[g]) data[g][specs[g][0]] = [];
  }
  data.study.preclass = false;
  Object.assign(data.price, {
    perPerson: ['', '', ''],
    rows: tiers.map(() => ['', '', '', '']),
    special: {},
  });
  return data;
}
// PostgreSQL JSONB may return keys in a different order.
export const clone = structuredClone;
export function eq(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && eq(a[k], b[k]));
}
export const flatten = (doc, admins, people) => {
  const o = {},
    x = doc.info;
  Object.assign(o, {
    课程系列: x.series,
    班型: x.format,
    产品编号: x.stem,
    产品状态: x.status,
    别名: x.alias,
    负责人: x.owners.map((id) => admins.find((a) => a.id === id)?.name).join('、'),
  });
  o['资料类型'] = doc.overview.handouts
    .filter((r) => r.isGroup)
    .map((r) => r.cols[0])
    .join('、');
  materials(doc.overview).forEach((h, i) => (o['资料 ' + (i + 1)] = h.cols[1] + ' · ' + h.cols[0]));
  const pay = doc.price.pay || doc.price.rows.map((r) => r[3]);
  tiers.forEach((t, i) => (o[t + ' · 教师到手价'] = pay[i] ? pay[i] + ' 元/小时' : ''));
  allUnits(doc).forEach((u, i) => {
    const rate = doc.price.special?.[u.id];
    if (rate)
      o['子课程 ' + (i + 1) + ' · ' + u.cols[0] + ' · 教师到手价'] = rate
        .map((v, j) => tiers[j] + ' ' + (v ? v + ' 元/小时' : '沿用产品'))
        .join('、');
  });
  for (const r of doc.runs.length ? doc.runs : [null]) {
    const pre = r ? r.num + ' · ' : '';
    if (r) {
      o[pre + '批次名称'] = r.name;
    }
    const v = effective(doc, r?.id);
    for (const [label, val] of Object.entries(flat(v, people))) o[pre + label] = val;
    if (r)
      v.courses.units.forEach((u, i) => {
        const link = linkFor(doc.courses, u.id, r.id);
        o[pre + '子课程 ' + (i + 1) + ' · 授课安排'] = link
          ? '合班 · ' +
            doc.runs
              .filter((r) => link.ids.includes(r.id))
              .map((r) => r.num + ' ' + r.name)
              .join('、')
          : '独立授课';
      });
  }
  return o;
};
const flat = (data, people) => {
  const o = { 课前安排: data.study.preclass ? '已添加' : '待添加' };
  for (const [g, rows] of Object.entries(fieldsBySection)) {
    for (const [k, l] of rows) {
      const v = data[g][k];
      const label =
        g === 'overview' && k === 'fixed'
          ? '固定总时长'
          : g === 'overview' && k === 'schedule'
            ? '课程备注'
            : g === 'enroll' && k === 'opening'
              ? '招生备注'
              : l;
      o[label] =
        g === 'enroll' && leads.includes(k)
          ? assignedNames(v, people)
          : v + (v && g === 'overview' && ['min', 'max', 'fixed'].includes(k) ? ' 小时' : '');
    }
    if (specs[g]) {
      const [prop, labels] = specs[g];
      if (g === 'overview') continue;
      const displayRows = data[g][prop];
      displayRows.forEach((r, i) => {
        const prefix =
          { study: '阶段 ', overview: '资料 ', courses: '子课程 ', bank: '题库 ' }[g] + (i + 1) + ' · ';
        r.cols.forEach(
          (v, j) =>
            (o[prefix + labels[j]] = v + ((g === 'study' || g === 'courses') && j === 1 && v ? ' 小时' : '')),
        );
        if (g === 'study')
          o[prefix + '课件资料'] = materials(data.overview)
            .filter((h) => r.books?.includes(h.id))
            .map((h) => h.cols.join(' · '))
            .join('、');
        if (g === 'courses')
          o[prefix + '所属阶段'] =
            data.study.stages.find((stage) => stage.id === r.stageId)?.cols[0] || '不指定';
      });
    }
  }
  if (data.price.unit !== '按人')
    data.price.rows.forEach((row, i) =>
      row.slice(0, 3).forEach((v, j) => (o[tiers[i] + ' · ' + payLabels[j]] = v)),
    );
  else data.price.perPerson.forEach((v, i) => (o['学生报价 · ' + payLabels[i]] = v ? v + ' 元/人' : ''));
  return o;
};
export const uid = () => crypto.randomUUID();
export const names = (a, b) => keys.filter((k) => !eq(a[k], b[k])).map((k) => groups[k]);

export function forNewYear(doc, run = '') {
  const v = clone(effective(doc, run));
  v.runs = [];
  delete v.courses.links;
  delete v.price.pay;
  v.overview.start = '';
  v.overview.end = '';
  const units = new Set(v.courses.units.map((x) => x.id));
  for (const id in v.price.special) if (!units.has(id)) delete v.price.special[id];
  return v;
}
