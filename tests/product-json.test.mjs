import { documentNeeds, reviewScopes } from '../src/components/products/product-review.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportProduct, importProduct } from '../src/components/products/product-json.js';
import { promptText, teacherMessage } from '../src/components/products/product-prompt.js';
import { emptyBody, fieldsBySection } from '../src/components/products/model.js';
import { appendRun, effective, edited } from '../src/components/products/batch.js';
import { tally, planContents, support, course } from '../src/components/products/composition.js';
import { publicationHoursIssue } from '../src/components/products/validate.js';
const ctx = { year: 2027 };
const fresh = () => ({
  info: { series: 'STEP', format: '一对一', stem: 'P-MATH-STEP-1V1', alias: '', owners: [] },
  ...emptyBody(),
});
const copy = (doc) => exportProduct(doc, ctx);
const apply = (doc, data) => importProduct(doc, data, ctx);
const materials = {
  课件资料: [
    { 类型: '讲义', 资料: ['复数', '数列'] },
    { 类型: '真题', 资料: ['试卷一'] },
  ],
};
const steps = {
  教学阶段: {
    正课阶段: [
      { 阶段名称: '分章', 关联类型: ['讲义'], 预计时长: '0–10' },
      { 阶段名称: '模考', 关联资料: ['试卷一', '数列'], 预计时长: '10–25' },
    ],
  },
};
const sample = () => apply(fresh(), { ...materials, ...steps, 课程概览: { 预计总时长: '20–60' } }).doc;
test('空档、已填、空白、否、零与待补含义互不混用', () => {
  const d = fresh();
  d.overview.mode = '区间';
  d.price.rows[0][3] = '999';
  const blank = copy(d);
  assert.deepEqual(blank.课件资料, []);
  assert.equal(blank.产品定位.课程目标, '');
  assert.equal(blank.课程概览.预计总时长, '');
  assert.deepEqual(apply(d, blank).doc, d);
  const { doc } = apply(d, {
    产品定位: { 课程目标: '测试', 建议基础: '无' },
    产品组成: [{ 项目名称: '模考', 种类: '配套', 数量: 0, 计入课时: false }],
  });
  const out = copy(doc);
  assert.equal(out.课件资料, '待补');
  assert.equal(out.产品定位.建议基础, '无');
  assert.equal(out.产品组成[0].数量, '0');
  assert.equal(out.产品组成[0].计入课时, false);
  assert.deepEqual(out.教学阶段.课前安排, {});
  for (const x of ['待补', '代补', null, '  '])
    assert.deepEqual(apply(doc, { 产品定位: { 课程目标: x } }).doc, doc);
  assert.deepEqual(apply(doc, out).doc, doc);
});
test('老师按教学阶段核对讲授和讲评，跳过空的课前安排，沿用原 JSON 字段', () => {
  const checklist = (product) => teacherMessage(product).split('本次核对事项')[1].split('\n\n产品 JSON\n')[0];
  const d = fresh();
  d.fit.focus = '学习基础知识';
  const empty = checklist(copy(d));
  assert.match(empty, /这门课分几个教学阶段/);
  assert.doesNotMatch(empty, /正课|课前安排|摸底测试|试课安排/);
  const product = copy(sample());
  const review = checklist(product);
  assert.match(review, /教学阶段依次是分章、模考/);
  assert.match(review, /教学阶段 → 第 1 阶段「分章」 → 教学安排/);
  assert.doesNotMatch(review, /正课阶段|课前安排/);
  assert.match(promptText, /讲授和讲评都计入所在阶段.*同一小时只算一次/);
  assert.match(promptText, /同一教学阶段可以有多门子课程.*先问老师.*分别承诺.*灵活调整/);
  assert.match(promptText, /课前安排选填.*未填就跳过/);
  assert.deepEqual(JSON.parse(teacherMessage(product).split('\n\n产品 JSON\n')[1]), product);
  assert.deepEqual(
    product.教学阶段.正课阶段.map((s) => s.阶段名称),
    ['分章', '模考'],
  );
  const { changes } = apply(sample(), { 教学阶段: { 正课阶段: [{ 阶段名称: '分章', 预计时长: '8' }] } });
  assert.deepEqual(
    changes.map(({ field }) => field),
    ['教学阶段 / 分章 / 预计时长'],
  );
});
test('试课和授课说明允许输入文字，资料来源不是选项，收款方式仍须从列表中选', () => {
  const patch = {
    教学阶段: { 课前安排: { 试课安排: '先试讲一题。' } },
    授课与服务: {
      录播与回放说明: '每节课回放可看一年。',
      批改与答疑: '任课老师答疑。',
      赠送服务: '课后练习。',
    },
  };
  const d = fresh();
  d.service.replay = '旧说明';
  const { doc, changes } = apply(d, patch);
  assert.equal(changes.length, 4);
  assert.equal(copy(doc).教学阶段.课前安排.试课安排, patch.教学阶段.课前安排.试课安排);
  assert.deepEqual(copy(doc).授课与服务.录播与回放说明, patch.授课与服务.录播与回放说明);
  assert.equal(doc.service.help, patch.授课与服务.批改与答疑);
  assert.equal(doc.service.gift, patch.授课与服务.赠送服务);
  assert.deepEqual(apply(doc, patch).changes, []);
  assert.throws(() => apply(d, { 师资与定价: { 收款方式: '随意填写' } }), /收款方式请选择/);
});
test('整类跟随新增，单份不跟随，子课程去重，重复导入无变化', () => {
  const d = sample();
  const patch = {
    课件资料: [
      { 类型: '讲义', 资料: ['几何'] },
      { 类型: '真题', 资料: ['试卷二'] },
    ],
    产品组成: [
      {
        种类: '子课程',
        项目名称: '正课',
        安排: '全部阶段',
        阶段分配: [
          { 阶段: '分章', 数量: '0–10' },
          { 阶段: '模考', 数量: 20 },
        ],
      },
    ],
  };
  const r = apply(d, patch);
  assert.equal(r.impacts.length, 1);
  assert.match(r.impacts[0], /分章.*几何/);
  assert.equal(tally(r.doc).marks[0].books.length, 4);
  assert.deepEqual(tally(r.doc).stages[0], [0, 1000]);
  assert.equal(copy(r.doc).教学阶段.正课阶段[0]['授课合计（自动）'], '0–10');
  assert.deepEqual(apply(r.doc, patch).changes, []);
  assert.deepEqual(apply(r.doc, copy(r.doc)).doc, r.doc);
  assert.throws(
    () => apply(r.doc, { 教学阶段: { 正课阶段: [{ 阶段名称: '分章', 预计时长: '5' }] } }),
    /产品组成/,
  );
});
test('按标识改名，保留旧关联，重名、错班、错年和不完整区间整次拒绝', () => {
  const d = sample(),
    old = structuredClone(d);
  const id = d.overview.handouts[2].id;
  const r = apply(d, { 课件资料: [{ 类型: '讲义', 资料: [{ 标识: id, 名称: '新数列' }, '代数'] }] });
  assert.equal(r.doc.overview.handouts.length, 6);
  assert.equal(r.impacts.length, 2);
  assert.deepEqual(r.doc.study, d.study);
  for (const patch of [
    { 产品编号: 'OTHER' },
    { 年度: 2028 },
    { 班别: [] },
    { 教学阶段: { 正课阶段: [{ 阶段名称: '首轮', 关联资料: ['未知'] }] } },
    { 课程概览: { 预计总时长: '10–' } },
    { 产品定位: { 乱填: '新' } },
  ])
    assert.throws(() => apply(d, { ...patch, 课件资料: [{ 类型: '讲义', 资料: ['新增'] }] }));
  assert.deepEqual(old, d);
  d.overview.handouts[1].cols[0] = '数列';
  assert.throws(() => apply(d, { 课件资料: [{ 类型: '讲义', 资料: ['数列'] }] }), /重名/);
});
test('报价可改，到手价、占比、内部快照无论如何都不交换', () => {
  const d = sample();
  d.price.unit = '按小时';
  d.price.rows[0] = ['890', '', '', '987.65'];
  d.courses.units = [{ id: 'u', cols: ['正课', '10'], stageId: '' }];
  d.price.special.u = ['876.54', '', ''];
  const data = copy(d);
  assert.doesNotMatch(JSON.stringify(data), /到手|987.65|876.54|占比|special/);
  const p = data.师资与定价;
  Object.assign(p.教师档位.一档, { 教师到手价: 1, 到手占比: 90, 优惠价: 800, 底价: 0 });
  data.产品组成[0].到手价 = [1, 2, 3];
  const { doc } = apply(d, data);
  assert.deepEqual(doc.price.rows[0], ['890', '800', '0', '987.65']);
  assert.deepEqual(doc.price.special, d.price.special);
  assert.throws(() => apply(doc, { 师资与定价: { 教师档位: { 一档: { 底价: 880 } } } }), /底价/);
  assert.deepEqual(apply(doc, copy(doc)).doc, doc);
});
test('按人购买方案各自报价，待补和老师清单一致，旧文件不覆盖新报价', () => {
  const d = sample();
  d.price.unit = '按人';
  d.price.perPerson = ['100', '90', '80'];
  d.price.rows[0][3] = '41';
  const legacy = copy(d);
  const patch = { 方案名称: '只学分章', 教学阶段: ['分章'], 最高对外价: 95 };
  const add = (plan) => ({ 师资与定价: { 购买方案: [plan] } });
  const { doc, changes } = apply(d, add(patch));
  assert(changes.some((c) => c.field.includes('只学分章')));
  const v = copy(doc);
  const p = v.师资与定价.购买方案[0];
  assert.equal(p.优惠价, '待补');
  assert.equal(p.底价, '待补');
  assert(!JSON.stringify(v).includes('教师到手价'));
  assert.equal(documentNeeds(doc, tally(doc)).filter((r) => r.label.startsWith('只学分章')).length, 2);
  assert.match(teacherMessage(v), /只学分章.*优惠价/);
  assert.deepEqual(apply(doc, v).doc, doc);
  const saved = apply(doc, add({ 方案名称: '只学分章', 优惠价: 90, 底价: 80 })).doc;
  const revised = apply(saved, { 师资与定价: { 学生报价: { 最高对外价: 120, 优惠价: 105, 底价: 100 } } }).doc;
  assert.deepEqual(revised.price.plans[0].quote, ['95', '90', '80']);
  assert.deepEqual(apply(revised, { 师资与定价: legacy.师资与定价 }).doc.price.plans, saved.price.plans);
  assert.equal(saved.price.rows[0][3], '41');
  assert.throws(() => apply(saved, add({ ...patch, 优惠价: 96 })), /优惠价不能/);
  assert.throws(() => apply(saved, add({ ...patch, 底价: 91 })), /底价不能/);
  assert.throws(() => apply(saved, add({ ...patch, 教学阶段: ['未知'] })), /找不到/);
  assert.throws(() => apply(saved, add({ ...patch, 不含配套: ['未知'] })), /找不到/);
  assert.throws(() => apply(saved, add({ ...patch, 方案名称: '完整方案' })), /重复/);
  for (const unit of ['按小时', '按人按小时']) {
    const hourly = fresh();
    hourly.price.unit = unit;
    assert.throws(() => apply(hourly, add(patch)), /按人/);
  }
});

