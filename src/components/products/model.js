import { tally, display, applies } from './composition.js';
import { effective, linkFor, allUnits, materials, runCode } from './batch.js';
export const absent = (value) =>
  value == null || (typeof value === 'string' && ['', '待补', '代补'].includes(value.trim()));

export const groups = {
  info: '产品档案',
  fit: '产品定位',
  overview: '课程概览',
  study: '教学阶段',
  courses: '产品组成',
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
export const fieldsBySection = {
  fit: [
    ['focus', '课程目标', '', '这门课教什么？学完后，学生能独立完成什么？'],
    ['students', '目标学生', '', '适合哪些学生？他们准备参加什么考试，或需要达到什么录取条件？'],
    ['foundation', '建议基础', '', '学生最好先学过什么？每周需要留多少时间？'],
  ],
  overview: [
    ['mode', '总时长类型', ''],
    ['min', '时长区间起点', ''],
    ['max', '时长区间终点', ''],
    ['fixed', '固定时长', ''],
    [
      'schedule',
      '排课原则',
      '',
      '报名后怎样安排第一节课？建议每次上多久、每周上几次？例如，随报随开，每次建议 2 小时，每周次数和上课时间由师生商定。',
    ],
  ],
  study: [
    [
      'test',
      '摸底测试',
      '',
      '用什么方式考哪些内容？结果怎么用？例如，先做一套选择题，老师根据各章错题决定从哪一章开始讲。',
    ],
    [
      'trial',
      '试课安排',
      '',
      '怎么试课？多长时间？是否收费？课后给学生什么反馈？例如，入测后免费试课 30 分钟，老师讲解错题，课后给出个人学习计划。',
    ],
  ],
  courses: [],
  price: [
    ['unit', '缴费模式', '', '', ['按人', '按小时', '按人按小时']],
    ['cycle', '收款方式', '', '', ['按月预缴', '按阶段收款', '一次性收款', '按次结算', '其他']],
    ['bill', '收费规则', '', '说明何时收款、用什么单价和数量计算'],
  ],
  service: [
    [
      'delivery',
      '授课方式',
      '',
      '在哪个平台上课？用什么语言，直播还是录播？例如，通过腾讯会议直播，老师用中文讲解英文试题。',
    ],
    [
      'replay',
      '录播与回放说明',
      '',
      '学生在哪里看回放？从哪天起算，能看多久？例如，学生从课程群打开回放链接，每节课从上课当天起可看一年。',
    ],
    [
      'help',
      '批改与答疑',
      '',
      '学生把作业交给谁？有问题去哪里问？例如，学生在课程群提交作业和提问，由任课教师批改、答疑。',
    ],
    [
      'gift',
      '赠送服务',
      '',
      '除「产品组成」已列的项目外，还赠送哪些服务？例如，老师课后整理错题并提供针对性练习。',
    ],
    [
      'distribution',
      '资料与课表',
      '',
      '学生从哪里领资料、查课表？例如，老师课前在课程群发讲义，学生在群公告里查看课表。',
    ],
  ],
  policy: [
    [
      'change',
      '通知期限',
      '',
      '改课或取消课程，最晚什么时候通知谁？例如，学生要改课，需在前一天联系任课老师。',
    ],
    ['late', '逾期处理', '', '没按时通知或缺席，这节课怎么算？例如，学生未请假且缺席，按原定课时扣费。'],
    ['carry', '续课顺延', '', '续课时，剩余课时怎么处理？例如，未用完的课时转入下一期，优先抵扣新课时。'],
    [
      'refund',
      '结课退费',
      '',
      '什么情况可以退费？退款金额怎么算？例如，学生提前结课，按未上课时乘以成交单价退费。',
    ],
    [
      'limits',
      '服务边界',
      '',
      '哪些服务不包含在学费里？哪些结果不能承诺？例如，课程提供备考指导，不保证考试分数或录取结果。',
    ],
  ],
  bank: [
    [
      'coverage',
      '统计范围',
      '',
      '这次统计包含哪些题？重复题怎么算？例如，只统计正课和作业用题，同一道题只算一次。',
    ],
    [
      'selection',
      '选题规则',
      '',
      '哪些题用于课堂、作业和模考？例如，课堂讲典型题，课后练同类题，最近两年的整卷留作模考。',
    ],
  ],
  usage: [
    [
      'public',
      '可以公开',
      '',
      '哪些资料可以直接发布？公开时要注明什么？例如，已公开的课程大纲可以转发，需保留课程名称和年份。',
    ],
    [
      'permit',
      '授权后使用',
      '',
      '使用哪些资料前要征得谁的同意？哪些信息要遮住？例如，展示学生答卷前先取得授权，再遮住姓名和考号。',
    ],
    [
      'internal',
      '仅限内部',
      '',
      '哪些材料只给内部人员看？谁可以看？例如，未发布的原创模考卷仅供参与命题和审题的教师查阅。',
    ],
  ],
};
export const stageLabels = ['阶段名称', '预计时长', '教学安排', '使用材料', '阶段交付'];
export const handoutLabels = ['资料名称', '资料类型'];
export const bankLabels = ['用途', '来源及年份'];

export const specs = {
  study: ['stages', stageLabels],
  overview: ['handouts', handoutLabels],
  courses: ['units', ['项目名称', '数量']],
  bank: ['sets', bankLabels],
};
export function emptyBody() {
  const data = { runs: [] };
  for (const [g, rows] of Object.entries(fieldsBySection)) {
    data[g] = Object.fromEntries(rows.map(([k, , v]) => [k, Array.isArray(v) ? [] : '']));
    if (specs[g]) data[g][specs[g][0]] = [];
  }
  // 保持原有存储格式，现有版本和草稿的招生、日期字段在编辑时原样保留。
  data.enroll = {
    opens: '',
    closes: '',
    opening: '',
    workflow: '',
    contact: [],
    first: [],
    second: [],
    promo: [],
  };
  Object.assign(data.overview, { start: '', end: '' });
  data.study.preclass = false;
  data.bank.categories = [];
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
export const flatten = (doc, admins) => {
  const o = {},
    x = doc.info;
  Object.assign(o, {
    课程系列: x.series,
    班型: x.format,
    产品编号: x.stem,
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
    const pre = r ? runCode(r) + ' · ' : '';
    if (r) {
      o[pre + '班别名称'] = r.name;
      o[pre + '班别代码'] = runCode(r);
    }
    const v = effective(doc, r?.id);
    for (const [label, val] of Object.entries(flat(v))) o[pre + label] = val;
    if (r)
      v.courses.units.forEach((u, i) => {
        const link = linkFor(doc.courses, u.id, r.id);
        if (u.kind === '配套') return;
        o[pre + '产品组成 ' + (i + 1) + ' · 授课安排'] = link
          ? '合班 · ' +
            doc.runs
              .filter((r) => link.ids.includes(r.id))
              .map((r) => runCode(r) + ' ' + r.name)
              .join('、')
          : '独立授课';
      });
  }
  return o;
};
const flat = (data) => {
  const table = tally(data);
  const o = { 课前安排: data.study.preclass ? '已添加' : '待添加' };
  if (data.study.unsegmented) o.教学阶段 = '不分阶段教学';
  if (data.courses.noItems) o.产品组成 = '无子课程或配套项目';
  for (const [g, rows] of Object.entries(fieldsBySection)) {
    for (const [k, l] of rows) {
      const v = data[g][k];
      const label = g === 'overview' && k === 'fixed' ? '固定总时长' : l;
      o[label] = v + (v && g === 'overview' && ['min', 'max', 'fixed'].includes(k) ? ' 小时' : '');
    }
    if (specs[g]) {
      const [prop, basic] = specs[g];
      const labels = g === 'bank' ? [...basic, ...data.bank.categories.map((n) => '题数 · ' + n)] : basic;
      if (g === 'bank') o['题量表头'] = data.bank.categories.join('、');
      if (g === 'overview') continue;
      const displayRows = data[g][prop];
      displayRows.forEach((r, i) => {
        const prefix =
          {
            study: '阶段 ',
            overview: '资料 ',
            courses: '产品组成 ',
            bank: '题库 ',
          }[g] +
          (i + 1) +
          ' · ';
        if (g === 'courses') {
          const { r: item, direct, skip, result, inputs } = table.marks[i];
          o[prefix + '名称'] = item.cols[0];
          o[prefix + '项目类型'] = item.kind === '配套' ? '配套服务或产品' : '子课程';
          o[prefix + '提供方式'] = item.offer;
          o[prefix + '计入授课时长'] = item.count ? '是' : '否';
          o[prefix + '安排'] = direct
            ? skip
              ? '整门课'
              : display(result, item.unit)
            : table.steps
                .flatMap((stage, j) =>
                  applies(item, stage)
                    ? [stage.cols[0] + (skip ? '' : ' ' + display(inputs[j], item.unit))]
                    : [],
                )
                .join('、');
          o[prefix + '备注'] = item.note;
          if (item.src)
            o[prefix + '引用来源'] =
              item.src.title + ' · V' + Math.floor(item.src.rev / 10) + '.' + (item.src.rev % 10);
          return;
        }
        r.cols.forEach(
          (v, j) =>
            (o[prefix + labels[j]] =
              g === 'study' && j === 1 && table.derive
                ? display(table.stages[i])
                : v + (g === 'study' && j === 1 && v ? ' 小时' : '')),
        );
        if (g === 'study')
          o[prefix + '整类关联'] = data.overview.handouts
            .filter((h) => h.isGroup && r.books?.includes(h.id))
            .map((h) => '全部' + h.cols[0])
            .join('、');
        if (g === 'study')
          o[prefix + '课件资料'] = materials(data.overview)
            .filter((h) => r.books?.includes(h.id))
            .map((h) => h.cols.join(' · '))
            .join('、');
      });
    }
  }
  if (data.price.unit !== '按人')
    data.price.rows.forEach((row, i) =>
      row.slice(0, 3).forEach((v, j) => (o[tiers[i] + ' · ' + payLabels[j]] = v)),
    );
  else data.price.perPerson.forEach((v, i) => (o['学生报价 · ' + payLabels[i]] = v ? v + ' 元/人' : ''));
  for (const [i, p] of (data.price.plans || []).entries()) {
    const key = '购买方案 ' + (i + 2) + ' · ';
    o[key + '名称'] = p.cols[0];
    o[key + '教学阶段'] = data.study.stages
      .filter((s) => p.stages.includes(s.id))
      .map((s) => s.cols[0])
      .join('、');
    o[key + '不含配套'] = data.courses.units
      .filter((u) => p.omit.includes(u.id))
      .map((u) => u.cols[0])
      .join('、');
    p.quote.forEach((v, j) => (o[key + payLabels[j]] = v ? v + ' 元/人' : ''));
  }
  return o;
};
export const uid = () => crypto.randomUUID();
export const names = (a, b) => keys.filter((k) => !eq(a[k], b[k])).map((k) => groups[k]);