test('所选阶段决定授课时长和配套数量，额外付费、单独排除项不计为赠送', () => {
  const d = sample();
  const [a, b] = d.study.stages.map((s) => s.id);
  d.price.unit = '按人';
  d.courses.units = [
    course('讲评', { [a]: '20', [b]: '28' }),
    support('模考', { [b]: '7' }, { scope: 'some', picks: [b] }),
    support('答疑', { [a]: '2', [b]: '5' }),
    support('批改', {}, { unit: '不计量' }),
    support('另购资料', {}, { unit: '不计量', offer: '额外付费' }),
  ];
  const plan = { 方案名称: '分章', 教学阶段: ['分章'], 不含配套: ['批改'] };
  const { doc } = apply(d, { 师资与定价: { 购买方案: [plan] } });
  const table = tally(doc);
  const view = planContents(table, doc.price.plans[0], doc.overview);
  assert.deepEqual(view.hours, [2000, 2000]);
  assert.deepEqual(view.courses, ['讲评 20 小时']);
  assert.deepEqual(
    view.services.filter((s) => s.selected).map((s) => s.label),
    ['答疑 2 次（赠送）'],
  );
  assert.deepEqual(view.excluded, ['模考 7 次（赠送）', '批改（赠送）', '另购资料（额外付费）']);
  assert.deepEqual(planContents(table, null, doc.overview).hours, [4800, 4800]);
  assert.deepEqual(apply(doc, copy(doc)).doc, doc);
});

test('各班独立按人报价，整类资料共用但选择独立', () => {
  let d = sample();
  d.price.unit = '按人';
  d.price.perPerson = ['900', '800', '700'];
  d.price.rows[0][3] = '123';
  d = appendRun(d, { id: 'a', name: '基础班', code: 'BASIC', num: '001' });
  d = appendRun(d, { id: 'b', name: '过 Con 班', code: 'CON', num: '002' }, 'a');
  const { doc, impacts } = apply(d, {
    课件资料: [{ 类型: '讲义', 资料: ['新讲义'] }],
    班别: [{ 班别代码: 'CON', 师资与定价: { 学生报价: { 优惠价: 750 } } }],
  });
  assert.equal(impacts.length, 2);
  assert.deepEqual(d.price.byRun.a, doc.price.byRun.a);
  assert.equal(effective(doc, 'b').price.perPerson[1], '750');
  assert.deepEqual(doc.price.pay, d.price.pay);
  assert.deepEqual(apply(doc, copy(doc)).doc, doc);
  assert.throws(() => apply(d, { 班别: [{ 班别代码: 'A' }] }), /班别代码/);
});
test('更新同一行原创题量，零题明确保留，旧整份不能覆盖新内容', () => {
  const d = sample();
  d.bank.categories = ['纯数', '力学', '概率与统计'];
  d.bank.sets = [
    { id: 'a', cols: ['原创模考', '教师组出题', '32', '0', '0'] },
    { id: 'b', cols: ['留卷', '真题', '32', '8', '8'] },
  ];
  const old = copy(d);
  const { doc } = apply(d, {
    题库说明: {
      题量统计: [
        {
          用途: '原创模考',
          来源及年份: '2026 到 2027 教师组出题',
          题数: { 纯数: 48, 力学: 0, 概率与统计: 0 },
        },
      ],
    },
  });
  assert.equal(doc.bank.sets.length, 2);
  assert.deepEqual(doc.bank.sets[0].cols.slice(2), ['48', '0', '0']);
  assert.deepEqual(doc.bank.sets[1], d.bank.sets[1]);
  assert.throws(() => apply(doc, old), /复制后/);
  assert.deepEqual(apply(doc, copy(doc)).changes, []);
});
test('固定阶段课时允许先存草稿，按次项目不计入授课', () => {
  const patch = {
    课程概览: { 预计总时长: 60 },
    教学阶段: {
      正课阶段: [
        { 阶段名称: '一', 预计时长: 36 },
        { 阶段名称: '二', 预计时长: 24 },
      ],
    },
    产品组成: [
      { 种类: '子课程', 项目名称: '正课', 数量: 48 },
      { 种类: '子课程', 项目名称: '讲评', 数量: 10 },
      { 种类: '配套', 项目名称: '模考', 数量: 14 },
    ],
  };
  const r = apply(fresh(), patch);
  assert.match(publicationHoursIssue(r.doc), /少 2/);
  const { doc } = apply(r.doc, { 产品组成: [{ 项目名称: '讲评', 数量: 12 }] });
  assert.equal(publicationHoursIssue(doc), '');
  assert.equal(copy(doc).产品组成[2].数量, '14');
});

test('整份交回只改讲义名，旧名称仍指向原资料，旧课件其余不变', () => {
  const d = sample();
  const payload = copy(d);
  payload.课件资料[0].资料[1].名称 = '数列修订版';
  const { doc, impacts } = apply(d, payload);
  assert.deepEqual(doc.study, d.study);
  assert.equal(doc.overview.handouts[2].cols[0], '数列修订版');
  assert.equal(impacts.length, 2);
});
test('换缴费模式不静默清空已有报价，敏感值不影响校对码', () => {
  const d = sample();
  d.price.unit = '按小时';
  d.price.rows[0][0] = '890';
  const original = copy(d);
  d.price.rows[0][3] = '678';
  assert.deepEqual(copy(d), original);
  assert.throws(() => apply(d, { 师资与定价: { 缴费模式: '按人' } }), /切换/);
});

test('复制给老师同时带提问说明、清单核对和可原样解析的产品 JSON', () => {
  const doc = sample();
  doc.price.unit = '按小时';
  doc.price.rows[0] = ['890', '800', '700', '641.50'];
  doc.study.stages[1].cols[1] = '';
  const product = copy(doc);
  const message = teacherMessage(product);
  const [guide, json] = message.split('\n\n产品 JSON\n');
  assert(guide.startsWith(promptText));
  assert.match(guide, /讲义已列 2 项，复数、数列。清单齐了吗/);
  assert.match(guide, /「分章」使用「讲义」下的全部资料，以后新增的也会自动关联/);
  assert.match(guide, /「模考」逐份选用了.*试卷一/);
  assert.match(guide, /「模考」 → 预计时长/);
  assert.doesNotMatch(message, /641\.50|已有答案不用再问/);
  assert.equal(JSON.parse(json).师资与定价.教师档位.一档.底价, '700');
  assert.deepEqual(JSON.parse(json), copy(doc));
  assert.deepEqual(apply(doc, JSON.parse(json)).changes, []);
});
test('阶段材料说明选填，关联整类和逐份勾选都不催填，已有说明原样保留', () => {
  const doc = sample();
  const product = copy(doc);
  const [guide, json] = teacherMessage(product).split('\n\n产品 JSON\n');
  const stages = product.教学阶段.正课阶段;
  assert.deepEqual(
    stages.map((r) => r.使用材料),
    ['', ''],
  );
  assert.deepEqual(stages[0].关联类型, ['讲义']);
  assert.deepEqual(stages[1].关联资料, ['数列', '试卷一']);
  assert.deepEqual(JSON.parse(json), product);
  assert.doesNotMatch(guide.split('本次核对事项')[1], /使用材料|材料说明/);
  assert.match(guide, /「使用材料」是选填的材料说明/);
  const note = '只选前两题';
  const { doc: updated } = apply(doc, {
    校对码: product.校对码,
    教学阶段: { 正课阶段: [{ 阶段名称: '模考', 使用材料: note }] },
  });
  const multi = appendRun(updated, { id: 'a', name: '基础班', code: 'BASIC', num: '001' });
  const byRun = copy(multi).班别[0].教学阶段.正课阶段;
  assert.deepEqual(
    byRun.map((r) => r.使用材料),
    ['', note],
  );
  assert.deepEqual(apply(multi, copy(multi)).changes, []);
});
test('空白产品先问是否适用，多班别共同核对课件、分别确认阶段和项目', () => {
  const empty = teacherMessage(copy(fresh())).split('本次核对事项')[1].split('\n\n产品 JSON')[0];
  assert.match(empty, /老师待补资料（25 项）/);
  assert.match(empty, /课程概览 → 课件资料/);
  assert.match(empty, /这门课分几个教学阶段.*不分阶段可跳过/);
  assert.doesNotMatch(empty, /undefined|已列|课前安排/);
  let doc = appendRun(sample(), {
    id: 'a',
    name: '基础班',
    code: 'BASIC',
    num: '001',
  });
  doc = appendRun(doc, { id: 'b', name: '过 Con 班', code: 'CON', num: '002' }, 'a');
  const guide = teacherMessage(copy(doc)).split('\n\n产品 JSON')[0];
  assert.equal(guide.match(/讲义已列/g)?.length, 1);
  assert.match(guide, /单独核对「基础班」/);
  assert.match(guide, /单独核对「过 Con 班」/);
  assert.equal(guide.match(/阶段齐了吗/g)?.length, 2);
});

test('首次核对逐轮、逐档列全待补项，另列未确认的文字和已有清单', () => {
  const doc = sample();
  doc.study.stages.forEach((s) => (s.cols[1] = ''));
  doc.price.unit = '按小时';
  doc.price.rows.forEach((r, i) => (r[0] = String(100 + i)));
  doc.service.replay = '有效期一年，起算日尚待确认。';
  const product = copy(doc);
  product.师资与定价.教师档位.一档.底价 = '代补';
  const body = teacherMessage(product).split('本次核对事项')[1].split('\n\n产品 JSON')[0];
  const [gaps, review] = body.split('需要确认的内容');
  assert.equal((gaps.match(/→ 预计时长/g) || []).length, 2);
  for (const tier of ['一档', '二档', '三档']) {
    for (const key of ['优惠价', '底价']) assert(gaps.includes(tier + ' → ' + key));
  }
  assert.doesNotMatch(gaps, /最高对外价|起算日|别名|标识/);
  assert.match(review, /起算日尚待确认/);
  assert.match(review, /讲义已列 2 项/);
  assert.doesNotMatch(promptText, /每次只问一组相关问题，优先问/);
  assert.match(promptText, /第一条回复.*一次列全[\s\S]*跳过哪些/);
});

test('多班别和按人报价标明所属班别，自动合计、零、无不要求手填', () => {
  let doc = sample();
  doc.price.unit = '按人';
  doc.price.perPerson = ['100', '90', ''];
  doc = appendRun(doc, { id: 'a', name: '基础班', code: 'BASIC', num: '001' });
  doc = appendRun(doc, { id: 'b', name: '过 Con 班', code: 'CON', num: '002' }, 'a');
  const product = copy(doc);
  const [a, b] = product.班别;
  b.师资与定价.学生报价.底价 = '0';
  a.教学阶段.正课阶段[0]['授课合计（自动）'] = '待补';
  a.资料使用范围.可以公开 = '无';
  const gaps = teacherMessage(product).split('本次核对事项')[1].split('需要确认的内容')[0];
  assert.match(gaps, /基础班.*学生报价 → 底价/);
  assert.doesNotMatch(gaps, /过 Con 班.*学生报价 → 底价|教师档位|自动|基础班.*可以公开/);
  assert.match(gaps, /过 Con 班.*可以公开/);
});

test('一对一只添加模考和不计量的变式训练，跨两轮分配而不重复计算课时', () => {
  const d = sample();
  const rounds = ['首轮模考', '再测'];
  d.study.stages[1].cols[0] = rounds[0];
  const three = apply(d, { 教学阶段: { 正课阶段: [{ 阶段名称: rounds[1], 预计时长: '2–8' }] } }).doc;
  const base = copy(three);
  const prompt = teacherMessage(base).split('本次核对事项')[1];
  assert.match(promptText, /教师按需安排的讲评只写在教学阶段，不单列/);
  assert.match(prompt, /产品组成暂未添加。仅整理正文有依据的项目/);
  const { doc } = apply(three, {
    产品编号: base.产品编号,
    校对码: base.校对码,
    产品组成: [
      {
        项目名称: '模考',
        种类: '配套',
        单位: '次',
        提供方式: '赠送',
        计入课时: false,
        安排: '指定阶段',
        阶段分配: rounds.map((阶段, i) => ({ 阶段, 数量: i + 2 })),
      },
      {
        项目名称: '错题变式训练',
        种类: '配套',
        单位: '不计量',
        提供方式: '赠送',
        计入课时: false,
        安排: '指定阶段',
        阶段分配: rounds.map((阶段) => ({ 阶段 })),
        备注: '每道模考错题至少配 5 道同类变式题。',
      },
    ],
  });
  const product = copy(doc);
  assert.deepEqual(product.教学阶段, base.教学阶段);
  assert.equal(product.产品组成.length, 2);
  const [mock, practice] = product.产品组成;
  assert.equal(mock['合计（自动）'], '5');
  assert.deepEqual(
    practice.阶段分配,
    rounds.map((阶段) => ({ 阶段 })),
  );
  assert(!('数量' in practice) && !('合计（自动）' in practice));
  const [guide, json] = teacherMessage(product).split('\n\n产品 JSON\n');
  assert.match(guide, /产品组成已列模考、错题变式训练/);
  assert.match(guide, /配套服务或产品单独核对/);
  assert.match(guide, /即使整节课都用来讲卷，也不能据此拆课/);
  assert.doesNotMatch(guide, /正常课时|另排独立课时|只有一种正课/);
  assert.match(guide, /已填的次数和分配优先/);
  assert.match(guide, /不能按学生选考情况拆算/);
  assert.doesNotMatch(guide, /单卷|双卷|含计划|计划卷|计划出题/);
  assert.deepEqual(JSON.parse(json), product);
  assert.deepEqual(apply(doc, product).changes, []);
});

test('非一对一清单不带一对一专属提醒，也不把示例当作本课项目', () => {
  const d = fresh();
  d.info.format = '寒假班';
  d.info.stem = 'P-MATH-STEP-1VN-WINTER';
  const [review, json] = teacherMessage(copy(d)).split('本次核对事项')[1].split('\n\n产品 JSON\n');
  assert.doesNotMatch(review, /一对一|模考|变式训练|无需再列/);
  assert.deepEqual(JSON.parse(json).产品组成, []);
});

test('无论班型都按课时分配判断，保留已有拆分，示例不写进数据', () => {
  assert.match(promptText, /已分别分配的，列全所有子课程，包括正课/);
  for (const format of ['一对一', '寒假班']) {
    const d = fresh();
    d.info.format = format;
    if (format === '寒假班') d.info.stem = 'P-MATH-STEP-1VN-WINTER';
    const check = (doc) => {
      const product = copy(doc);
      const [review, json] = teacherMessage(product).split('本次核对事项')[1].split('产品 JSON');
      assert.deepEqual(JSON.parse(json), product);
      return review;
    };
    assert.match(teacherMessage(copy(d)), /按产品是否为不同课程分别分配课时判断/);
    assert.match(check(d), /产品组成暂未添加/);
    const { doc } = apply(d, {
      产品组成: [
        { 种类: '子课程', 项目名称: '正课', 数量: 40 },
        { 种类: '子课程', 项目名称: '模考讲评', 数量: 10 },
      ],
    });
    const review = check(doc);
    assert.match(review, /产品组成已列正课、模考讲评/);
    assert.match(review, /沿用已有子课程/);
    assert.doesNotMatch(review, /教师按需安排的讲评只写在教学阶段|48 小时/);
  }
});

test('复制给老师按实际内容提示，单独复制的通用说明不再带全部字段问法', () => {
  const doc = fresh();
  const hints = (d) => teacherMessage(copy(d)).slice(promptText.length).split('本次核对事项')[0];
  const full = fieldsBySection.fit.find(([k]) => k === 'foundation')[3];
  assert.doesNotMatch(promptText, /学生最好先学过什么|怎么试课/);
  assert(hints(doc).includes(full));
  assert.doesNotMatch(hints(doc), /试课安排|摸底测试/);
  doc.fit.foundation = '建议学过微积分。';
  doc.study.preclass = true;
  doc.study.trial = '免费试课 30 分钟';
  doc.service.replay = '有效期一年';
  doc.service.gift = '无';
  doc.usage.permit = '使用答卷前先取得授权。';
  const partial = hints(doc);
  assert.match(partial, /授权后使用（展示前要征得谁的同意、哪些信息要遮住）/);
  assert(!partial.includes(full));
  assert.match(partial, /建议基础（基础和时间投入）/);
  assert.match(partial, /试课安排（形式、时长、费用、反馈）/);
  assert.match(partial, /录播与回放说明（观看渠道、起算日、有效期）/);
  assert.match(partial, /可以公开.*公开时要注明什么/);
  assert.doesNotMatch(partial, /摸底测试|赠送服务|怎么试课|署名/);
  const original = copy(doc);
  const message = teacherMessage(original);
  assert.deepEqual(JSON.parse(message.split('\n\n产品 JSON\n')[1]), original);
  assert.match(message, /不能为了去重把已有服务改成“无”/);
  assert.match(message, /服务不计量不代表题库排除这些题/);
});

test('多个班别共用同一条填写问法，缺项仍能定位到班别', () => {
  let doc = appendRun(sample(), { id: 'a', name: '基础班', code: 'BASIC', num: '001' });
  doc = appendRun(doc, { id: 'b', name: '冲刺班', code: 'SPRINT', num: '002' }, 'a');
  const product = copy(doc);
  product.班别[0].产品定位.建议基础 = '已学微积分';
  const before = structuredClone(product);
  const guide = teacherMessage(product).split('\n\n产品 JSON\n')[0];
  assert.equal(guide.match(/学生最好先学过什么/g)?.length, 1);
  assert.match(guide, /冲刺班.*产品定位 → 建议基础/);
  assert.doesNotMatch(guide, /基础班.*产品定位 → 建议基础/);
  assert.deepEqual(before, product);
});

test('同一配题标准在两轮重复，只提示一次。确认整理后只改配套备注，阶段交付和分配不动', () => {
  const rule = '每道模考错题至少配 5 道同类变式题';
  const rounds = ['首轮模考', '再测与冲刺'];
  const { doc } = apply(fresh(), {
    教学阶段: {
      正课阶段: [
        { 阶段名称: rounds[0], 阶段交付: '逐题分析错因，' + rule + '。' },
        {
          阶段名称: rounds[1],
          阶段交付: '逐卷讲评，' + rule.replaceAll(' ', '') + '，并讲解巩固训练中的错题。',
        },
      ],
    },
    产品组成: [
      {
        项目名称: '变式训练',
        种类: '配套',
        单位: '不计量',
        提供方式: '赠送',
        计入课时: false,
        安排: '指定阶段',
        阶段分配: rounds.map((阶段) => ({ 阶段 })),
        备注: rule + '。',
      },
    ],
  });
  const original = copy(doc);
  const message = teacherMessage(original);
  assert.equal(message.match(/有相同表述/g)?.length, 1);
  assert.match(message, /「变式训练」备注与首轮模考的阶段交付、再测与冲刺的阶段交付/);
  assert.deepEqual(copy(doc), original);
  const adjusted = apply(doc, {
    教学阶段: {
      正课阶段: [
        { 阶段名称: rounds[0], 阶段交付: '逐题分析错因，安排「变式训练」。' },
        { 阶段名称: rounds[1], 阶段交付: '逐卷讲评，继续安排「变式训练」，并讲解巩固训练中的错题。' },
      ],
    },
  });
  assert.equal(adjusted.changes.length, 2);
  const { 标识, 项目名称 } = original.产品组成[0];
  const note = rule.replace('5', '8') + '。';
  const next = apply(adjusted.doc, { 产品组成: [{ 标识, 项目名称, 备注: note }] });
  assert.deepEqual(
    next.changes.map(({ field }) => field),
    ['产品组成 / 变式训练 / 备注'],
  );
  assert.deepEqual(copy(next.doc).教学阶段, copy(adjusted.doc).教学阶段);
  assert.deepEqual(copy(next.doc).产品组成[0], { ...original.产品组成[0], 备注: note });
  assert.doesNotMatch(teacherMessage(copy(next.doc)), /有相同表述|至少配 5 道/);
  const exception = apply(next.doc, {
    教学阶段: { 正课阶段: [{ 阶段名称: rounds[0], 阶段交付: rule + '。' }] },
  });
  assert.doesNotMatch(teacherMessage(copy(exception.doc)), /有相同表述/);
});

const needs = (d) => documentNeeds(d, tally(d));
const countMissing = (rows) => rows.filter((row) => !row.ask).length;

test('空白、未确定和已明确没有的选择分开，补录和手填都能恢复为有明细', () => {
  const d = fresh();
  assert.equal(countMissing(needs(d)), 25);
  assert.deepEqual(
    needs(d)
      .filter((r) => r.ask)
      .map((r) => r.g),
    ['study', 'courses'],
  );
  const partial = apply(d, {
    产品定位: { 目标学生: '具体年级待确认' },
    教学阶段: { 正课阶段: [] },
    产品组成: [],
  }).doc;
  assert.equal(countMissing(needs(partial)), 24);
  assert.equal(needs(partial).filter((r) => r.ask).length, 3);
  const confirmed = apply(d, { 教学阶段: { 不分阶段教学: true }, 无子课程或配套项目: true }).doc;
  assert.equal(needs(confirmed).filter((r) => r.ask).length, 0);
  assert.deepEqual(apply(confirmed, copy(confirmed)).doc, confirmed);
  const checks = teacherMessage(copy(confirmed)).split('本次核对事项')[1].split('产品 JSON')[0];
  assert.doesNotMatch(checks, /这门课分几个教学阶段|产品组成暂未添加|课前安排|材料说明/);
  const items = { 产品组成: [{ 项目名称: '模考', 种类: '配套', 数量: 0, 计入课时: false }] };
  const followed = apply(confirmed, { ...items, 教学阶段: { 正课阶段: [{ 阶段名称: '基础' }] } }).doc;
  assert.equal(followed.study.unsegmented, undefined);
  assert.equal(followed.courses.noItems, undefined);
  assert.equal(edited(confirmed, 'study', null, { stages: followed.study.stages }).unsegmented, undefined);
  assert.throws(() => apply(followed, { 教学阶段: { 不分阶段教学: true } }), /已有记录/);
  assert.throws(() => apply(followed, { 无子课程或配套项目: true }), /已有记录/);
  assert.equal(needs(followed).filter((r) => r.g === 'courses').length, 0);
});

test('各班别共用资料仅计一次，管理员的三档到手价只计入页面和导入预览', () => {
  const d = fresh();
  const a = appendRun(d, { id: 'a', name: '基础班', code: 'BASIC', num: '001' });
  const both = appendRun(a, { id: 'b', name: '过 Con 班', code: 'CON', num: '002' }, 'a');
  assert.deepEqual(
    reviewScopes(both).map((s) => countMissing(s.rows)),
    [24, 24, 1],
  );
  assert.match(teacherMessage(copy(both)), /老师待补资料（49 项）/);
  const withRates = apply(both, {
    班别: [
      { 班别代码: 'BASIC', 师资与定价: { 缴费模式: '按人' } },
      { 班别代码: 'CON', 师资与定价: { 缴费模式: '按小时' } },
    ],
  }).doc;
  const scopes = reviewScopes(withRates);
  assert.deepEqual(
    scopes.map((s) => countMissing(s.rows)),
    [26, 32, 4],
  );
  const message = teacherMessage(copy(withRates)).split('本次核对事项')[1].split('需要确认的内容')[0];
  assert.match(message, /老师待补资料（59 项）/);
  assert.equal(message.match(/各班别共用 → 课程概览 → 课件资料/g)?.length, 1);
  assert.doesNotMatch(message, /到手价/);
  const patch = {
    班别: [{ 班别代码: 'BASIC', 产品定位: { 建议基础: '无' } }],
    校对码: copy(withRates).校对码,
  };
  const { doc, changes } = apply(withRates, patch);
  assert.equal(changes.length, 1);
  assert.deepEqual(
    reviewScopes(doc).map((s) => countMissing(s.rows)),
    [25, 32, 4],
  );
  assert.match(teacherMessage(copy(doc)), /老师待补资料（58 项）/);
});

test('旧格式校对码仍只允许补回对应版本的资料', () => {
  const d = fresh();
  d.fit.focus = '证明';
  // 7cc6180 导出的未分阶段产品。
  const patch = { 校对码: '478675', 产品定位: { 建议基础: '微积分' } };
  assert.equal(apply(d, patch).doc.fit.foundation, '微积分');
  d.fit.focus = '已修改目标';
  assert.throws(() => apply(d, patch), /复制后产品内容已变化/);
});
