import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import { startPostgresFixture } from './postgres.fixture';
import { organizationAccounts } from './organization.fixture';
import { respondToBusinessConfirm, settleBusinessUI } from './business-confirm.helper';
import { chromium } from './playwright.mjs';
import { support } from '../src/components/products/composition.js';
import { courseProduct, productVersion, productYear, productCodeOption } from '../src/db/schema';
const dir = process.env.PRODUCT_DIR!;
await mkdir(dir, { recursive: true });
const accounts = [
  ...organizationAccounts,
  { ...organizationAccounts[0], username: 'otheradmin', name: '测试部门管理员' },
];
const fixture = await startPostgresFixture({
  accounts,
  overviewUsers: accounts.slice(0, 2).map((a) => a.username),
  entry: process.env.ORG_ENTRY,
});
const { db, baseURL } = fixture;
const browser = await chromium.launch({ headless: true, executablePath: process.env.PRODUCT_CHROMIUM });
const context = await browser.newContext({
  baseURL,
  locale: 'zh-CN',
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const route = '/business/overview/manage';
const api = '/api/products';
const errors: string[] = [];
page.on('pageerror', (error: Error) => {
  errors.push(error.message);
  console.error(error.message);
});
page.on('console', (m: any) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 180));
});
page.setDefaultTimeout(6500);
const pane = page.locator('#product-pane');
const dialog = page.locator('#product-secondary');
const rows = page.locator('.pc-row');
const button = (name: string, scope = page) => scope.getByRole('button', { name, exact: true });
const click = (name: string, scope = page) => button(name, scope).click();
const confirm = (yes = true) => respondToBusinessConfirm(page, yes);
async function shot(name: string) {
  await settleBusinessUI(page);
  await page.screenshot({ path: dir + '/' + name + '.png' });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    '页面横向溢出 ' + name,
  );
}
async function checkProfileLayout() {
  const result = await pane.evaluate((root: HTMLElement) => {
    const actions = Array.from(root.querySelectorAll('.dialog-head .pc-btn')).filter(
      (n) => n.getBoundingClientRect().height > 0,
    );
    const fields = Array.from(root.querySelectorAll('.pc-fields > *'));
    const header = root.querySelector('.pc-section-head')!;
    const positions = fields.map((field) => field.getBoundingClientRect());
    const actionsRight = Array.from(header.querySelectorAll('button')).at(-1)!.getBoundingClientRect();
    return {
      border: actions.every(
        (n) =>
          getComputedStyle(n).borderTopStyle === 'solid' &&
          parseFloat(getComputedStyle(n).borderTopWidth) > 0,
      ),
      right: Math.abs(actionsRight.right - header.getBoundingClientRect().right) < 2,
      toolbar: actions.map((n) => n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2),
      labels: fields.map((n) =>
        (n.querySelector(':scope > label:not(.pc-check)') ?? n).firstChild!.textContent!.trim(),
      ),
      rows: positions.map((r) => Math.round(r.top - positions[0].top)),
      aligned: [0, 3].every((col, i) => Math.abs(positions[col].left - positions[i + 4].left) < 1),
      width: innerWidth,
    };
  });
  assert(result.border && result.right, JSON.stringify(result));
  assert.deepEqual(result.labels, ['学科', '课程系列', '班型', '产品编号', '别名', '负责人']);
  if (result.width >= 1440) {
    assert(
      Math.max(...result.toolbar) - Math.min(...result.toolbar) <= 2 && result.aligned,
      JSON.stringify(result),
    );
    assert.deepEqual(result.rows, [0, 0, 0, 0, result.rows[5], result.rows[5]]);
    assert(result.rows[5] > 0);
  }
}
const login = async (index: number) => {
  const ctx = index === 0 ? context : await browser.newContext({ baseURL });
  assert(
    (
      await ctx.request.post('/api/auth/sign-in/username', {
        headers: { Origin: baseURL },
        data: accounts[index],
      })
    ).ok(),
  );
  return ctx.request;
};
try {
  // 隔离库用生成结构启动，在空的产品表上重放正式增量和初始档案。
  await db.execute(
    sql.raw(
      'drop table product_draft,product_code_option, product_version,course_product,product_year,product_rule',
    ),
  );
  for (const filename of [
    '0069_product_catalog',
    '0070_product_code_options',
    '0071_product_documents',
    '0072_product_class_plans',
    '0073_product_visibility',
  ]) {
    const migration = await readFile(new URL('../drizzle/' + filename + '.sql', import.meta.url), 'utf8');
    for (const part of migration.split('--> statement-breakpoint')) await db.execute(sql.raw(part));
  }
  assert.equal((await db.select().from(productCodeOption)).length, 10);
  assert.equal((await db.select().from(courseProduct)).length, 1);
  assert.equal((await context.request.get(api)).status(), 401);
  const [admin, second, employee, ordinary] = await Promise.all([0, 1, 2, 3].map(login));
  // 旧产品留有原稿，打开和保存草稿时都不应将它发给浏览器。
  const [initialProduct] = await db.select({ id: courseProduct.id }).from(courseProduct);
  const documentUrl = api + '?document=1&id=' + initialProduct.id;
  const initialDoc = await (await admin.get(documentUrl)).json();
  const storedSource = initialDoc.history[0].value;
  await db
    .update(courseProduct)
    .set({ sourceDocument: storedSource })
    .where(eq(courseProduct.id, initialProduct.id));
  const reopened = await (await admin.get(documentUrl)).json();
  assert(!Object.hasOwn(reopened, 'source'));
  assert.deepEqual(reopened.history, initialDoc.history);
  for (const denied of [employee, ordinary]) {
    assert.equal((await denied.get(route)).status(), 403);
    assert.equal((await denied.get(api)).status(), 403);
    assert.equal((await denied.get(api + '?composition')).status(), 403);
    assert.equal(
      (await denied.post(api, { headers: { Origin: baseURL }, data: { kind: 'year', year: 2030 } })).status(),
      403,
    );
  }
  assert.equal(
    (
      await admin.post(api, {
        headers: { Origin: 'https://example.org' },
        data: { kind: 'year', year: 2030 },
      })
    ).status(),
    403,
  );
  await page.goto(route);
  await rows.first().waitFor();
  await shot('catalog');
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /P-MATH-STEP-1V1-2027/);
  const yearToggle = page.locator('.pc-yearbar .pc-toggle').first();
  await yearToggle.hover();
  await page.mouse.down();
  await shot('year-press');
  await page.mouse.up();
  await yearToggle.press('Enter');
  await rows.waitFor();
  await click('填写说明');
  const guide = pane.locator('.pc-guide');
  await guide.getByText('第 1 步', { exact: false }).waitFor();
  await shot('guide-fields');
  assert.equal(await guide.locator('table tbody tr').count(), 10);
  for (const name of ['寒假班', '暑假班', '冲刺班', '一对一', '多对一', '小班']) {
    const tr = guide.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    assert.match(await tr.innerText(), /1VN|1V1|NV1/);
  }
  await guide.locator('table').last().scrollIntoViewIfNeeded();
  await shot('guide-tables');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('guide-390');
  assert(await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('下一步 · 班别档案', guide);
  await shot('guide-classes');
  await click('下一步 · 产品定位', guide);
  await shot('guide-fit');
  await guide.locator('nav').getByText('师资与定价').click();
  await guide.getByText('教师成本怎么算？').waitFor();
  await shot('guide-cost');
  await click('JSON 与 AI 提问', guide);
  const compositionHelp = guide.getByRole('heading', { name: '怎么整理产品组成' });
  await compositionHelp.scrollIntoViewIfNeeded();
  assert.match(await guide.innerText(), /已分别分配的，列全所有子课程，包括正课/);
  await shot('guide-composition-prompt');
  await click('操作与注意事项', guide);
  await pane.getByText('添加班别和改名').waitFor();
  await shot('guide');
  await pane.locator('.pc-close').hover();
  await page.mouse.down();
  await shot('close-press');
  await page.mouse.up();
  await pane.waitFor({ state: 'hidden' });
  await page.route(
    '**/api/products?document=1*',
    (req: any) => req.fulfill({ status: 503, json: { message: '读取失败' } }),
    { times: 1 },
  );
  await rows.click();
  await pane.getByText('产品读取失败，请重试。').waitFor();
  await shot('loading-error');
  let release!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/products?document=1*',
    async (req: any) => {
      await pause;
      await req.continue();
    },
    { times: 1 },
  );
  await click('重试', pane);
  await pane.getByText('正在读取产品档案…').waitFor();
  await shot('loading');
  const before = await pane.boundingBox();
  const cross = await pane.locator('.pc-close').boundingBox();
  const toolsBefore = await pane.locator('.tools-menu .drop-trigger').boundingBox();
  release();
  const block = (g: string) => pane.locator('#block-' + g);
  const edit = (g: string) => click('编辑', block(g));
  const menu = async (name: string) => {
    await click('更多', pane);
    await click(name, pane);
  };
  const persist = async (fn: () => Promise<any>) => {
    const res = page.waitForResponse((r: any) => r.url().endsWith(api) && r.request().method() === 'POST', {
      timeout: 7000,
    });
    await fn();
    const v = await res;
    if (!v.ok()) throw Error(await v.text());
    await settleBusinessUI(page);
    return (await v.json()).editor;
  };
  const save = (g: string) => persist(() => click('保存草稿', block(g)));
  const publish = () => persist(() => click('更新版本', pane));
  const study = block('study');
  const emptyStudy = study.getByText('是否分阶段教学？', { exact: true });
  const addPreclass = button('添加课前安排（选填）', study);
  await emptyStudy.waitFor();
  const rail = pane.locator('.mother aside');
  assert.equal(await pane.getByText('显示资料来源').count(), 0);
  const dotKey = rail.locator('.doc-key');
  const infoDot = button('产品档案', rail).locator('.doc-dot');
  assert.equal(await dotKey.count(), 0);
  assert(await rail.getByText('数字表示待补项数').isVisible());
  assert.doesNotMatch(await study.innerText(), /课前安排|待添加|正课阶段/);
  await shot('profile');
  assert.deepEqual(await pane.boundingBox(), before);
  assert.deepEqual(await pane.locator('.pc-close').boundingBox(), cross);
  assert.deepEqual(await pane.locator('.tools-menu .drop-trigger').boundingBox(), toolsBefore);
  assert.equal(await pane.locator('.pc-facts strong').count(), 5);
  assert.equal(await block('price').locator('.doc-summary').innerText(), '缴费模式、收款方式、收费规则');
  await edit('info');
  await shot('edit');
  await checkProfileLayout();
  const restore = button('恢复自动编号', pane.locator('.pc-number'));
  assert.equal(await button('恢复自动编号', pane).count(), 0);
  assert.equal(await pane.getByText(/编号末尾|课程系列和班型决定/).count(), 0);
  const firstOwner = pane.getByRole('checkbox').first();
  await pane.locator('#pc-series').focus();
  for (const field of [
    pane.getByRole('combobox', { name: '班型', exact: true }),
    pane.locator('#pc-stem'),
    pane.getByLabel('别名'),

    firstOwner,
  ]) {
    await page.keyboard.press('Tab');
    assert(await field.evaluate((el: HTMLElement) => el === document.activeElement));
  }
  await pane.getByLabel('别名').fill('取消的输入');
  assert(await block('info').getByText('未保存', { exact: true }).isVisible());
  assert.equal(await infoDot.getAttribute('title'), '未保存');
  assert.equal(await infoDot.getAttribute('data-saved'), null);
  assert(await dotKey.getByText('未保存').isVisible());
  assert(await dotKey.getByText('草稿未生效').isVisible());
  await click('取消', pane);
  assert.equal(await dotKey.count(), 0);
  await edit('info');
  assert.equal(await pane.getByLabel('别名').inputValue(), '');
  assert.equal(await pane.locator('input[type=checkbox]').count(), 2);
  await pane.getByLabel('别名').fill('隔离试填');
  await pane.locator('input[type=checkbox]').first().check();
  await pane.locator('input[type=checkbox]').last().check();
  await menu('填写说明');
  await dialog.locator('.pc-guide table').first().waitFor();
  await click('关闭', dialog);
  for (const name of ['前端阅读版', '销售阅读版', '产品母文档']) {
    await click('切换阅读视角', pane);
    await click(name, pane);
  }
  await settleBusinessUI(page);
  await pane.getByLabel('别名').focus();
  await page.keyboard.press('Escape');
  await confirm(false);
  assert.equal(await pane.getByLabel('别名').inputValue(), '隔离试填');

  let doc = await persist(() => page.keyboard.press('Control+s'));
  assert.equal(doc.revision, 10);
  assert.equal(doc.draft.info.alias, '隔离试填');
  assert(!Object.hasOwn(doc, 'source'));
  const [retained] = await db
    .select({ source: courseProduct.sourceDocument })
    .from(courseProduct)
    .where(eq(courseProduct.id, initialProduct.id));
  assert.deepEqual(retained.source, storedSource);
  assert.equal(await infoDot.getAttribute('title'), '草稿未生效');
  assert.equal(await infoDot.getAttribute('data-saved'), 'true');
  await shot('legend-draft');
  assert(await button('上线产品', pane).isDisabled());
  const blocked = await second.post(api, {
    headers: { Origin: baseURL },
    data: {
      kind: 'visibility',
      previousVisibility: doc.visibility,
      visibility: '已上线',
      id: doc.id,
      token: doc.token,
      revision: doc.revision,
    },
  });
  assert.equal(blocked.status(), 409);
  assert.match(await blocked.text(), /更新版本/);
  await page.reload();
  await rows.first().click();
  await block('info').getByText('隔离试填').waitFor();
  await click('查看生效版', pane);
  assert.equal(await dotKey.count(), 0);
  assert(!(await pane.getByText('隔离试填').count()));
  await click('回到草稿', pane);
  assert(await dotKey.isVisible());
  doc = await publish();
  assert.equal(await dotKey.count(), 0);
  assert.equal(doc.revision, 11);
  await menu('版本记录');
  await dialog
    .getByText(/首次建档/)
    .first()
    .waitFor();
  await shot('history');
  await click('恢复为草稿', dialog);
  await persist(() => confirm());
  await dialog.waitFor({ state: 'hidden' });
  doc = await publish();
  assert.equal(doc.revision, 12);
  assert.equal(doc.details.alias, '');
  assert(await button('上线产品', pane).isEnabled());
  await click('上线产品', pane);
  doc = await persist(() => confirm());
  assert.equal(doc.visibility, '已上线');
  const parent = doc;
  await menu('复制到其他年份');
  await shot('copy-single');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('copy-narrow');
  assert(await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1440, height: 900 });
  assert(
    await pane.locator('.cp-id input').evaluate((e: HTMLInputElement) => e.scrollWidth <= e.clientWidth),
  );
  doc = await persist(() => click('确认复制', pane));
  assert.equal(doc.year, 2028);
  assert.equal(doc.revision, parent.revision);
  assert.equal(doc.visibility, parent.visibility);
  assert.deepEqual(doc.history, parent.history);
  await pane.waitFor({ state: 'hidden' });
  await page.reload();
  assert.equal(await rows.count(), 2);
  const copiedRow = rows.filter({ hasText: '1V1-2028' });
  await copiedRow.hover();
  await page.mouse.down();
  await page.mouse.move(680, 450, { steps: 10 });
  await page.locator('.trash-square').waitFor();
  const trash = await page.locator('.trash-square').boundingBox();
  await page.mouse.move(trash.x + trash.width / 2, trash.y + trash.height / 2, { steps: 12 });
  await page.mouse.move(trash.x + trash.width / 2 + 1, trash.y + trash.height / 2);
  await page.locator('.trash-square[data-hover=true]').waitFor();
  await shot('trash');
  await page.mouse.up();
  await page.locator('[data-undo]').waitFor();
  assert.equal(await copiedRow.count(), 0);
  const yearNow = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric' }).format(new Date()),
  );
  if (![yearNow, yearNow + 1].includes(2028))
    assert.equal(await page.locator('[data-year="2028"]').count(), 0);
  await page.screenshot({ path: dir + '/undo.png' });
  await click('撤销');
  await copiedRow.waitFor();
  assert.match(await copiedRow.innerText(), /已上线/);
  assert((await (await second.get(route)).text()).includes('P-MATH-STEP-1V1-2028'));
  await click('新增年度');
  await shot('add-year');
  await click('新增年度', pane);
  await pane.waitFor({ state: 'hidden' });
  await page.locator('.pc-year').first().getByText('2029 年').waitFor();
  await page.locator('.pc-year').last().getByText('＋ 新增产品').click();
  await click('取消', pane);
  await pane.waitFor({ state: 'hidden' });
  await click('编号对应表');
  await shot('rules');
  assert.match(await pane.locator('.dialog-head small').innerText(), /1VN 表示一对多.*NV1 表示多对一.*年份/);
  const formatList = pane.locator('section[aria-label="班型对应编号"]');
  assert.equal(await formatList.locator('button').count(), 7);
  const interviewRow = pane.locator('.pc-rules>div').filter({ hasText: '牛剑数学面试课' });
  await interviewRow.getByRole('button').click();
  await pane.getByLabel('英文编号', { exact: true }).fill('TEST-INTERVIEW');
  await click('保存', pane);
  await pane.getByText('TEST-INTERVIEW', { exact: true }).waitFor();
  await interviewRow.getByRole('button').click();
  await pane.getByLabel('英文编号', { exact: true }).fill('INTERVIEW');
  await click('保存', pane);
  await pane.getByText('INTERVIEW', { exact: true }).waitFor();
  await pane.getByLabel('筛选班型或英文编号').fill('寒假');
  assert.equal(await formatList.locator('.pc-rules button').count(), 1);
  await click('＋ 新增班型');
  await pane.getByLabel('班型', { exact: true }).fill('测试班');
  await pane.getByLabel('英文编号', { exact: true }).fill('1vn test');
  await click('保存', pane);
  await pane.getByText('1VN-TEST', { exact: true }).waitFor();
  await pane.locator('.pc-rules>div').filter({ hasText: '测试班' }).getByRole('button').click();
  await shot('rule-edit');
  await pane.getByLabel('英文编号', { exact: true }).fill('1VN-TEST2');
  await click('保存', pane);
  await pane.getByText('1VN-TEST2', { exact: true }).waitFor();
  await click('返回', pane);
  await page.locator('.pc-year').last().getByText('＋ 新增产品').click();
  const choose = async (name: string, label: string) =>
    pane.getByRole('combobox', { name, exact: true }).selectOption({ label });
  const countInput = pane.getByLabel('计划开班数', { exact: true });
  for (const name of ['一对一', '多对一', '小班', '寒假班', '暑假班', '冲刺班']) {
    await choose('班型', name);
    assert.equal(await countInput.count(), 0);
  }
  await choose('班型', '测试班');
  await choose('课程系列', 'ESAT');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-ESAT-1VN-TEST2');
  await choose('课程系列', '牛剑数学面试课');
  await choose('班型', '多对一');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-INTERVIEW-NV1');
  await choose('班型', '冲刺班');
  await choose('课程系列', 'TMUA');
  assert.equal(await pane.locator('.dialog-head h2').innerText(), 'TMUA 冲刺班');
  const checkStem = () =>
    pane.locator('#pc-stem').evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth + 1);
  assert(await checkStem(), '长编号应当完整显示');
  await page.setViewportSize({ width: 1024, height: 900 });
  assert(await checkStem(), '窄桌面下的长编号应当完整显示');
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await pane.locator('input[readonly]').count(), 0);
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-TMUA-1VN-SPRINT');
  await choose('课程系列', 'STEP');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  await pane.getByRole('combobox', { name: '班型' }).selectOption({ label: '冲刺班' });
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  await settleBusinessUI(page);
  const autoBox = await pane.locator('#pc-stem').boundingBox();
  await pane.locator('#pc-stem').fill('P-MATH-STEP-1VN-CUSTOM');
  assert.deepEqual(await pane.locator('#pc-stem').boundingBox(), autoBox);
  const labelBox = await pane.locator('label[for=pc-stem]').boundingBox();
  const restoreBox = await restore.boundingBox();
  const numberBox = await pane.locator('#pc-stem').boundingBox();
  assert(Math.abs(restoreBox.y + restoreBox.height / 2 - labelBox.y - labelBox.height / 2) < 2);
  const fieldBox = await pane.locator('.pc-number').boundingBox();
  const rightGap = fieldBox.x + fieldBox.width - (restoreBox.x + restoreBox.width);
  assert(rightGap >= 0 && rightGap <= 22);
  assert(restoreBox.y + restoreBox.height <= numberBox.y && (await checkStem()));
  await pane.locator('#pc-stem').fill('custom-code');
  await choose('课程系列', 'TMUA');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'CUSTOM-CODE');
  await choose('课程系列', 'STEP');
  assert(await restore.isVisible());
  await pane.locator('#pc-stem').focus();
  await page.keyboard.press('Tab');
  assert(await restore.evaluate((el: HTMLElement) => el === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await restore.count(), 0);
  assert(await pane.locator('#pc-stem').evaluate((el: HTMLElement) => el === document.activeElement));
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  await shot('profile-new');
  await page.route(
    '**/api/products',
    async (r: any) => r.fulfill({ status: 503, json: { message: '暂时无法保存' } }),
    { times: 1 },
  );
  await click('建立档案', pane);
  await pane.getByText('暂时无法保存').waitFor();
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  doc = await persist(() => click('建立档案', pane));
  assert.equal(doc.revision, 10);
  await emptyStudy.waitFor();
  await study.scrollIntoViewIfNeeded();
  await shot('study-empty');
  await button('编辑', study).press('Enter');
  assert(await addPreclass.isVisible());
  assert.doesNotMatch(await study.innerText(), /待添加|正课阶段/);
  await shot('study-edit-empty');
  const gaps = pane.locator('.extra-btn');
  assert.equal(await gaps.locator('strong').innerText(), '25 项');
  await gaps.click();
  const needs = dialog.locator('.doc-rows button');
  await needs.first().waitFor();
  assert.equal(await needs.count(), 25);
  assert.equal(await needs.filter({ hasText: '课件资料' }).count(), 1);
  await dialog.locator('.doc-filters button').filter({ hasText: '待确认' }).click();
  assert.equal(await needs.count(), 2);
  await needs.filter({ hasText: '教学阶段' }).click();
  await study.locator('[aria-label="添加教学阶段"]:focus').waitFor();
  await click('不分阶段教学', study);
  assert.equal(await pane.locator('.doc-questions').innerText(), '另有 1 项待确认');
  assert.equal(await gaps.locator('strong').innerText(), '25 项');
  await click('添加教学阶段', study);
  await study.getByLabel('阶段1阶段名称').fill('分章学习');
  await addPreclass.press('Enter');
  await study.getByLabel('试课安排').fill('讲解一道题');
  await click('取消', study);
  await emptyStudy.waitFor();
  assert.doesNotMatch(await study.innerText(), /课前安排|分章学习|讲解一道题/);
  await edit('study');
  await addPreclass.click();
  await save('study');
  await emptyStudy.waitFor();
  assert.doesNotMatch(await study.innerText(), /课前安排/);
  await edit('study');
  await pane.getByLabel('摸底测试').fill('入学摸底');
  await edit('overview');
  await block('overview').getByRole('radio', { name: '区间' }).check();
  await pane.getByLabel('时长区间起点').fill('20');
  await pane.getByLabel('时长区间终点').fill('60');
  assert.equal(
    await block('overview')
      .getByLabel(/开课时间|结课时间/)
      .count(),
    0,
  );
  await block('overview')
    .getByLabel('排课原则')
    .fill('正课和作业讲评穿插进行，课后安排模考。\n每周频次和具体时段由师生协商。');
  await block('overview').scrollIntoViewIfNeeded();
  await shot('duration');
  async function aligned(scope: any, labels: string[]) {
    const y = await Promise.all(
      labels.map(async (l) => (await scope.getByLabel(l, { exact: true }).boundingBox()).y),
    );
    assert(Math.max(...y) - Math.min(...y) < 4, labels.join('/') + ': ' + y.join(','));
  }
  await aligned(block('overview'), ['时长区间起点', '时长区间终点']);
  doc = await save('study');
  assert.equal(doc.draft.study.test, '入学摸底');
  const prep = study.locator('.prep .seq-toggle');
  assert.equal(await prep.getAttribute('aria-expanded'), 'false');
  assert.match(await prep.innerText(), /摸底测试/);
  assert.equal(await button('全部展开', study).count(), 0);
  await prep.press('Enter');
  await settleBusinessUI(page);
  assert.match(await study.innerText(), /入学摸底/);
  assert.doesNotMatch(await study.innerText(), /第 0 阶段|试课安排|添加课前安排|尚未填写/);
  await study.scrollIntoViewIfNeeded();
  await shot('study-preclass');
  assert.equal(doc.draft.overview.start, '');
  await save('overview');
  assert.doesNotMatch(await pane.innerText(), /本地示例草稿|验收画面/);
  assert.match(await pane.innerText(), /草稿已保存/);
  await click('添加班别', pane);
  await dialog.getByLabel('班别名称').fill('基础班');
  await dialog.getByLabel('班别代码').fill('basic');
  await shot('class-first');
  doc = await persist(() => click('建立首个班别', dialog));

  assert.equal(doc.draft.runs[0].code, 'BASIC');
  await dialog.waitFor({ state: 'hidden' });
  await click('添加班别', pane);
  await dialog.getByLabel('班别名称').fill('过 Con 班');
  await dialog.getByLabel('班别代码').fill('CON');
  await dialog.getByLabel('班别代码').fill('BASIC');
  await click('复制并添加', dialog);
  await dialog.getByText(/已使用/).waitFor();
  await dialog.getByLabel('班别代码').fill('CON');
  await shot('class-next');
  doc = await persist(() => click('复制并添加', dialog));
  await dialog.waitFor({ state: 'hidden' });
  const facts = block('runs');
  assert.equal(await countInput.count(), 0);
  await edit('runs');
  await settleBusinessUI(page);
  await facts.getByLabel('班别名称').fill('过 Con 新班');
  doc = await save('runs');
  assert.equal(doc.draft.runs[1].num, '002');
  assert.equal(doc.draft.runs[1].name, '过 Con 新班');
  assert.equal(await facts.getByText(/开课时间|结课时间/).count(), 0);
  await edit('price');
  assert.equal(await block('price').getByLabel('缴费模式').inputValue(), '');
  await block('price').getByLabel('缴费模式').selectOption('按人');
  await block('price').getByLabel('最高对外价', { exact: true }).fill('100');
  await block('price').getByLabel('一档教师到手价', { exact: true }).fill('20');
  const pricing = block('price');
  await click('添加购买方案', pricing);
  const extra = pricing.locator('.wp-plan').nth(1);
  await extra.getByLabel('方案 2 方案名称').fill('部分课程');
  for (const label of ['最高对外价', '优惠价', '底价'])
    assert.equal(await extra.getByLabel('方案 2 ' + label).inputValue(), '');
  await extra.getByLabel('方案 2 最高对外价').fill('80');
  await extra.getByLabel('方案 2 优惠价').fill('70');
  await extra.getByLabel('方案 2 底价').fill('65');
  assert.match(await extra.innerText(), /低 20/);
  await pricing.getByLabel('最高对外价', { exact: true }).fill('105');
  assert.match(await extra.innerText(), /低 25/);
  await pricing.getByLabel('最高对外价', { exact: true }).fill('100');
  await shot('price');
  doc = await save('price');
  assert.deepEqual(doc.draft.price.byRun[doc.draft.runs[1].id].plans[0].quote, ['80', '70', '65']);
  await edit('price');
  await pricing.getByLabel('缴费模式').selectOption('按小时');
  await confirm();
  assert.equal(await pricing.getByText('添加购买方案').count(), 0);
  await click('取消', pricing);
  assert.match(await pricing.innerText(), /部分课程/);
  assert.equal(doc.draft.price.pay[0], '20');
  await pane.locator('[data-num="001"]').click();
  await facts.getByText('基础班', { exact: true }).waitFor();
  await edit('info');
  await shot('class-edit');
  assert.equal(await countInput.count(), 0);
  await click('取消', block('info'));
  await edit('price');
  await block('price').getByLabel('缴费模式').selectOption('按人按小时');
  assert.equal(await pricing.getByText('添加购买方案').count(), 0);
  assert.equal(await block('price').getByLabel('一档教师到手价').inputValue(), '20');
  await block('price').getByLabel('一档最高对外价').fill('100');
  doc = await save('price');
  assert.equal(doc.draft.price.byRun[doc.draft.runs[0].id].unit, '按人按小时');
  assert.equal(doc.draft.price.byRun[doc.draft.runs[1].id].perPerson[0], '100');
  await edit('price');
  await block('price').getByLabel('缴费模式').selectOption('按小时');
  await confirm();
  assert.equal(await block('price').getByLabel('一档教师到手价').inputValue(), '20');
  await block('price').getByLabel('一档最高对外价').fill('100');
  await block('price').getByLabel('一档优惠价').fill('110');
  await click('保存草稿', block('price'));
  await pane
    .locator('output')
    .getByText(/优惠价不能/)
    .waitFor();
  await block('price').getByLabel('一档优惠价').fill('80');
  const cycle = block('price').getByLabel('收款方式'),
    bill = block('price').getByLabel('收费规则');
  await cycle.selectOption('按月预缴');
  await bill.fill('月底预缴');
  await cycle.selectOption('一次性收款');
  assert.equal(await bill.inputValue(), '');
  assert.equal(await block('price').getByLabel('一档优惠价').inputValue(), '80');
  assert(!/基础价/.test(await block('price').innerText()));
  await shot('price-hour');
  await save('price');
  await edit('study');
  await click('移除课前安排', block('study'));
  await confirm();
  await save('study');
  await emptyStudy.waitFor();
  doc = await publish();
  assert.equal(doc.revision, 11);
  assert(!doc.history[0].value.study.byRun[doc.history[0].value.runs[0].id].preclass);
  assert(doc.history[0].value.study.byRun[doc.history[0].value.runs[1].id].preclass);
  await shot('batches');
  const sprintLive = doc.history[0].value;

  await click('返回目录', pane);
  const source = page.locator('[data-year="2027"] .pc-row').first();
  const yearHead = (year: number) => page.locator('[data-year="' + year + '"] .pc-yearbar');
  await source.dragTo(yearHead(2028));
  assert.equal(await pane.getByLabel('目标年度').inputValue(), '2028');
  assert(await button('确认复制', pane).isDisabled());
  await click('返回', pane);
  await pane.waitFor({ state: 'hidden' });
  await yearHead(2029).locator('.pc-toggle').click();
  await settleBusinessUI(page);
  await source.hover();
  await page.mouse.down();
  await page.waitForTimeout(350);
  const dest = await yearHead(2029).boundingBox();
  await page.mouse.move(dest.x + 100, dest.y + 30, { steps: 14 });
  await page.mouse.move(dest.x + 105, dest.y + 30);
  await page.locator('[data-year="2029"][data-drop=over]').waitFor();
  await shot('drag');
  await page.mouse.up();
  assert.equal(await pane.getByLabel('目标年度').inputValue(), '2029');
  await shot('drag-confirm');
  await pane.getByLabel('目标年度').fill('2032');
  await click('确认复制', pane);
  await pane.waitFor({ state: 'hidden' });
  await yearHead(2029).locator('.pc-toggle').click();
  await pane.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.pc-year').first().locator('.pc-row').count(), 1);
  await page.locator('.pc-year').last().getByText('复制到其他年份').click();
  await pane.getByText(/全选/).click();
  await shot('conflict');
  assert(await button('复制所选 2 个产品', pane).isDisabled());
  await pane.getByLabel('目标年度').fill('2029');
  await shot('copy-batch');
  await click('复制所选 2 个产品');
  await pane.waitFor({ state: 'hidden' });
  assert.equal(await rows.count(), 6);
  await shot('years');
  const [fromYear] = await db
    .select()
    .from(courseProduct)
    .where(sql`code='P-MATH-STEP-1VN-SPRINT-2029'`);
  assert.deepEqual(
    (await (await admin.get(api + '?document&id=' + fromYear.id)).json()).history[0].value,
    sprintLive,
  );
  await page.locator('.pc-year').nth(1).locator('.pc-series .pc-toggle').click();
  await page.waitForTimeout(105);
  await page.screenshot({ path: dir + '/folding.png' });
  await shot('collapsed');
  await page.locator('.pc-year').nth(1).locator('.pc-series .pc-toggle').click({ clickCount: 2, delay: 35 });
  await page.getByLabel('搜索产品').fill('sprint');
  await settleBusinessUI(page);
  assert.equal(await page.locator('.pc-row:visible').count(), 2);
  await click('清除筛选');
  for (const width of [1920, 2560, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
    await shot('catalog-' + width);
    await rows.first().click();
    await block('info').waitFor();
    await shot('profile-' + width);
    await edit('info');
    await shot('edit-' + width);
    if (width >= 1024) await checkProfileLayout();
    assert(
      await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
      '档案横向溢出 ' + width,
    );
    await click('关闭', pane);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[data-company-nav=organization]').click();
  await page.locator('.business-toolbar__title strong').filter({ hasText: '组织架构' }).waitFor();
  await page.goBack();
  await rows.first().waitFor();
  await rows.first().focus();
  await page.keyboard.press('Enter');
  await pane.waitFor();
  await page.keyboard.press('Escape');
  await pane.waitFor({ state: 'hidden' });
  const [seed] = await db
    .select()
    .from(courseProduct)
    .where(sql`code='P-MATH-STEP-1V1-2027'`);
  assert.equal(seed.revision, 12);

  const post = (data: unknown, client = admin) => client.post(api, { data, headers: { Origin: baseURL } });
  const [winter] = await db
    .select()
    .from(productCodeOption)
    .where(sql`name='寒假班'`);
  const winterInfo = {
    ...sprintLive.info,
    format: winter.name,
    ruleId: winter.id,
    stem: 'P-MATH-STEP-1VN-WINTER',
  };
  const fresh = (await (await post({ kind: 'create', year: 2027, info: winterInfo })).json()).editor;
  // 旧档案未填英文代码，验证兼容读取、合班时长和独立的子课程报价。
  const sample = structuredClone(sprintLive);
  sample.info = winterInfo;
  const [basic, con] = sample.runs;
  basic.planned = '2';
  sample.overview.byRun[basic.id].start = '1 月上旬';
  sample.enroll.byRun[basic.id].opens = '12 月';
  con.planned = '1';
  for (const r of sample.runs) {
    delete r.code;
    sample.courses.byRun[r.id].units = [{ id: 'mock', cols: ['模考', '2'], stageId: '' }];
  }
  sample.overview.handouts = [
    { id: 'kind', isGroup: true, cols: ['讲义', ''] },
    { id: 'notes', cols: ['讲义一', 'kind'] },
  ];
  sample.courses.links = [
    { ids: [basic.id, con.id], members: { [basic.id]: 'mock', [con.id]: 'mock' }, hours: '4' },
  ];
  sample.price.special = { mock: ['30', '', ''] };
  sample.study.byRun[basic.id].stages = [
    { id: 'intro', cols: ['分章学习', '4', '', '', ''], books: ['notes'] },
  ];
  sample.courses.byRun[basic.id].units[0].stageId = 'intro';
  sample.bank.byRun[basic.id] = {
    coverage: '',
    selection: '',
    categories: ['纯数', '力学', '概率与统计'],
    sets: [{ id: 'legacy', cols: ['分章教学 2010—2020', '', '12', '6', '2'] }],
  };
  const legacyBody = structuredClone(sample);
  legacyBody.bank.byRun[basic.id] = {
    coverage: '',
    selection: '',
    sets: [{ id: 'legacy', cols: ['分章教学 2010—2020', '12', '6', '2'] }],
  };
  delete legacyBody.bank.byRun[con.id].categories;
  delete legacyBody.info;
  await db
    .update(productVersion)
    .set({ body: legacyBody })
    .where(sql`product_id=${fresh.id}`);

  await page.reload();
  await rows.filter({ hasText: 'WINTER-2027' }).click();
  await pane.locator('[data-num="002"]').click();
  await edit('runs');
  await facts.getByLabel('班别名称').fill('独立草稿');
  const sourceDraft = await persist(() => page.keyboard.press('Control+s'));
  await menu('复制到其他年份');
  await pane.getByLabel('目标年度').fill('2034');
  doc = await persist(() => click('确认复制', pane));
  assert.equal(doc.year, 2034);
  assert.equal(doc.revision, 10);
  assert.notEqual(doc.token, sourceDraft.token);
  assert.deepEqual(doc.draft, sourceDraft.draft);
  assert.equal(doc.draft.enroll.byRun[basic.id].opens, '12 月');
  assert.deepEqual(doc.history[0].value, sample);
  await pane.waitFor({ state: 'hidden' });
  await rows.filter({ hasText: 'WINTER-2034' }).click();
  await pane.locator('[data-num="002"]').click();
  await shot('remove-entry');
  await click('删除当前班别', facts);
  await shot('remove-dialog');
  await confirm(false);
  await click('删除当前班别', facts);
  doc = await persist(() => confirm());
  assert.equal(doc.draft.runs.length, 1);
  assert.deepEqual(doc.draft.runs[0], basic);
  assert.deepEqual(doc.draft.price.special, sample.price.special);
  assert.equal(doc.draft.courses.links.length, 0);
  assert.equal(doc.draft.courses.byRun[basic.id].units[0].cols[1], '4');
  await edit('runs');
  await click('取消班别划分', facts);
  doc = await persist(() => confirm());
  assert.equal(doc.draft.runs.length, 0);
  assert.equal(doc.draft.info.planned, '2');
  assert.equal(doc.draft.price.rows[0][3], '20');
  assert.equal(doc.draft.overview.start, '1 月上旬');
  assert.deepEqual(doc.draft.overview.handouts, sample.overview.handouts);
  assert.equal(doc.draft.courses.units[0].cols[1], '4');
  doc = await publish();
  await menu('版本记录');
  await click('恢复为草稿', dialog);
  doc = await persist(() => confirm());
  assert.deepEqual(doc.draft, sample);
  await dialog.waitFor({ state: 'hidden' });
  const original = await (await second.get(api + '?document&id=' + fresh.id)).json();
  assert.deepEqual(original.draft, sourceDraft.draft);
  assert.deepEqual(original.history[0].value, sample);
  await edit('info');
  for (const width of [1440, 1920, 2560, 1024, 390]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 950 });
    await shot('winter-' + width);
    if (width >= 1024) assert(await checkStem());
    assert(
      await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await click('取消', block('info'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await edit('overview');
  await block('overview').getByRole('radio', { name: '固定时长' }).check();
  await pane.getByLabel('固定总时长').fill('60');
  for (const width of [1440, 1920, 2560, 1024]) {
    await page.setViewportSize({ width, height: 960 });
    await block('overview').scrollIntoViewIfNeeded();
    await shot('fixed-' + width);
    const hours = await pane.getByLabel('固定总时长').boundingBox();
    const note = await block('overview').getByLabel('排课原则').boundingBox();
    assert(note.y > hours.y + hours.height);
    assert(
      await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('取消', block('overview'));
  assert.equal(await block('enroll').count(), 0);
  await pane.locator('[data-num="001"]').click();
  const courses = block('courses');
  await edit('courses');
  async function addLecture(qty: string) {
    await click('添加子课程', courses);
    await dialog.getByLabel('项目名称', { exact: true }).fill('作业讲评课');
    await dialog.getByText('只填总时长', { exact: true }).click();
    await dialog.getByLabel('项目数量').fill(qty);
    await click('添加', dialog);
    await dialog.waitFor({ state: 'hidden' });
  }
  const lecture = courses.getByLabel('作业讲评课 · 时长（小时）');
  await addLecture('12');
  await courses.locator('.lc-name').last().click();
  for (const width of [1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 950 });
    await courses.scrollIntoViewIfNeeded();
    await shot('courses-' + width);
    const heights = await courses
      .locator('.lc-table tbody tr[data-type]')
      .evaluateAll((els: HTMLElement[]) => els.map((e) => e.offsetHeight));
    assert.equal(heights.length, 2);
    assert.equal(heights[0], heights[1]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const docs = courses.getByRole('button', { name: '模考资料 1 份' });
  await docs.click();
  await shot('course-files');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await docs.click();
  await dialog.locator('.lc-books button').first().click();
  await page.locator('#book-notes:focus').waitFor();
  await click('取消', courses);
  await pane.locator('[data-num="002"]').click();
  const scrollBlock = async (g: string) => {
    await block(g).evaluate((node: HTMLElement) =>
      node.scrollIntoView({ block: 'start', behavior: 'instant' }),
    );
    await settleBusinessUI(page);
  };
  await edit('bank');
  const bank = block('bank');
  async function checkCircle(trigger: ReturnType<typeof button>) {
    await trigger.hover();
    await settleBusinessUI(page);
    assert.deepEqual(
      await trigger.evaluate((el: HTMLElement) => {
        const rect = el.getBoundingClientRect();
        return [rect.width, rect.height, getComputedStyle(el).borderRadius, el.getAttribute('aria-expanded')];
      }),
      [24, 24, '50%', 'true'],
    );
  }
  await scrollBlock('bank');
  const hint = button('题量统计填写说明', bank);
  const bankTop = (await bank.locator('.q-scroll').boundingBox())!.y;
  await checkCircle(hint);
  await bank.locator('.lc-help:popover-open').waitFor();
  assert.equal((await bank.locator('.q-scroll').boundingBox())!.y, bankTop);
  assert.equal(await bank.locator('.q-sample').isVisible(), false);
  await shot('bank-hint');
  await hint.click();
  await page.keyboard.press('Escape');
  await bank.locator('.lc-help:popover-open').waitFor({ state: 'hidden' });
  const examples = bank.locator('.q-examples');
  const fold = bank.locator('.qtable .business-fold');
  await examples.click();
  assert.equal(await fold.evaluate((el: HTMLElement) => el.getAnimations().length), 0);
  await click('TMUA 示例', bank);
  assert.match(await bank.locator('.q-sample').innerText(), /Paper 1/);
  await page.keyboard.press('Escape');
  assert.equal(await bank.locator('.q-examples:focus').count(), 1);
  assert.equal((await fold.boundingBox())!.height, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // 用浏览器实际过渡的中间帧核对展开和收起，避免依赖机器的截图速度。
  for (const direction of ['open', 'close']) {
    const mid = await bank.locator('.qtable').evaluate(async (el: HTMLElement) => {
      const panel = el.querySelector('.business-fold')!;
      el.querySelector<HTMLButtonElement>('.q-examples')!.click();
      await new Promise(requestAnimationFrame);
      const transition = panel
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'grid-template-rows')!;
      transition.pause();
      transition.currentTime = 70;
      return [panel.getBoundingClientRect().height, panel.firstElementChild!.scrollHeight];
    });
    assert(mid[0] > 0 && mid[0] < mid[1], direction + ' ' + mid);
    await page.screenshot({ path: dir + '/bank-' + direction + '.png', clip: (await bank.boundingBox())! });
    await fold.evaluate((el: HTMLElement) => el.getAnimations().forEach((a) => a.play()));
    await settleBusinessUI(page);
  }
  assert.equal((await bank.locator('.q-scroll').boundingBox())!.y, bankTop);
  await examples.click();
  await examples.click();
  await examples.click();
  await settleBusinessUI(page);
  await click('STEP 示例', bank);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert(!/分类/.test(await bank.innerText()));
  assert.deepEqual(await bank.locator('.q-sample tbody td').allTextContents(), [
    '01',
    '分章教学',
    '历年真题，2010—2020 年',
    '12',
    '6',
    '2',
    '20',
  ]);
  await bank.scrollIntoViewIfNeeded();
  await shot('bank-example');
  await click('只用这组表头', bank);
  assert.equal(await bank.locator('.q-data tbody input').count(), 0);
  await click('添加统计项目', bank);
  await bank.locator('.q-data tbody input[data-q]:focus').waitFor();
  await bank.getByLabel('第 1 行 用途').fill('分章教学');
  await bank.getByLabel('第 1 行 来源及年份').fill('历年真题，2010—2020 年');
  await bank.getByLabel('第 1 行 纯数').fill('12');
  await bank.getByLabel('第 1 行 力学').fill('6');
  assert.equal(await bank.locator('.q-sum').innerText(), '—');
  await bank.getByLabel('第 1 行 概率与统计').fill('0');
  assert.equal(await bank.locator('.q-sum').innerText(), '18');
  await click('添加题量列', bank);
  await bank.locator('[data-q=h3]:focus').waitFor();
  await bank.getByLabel('列名 4').fill('力学');
  assert.match(await bank.locator('[role=alert]').innerText(), /换一个/);
  await bank.getByLabel('列名 4').fill('其他');
  await bank.getByLabel('第 1 行 其他').fill('2');
  const savedBank = await save('bank');
  assert.deepEqual(savedBank.draft.bank.byRun[con.id].sets[0].cols, [
    '分章教学',
    '历年真题，2010—2020 年',
    '12',
    '6',
    '0',
    '2',
  ]);
  assert.deepEqual(savedBank.draft.bank.byRun[basic.id], sample.bank.byRun[basic.id]);
  await shot('bank-read');
  await edit('fit');
  await shot('fit');
  await click('取消', block('fit'));
  // 合班实际共用 4 小时，各班独立记录仍为 2 小时。穿插课不指定阶段也计入。
  const allDrafts = button('保存全部草稿', pane);
  const overview = block('overview');
  await pane.locator('[data-num="001"]').click();
  assert(await allDrafts.isDisabled());
  await edit('study');
  const phaseMode = study.getByLabel('阶段1预计时长类型');
  await phaseMode.selectOption('区间');
  await study.getByLabel('阶段1预计时长起点').fill('36');
  await study.getByLabel('阶段1预计时长终点').fill('60');
  assert(await allDrafts.isEnabled());
  await study.scrollIntoViewIfNeeded();
  await shot('stage-range');
  await edit('courses');
  await addLecture('10–12');
  assert.equal(await pane.locator('.time-check').count(), 0);
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await courses.scrollIntoViewIfNeeded();
    await shot('range-courses-' + width);
    assert(
      await pane.locator('.pc-body').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(
    '**/api/products',
    (r: any) => r.fulfill({ status: 503, json: { message: '请稍后重试保存' } }),
    { times: 1 },
  );
  await allDrafts.click();
  await pane.getByText('请稍后重试保存').waitFor();
  assert.equal(await lecture.inputValue(), '10–12');
  doc = await persist(() => allDrafts.click());
  assert.equal(doc.draft.study.byRun[basic.id].stages[0].cols[1], '36–60');
  assert.equal(doc.draft.courses.byRun[basic.id].units[1].cols[1], '10–12');
  assert.equal(doc.revision, savedBank.revision);
  assert(await allDrafts.isDisabled());

  await edit('overview');
  await overview.getByRole('radio', { name: '固定时长' }).check();
  await overview.getByLabel('固定总时长').fill('60');
  await save('overview');
  await click('更新版本', pane);
  await pane
    .locator('.local-status')
    .filter({ hasText: /基础班.*分章学习.*固定时长/ })
    .waitFor();
  await edit('study');
  assert.equal(await phaseMode.count(), 0);
  const phaseHours = study.getByLabel('阶段1预计时长', { exact: true });
  assert.equal(await phaseHours.inputValue(), '36–60');
  await phaseHours.fill('');
  doc = await save('study');
  async function rejectedHours(draft: any, pattern: RegExp) {
    const res = await post({ kind: 'publish', id: draft.id, token: draft.token, revision: draft.revision });
    assert.equal(res.status(), 422);
    assert.match((await res.json()).message, pattern);
  }
  await rejectedHours(doc, /基础班.*分章学习.*未填时长/);
  await edit('study');
  await phaseHours.fill('60');
  await edit('courses');
  await click('调整', courses);
  const common = dialog.getByLabel('模考共用时长', { exact: true });
  assert.equal(await common.inputValue(), '4');
  await common.fill('4–6');
  assert(await button('应用安排', dialog).isDisabled());
  await shot('fixed-shared');
  await common.fill('4');
  await click('应用安排', dialog);
  await dialog.waitFor({ state: 'hidden' });

  assert.equal(await lecture.inputValue(), '10–12');
  await lecture.fill('54');
  await edit('overview');
  for (const width of [1024, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 950 });
    await overview.scrollIntoViewIfNeeded();
    await shot('totals-' + width);
    const sum = overview.locator('.totals');
    assert.match(await sum.innerText(), /少 2 小时/);
    assert.equal(await sum.locator('[data-match="ok"]').count(), 1);
    const fixed = await overview.getByLabel('固定总时长').boundingBox();
    const sums = await sum.boundingBox();
    assert(sums.x > fixed.x && sums.y < fixed.y + fixed.height);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  doc = await persist(() => page.keyboard.press('Control+s'));
  await rejectedHours(doc, /基础班.*授课.*58 小时.*少 2 小时/);
  await click('返回目录', pane);
  await rows.filter({ hasText: 'WINTER-2034' }).click();
  await overview.scrollIntoViewIfNeeded();
  await shot('totals-read');
  await click('更新版本', pane);
  await pane
    .locator('.local-status')
    .filter({ hasText: /基础班.*少 2 小时/ })
    .waitFor();
  await edit('courses');
  await lecture.fill('58');
  doc = await save('courses');
  await rejectedHours(doc, /多 2 小时/);
  await edit('courses');
  await lecture.fill('56');
  await courses.scrollIntoViewIfNeeded();
  await shot('fixed-courses');
  await persist(() => allDrafts.click());
  await overview.scrollIntoViewIfNeeded();
  await shot('totals-ok');
  doc = await publish();
  assert.equal(doc.revision, savedBank.revision + 1);
  assert.equal(doc.draft, null);
  assert.equal(doc.history[0].value.courses.byRun[basic.id].units[0].cols[1], '2');
  assert.equal(doc.history[0].value.courses.links[0].hours, '4');
  await click('返回目录', pane);
  const { history } = await (await second.get(api + '?document&id=' + seed.id)).json();
  const firstDoc = history[0].value;
  const payload = { kind: 'draft', id: seed.id, revision: 12, token: null, document: firstDoc };
  const change = (alias: string) => ({ ...firstDoc, info: { ...firstDoc.info, alias } });
  assert.equal(
    (
      await post({ ...payload, document: { ...firstDoc, info: { ...firstDoc.info, owners: ['bad'] } } })
    ).status(),
    422,
  );
  assert.equal(
    (
      await post({ ...payload, document: { ...firstDoc, study: { ...firstDoc.study, test: '未添加' } } })
    ).status(),
    422,
  );
  assert.equal(
    (
      await post({ ...payload, document: { ...firstDoc, info: { ...firstDoc.info, stem: 'WRONG' } } })
    ).status(),
    422,
  );
  assert.equal(
    (
      await post({ ...payload, document: { ...firstDoc, enroll: { ...firstDoc.enroll, opens: '旧页面' } } })
    ).status(),
    422,
  );
  const both = await Promise.all([
    post({ ...payload, document: change('并发甲') }),
    post({ ...payload, document: change('并发乙') }, second),
  ]);
  assert.deepEqual(both.map((r) => r.status()).sort(), [200, 409]);
  const token = (await both.find((r) => r.ok())!.json()).editor.token;
  const pubs = await Promise.all(
    [admin, second].map((client) => post({ kind: 'publish', id: seed.id, revision: 12, token }, client)),
  );
  assert.deepEqual(pubs.map((r) => r.status()).sort(), [200, 409]);
  for (let revision = 13; revision < 20; revision++) {
    const r = await post({ ...payload, revision, document: change('试填' + revision) });
    assert(r.ok());
    assert(
      (await post({ kind: 'publish', id: seed.id, revision, token: (await r.json()).editor.token })).ok(),
    );
  }
  const old = await db
    .select()
    .from(productVersion)
    .where(sql`product_id=${seed.id}`);
  assert.equal(old.length, 11);
  assert.equal(Math.max(...old.map((v) => v.revision)), 20);
  const stale = { id: seed.id, revision: 20, previousVisibility: '未上线', token: null };
  assert.equal((await post({ kind: 'archive', ...stale })).status(), 409);
  const ref = { ...stale, previousVisibility: '已上线' };
  const deleted = await Promise.all([admin, second].map((c) => post({ kind: 'archive', ...ref }, c)));
  assert.deepEqual(deleted.map((r) => r.status()).sort(), [200, 409]);
  const stamp = (await deleted.find((r) => r.ok())!.json()).archivedAt;
  const undo = { kind: 'undoArchive', id: seed.id, stamp };
  assert.equal((await post(undo)).status(), 200);
  assert.equal((await post(undo)).status(), 409);
  assert.equal((await post({ kind: 'visibility', ...ref, visibility: '已下线' })).status(), 200);
  const sourced = await db.select().from(courseProduct);
  const items = sourced
    .filter((p) => p.code.includes('1V1'))
    .slice(0, 2)
    .map((r) => ({
      id: r.id,
      revision: r.revision,
      token: null,
      previousVisibility: r.visibility,
      stem: 'DUPLICATE',
    }));
  assert.equal((await post({ kind: 'copy', year: 2033, items })).status(), 409);
  assert.equal(
    (await db.select().from(productYear)).some((y) => y.year === 2033),
    false,
  );

  // 产品组成。使用独立年度，按真实设置、保存和生效流程核对。
  async function sampleProduct(format: string, stem: string, year = 2037) {
    const rule = (await db.select().from(productCodeOption)).find(
      (r) => r.scope === 'format' && r.name === format,
    )!;
    const response = await post({
      kind: 'create',
      year,
      info: {
        format,
        ruleId: rule.id,
        series: 'STEP',
        stem,
        manual: false,
        status: '草稿',
        owners: [],
        alias: '',
      },
    });
    assert.equal(response.status(), 200, response.ok() ? '' : await response.text());
    return (await response.json()).editor;
  }
  assert.equal((await post({ kind: 'year', year: 2037 })).status(), 200);
  const example = await sampleProduct('寒假班', 'P-MATH-STEP-1VN-WINTER');
  await sampleProduct('一对一', 'P-MATH-STEP-1V1');
  const trial = example.history[0].value;
  Object.assign(trial.overview, {
    mode: '固定时长',
    fixed: '100',
    handouts: [
      { id: 'group', isGroup: true, cols: ['讲义', ''] },
      { id: 'book', cols: ['分章练习', 'group'] },
    ],
  });
  trial.study.stages = ['分章学习', '整卷训练', '考前冲刺'].map((name, i) => ({
    id: 'st' + i,
    cols: [name, '', '', '', ''],
    books: i === 0 ? ['book'] : [],
  }));
  const created = await post({ kind: 'draft', id: example.id, revision: 10, token: null, document: trial });
  assert.equal(created.status(), 200);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(route);
  await rows.filter({ hasText: 'STEP-1VN-WINTER-2037' }).click();
  await edit('courses');
  const compositionSummary = courses.locator('.pc-section-head h3 .lc-summary');
  assert.equal(await courses.locator('h3 .doc-ask').innerText(), '待确认');
  const help = button('什么时候需要添加子课程？', courses);
  const serviceInfo = button('什么时候需要添加配套服务或产品？', courses);
  const tooltip = courses.locator('.lc-help:popover-open');
  await help.press('Enter');
  await tooltip.waitFor();
  assert.equal(await help.getAttribute('aria-expanded'), 'true');
  assert.match(await tooltip.innerText(), /全部添加为子课程，包括正课/);
  assert.match(await tooltip.innerText(), /未单独规定各自的课时，则无需添加子课程/);
  assert(await button('保存草稿', courses).isDisabled());
  await page.keyboard.press('Escape');
  await tooltip.waitFor({ state: 'hidden' });
  await settleBusinessUI(page);
  assert.equal(await help.getAttribute('aria-expanded'), 'false');
  assert(await help.evaluate((el: HTMLElement) => document.activeElement === el));
  const done = async (action = '添加') => {
    await click(action, dialog);
    await dialog.waitFor({ state: 'hidden' });
  };
  const fillParts = async (name: string, values: string[]) => {
    await click('添加子课程', courses);
    await dialog.getByLabel('项目名称', { exact: true }).fill(name);
    for (const [i, n] of values.entries()) await dialog.locator('.qd-step .qd-value input').nth(i).fill(n);
    await done();
  };
  await fillParts('正课', ['48', '0', '0']);
  await fillParts('作业讲评课', ['24', '0', '0']);
  assert.equal(await compositionSummary.innerText(), '2 门子课程');
  await fillParts('模考讲评', ['0', '12', '16']);
  await click('添加配套服务或产品', courses);
  await dialog.getByLabel('项目名称', { exact: true }).fill('模考');
  await dialog.getByLabel('项目数量').fill('14');
  await dialog
    .getByLabel('项目备注')
    .fill('STEP 2 和 STEP 3 各 7 次，每张卷算 1 次。只考 STEP 2 的学生参加其中 7 次。');
  await done();
  await click('设置模考', courses);
  await dialog.getByText('按阶段填写', { exact: true }).click();
  await dialog.locator('.qd-step input[type=checkbox]').nth(1).check();
  await dialog.locator('.qd-step input[type=checkbox]').nth(2).check();
  await dialog.getByLabel('整卷训练次数').fill('6');
  await dialog.getByLabel('考前冲刺次数').fill('8');
  await shot('composition-setup');
  await done('完成设置');
  await scrollBlock('courses');
  assert.equal(await courses.locator('tfoot tr').count(), 1);
  assert.equal(await courses.locator('tfoot .lc-sum').innerText(), '100');
  assert.equal(await courses.locator('[data-type="次"] .lc-sum').innerText(), '—');
  assert.equal(await compositionSummary.innerText(), '3 门子课程 · 1 项配套服务');
  assert.doesNotMatch(await courses.innerText(), /按下表自动合计|正课的教学安排和课时/);
  await shot('composition-table');
  await scrollBlock('study');
  assert.doesNotMatch(await study.innerText(), /正课阶段|课前安排|尚未填写/);
  assert.match(await study.innerText(), /教学阶段合计/);
  await click('全部展开', study);
  await click('全部收起', study);
  assert.equal(await study.locator('.seq-toggle[aria-expanded="false"]').count(), 3);
  await click('全部展开', study);
  assert.equal(await study.locator('.seq-toggle[aria-expanded="true"]').count(), 3);
  assert.deepEqual(
    await study.locator('.phase-hours[title="按产品组成合计"]').allTextContents(),
    ['72', '12', '16'].map((n) => '按产品组成合计' + n + ' 小时'),
  );
  await shot('composition-teaching');
  await scrollBlock('courses');
  const firstCell = courses.getByLabel('正课 · 分章学习（小时）');
  await firstCell.fill('46');
  const partial = await save('courses');
  assert.match(await courses.innerText(), /少 2 小时/);
  assert.equal(
    (
      await post({ kind: 'publish', id: partial.id, revision: partial.revision, token: partial.token })
    ).status(),
    422,
  );
  await edit('courses');
  await firstCell.fill('48');
  await save('courses');
  const final = await publish();
  assert.equal(final.history[0].value.courses.units[3].parts.st2, '8');
  await click('返回目录', pane);
  await rows.filter({ hasText: 'STEP-1V1-2037' }).click();
  assert.equal(await courses.locator('h3 .doc-ask').innerText(), '待确认');
  await edit('courses');
  await scrollBlock('courses');
  await shot('composition-empty');
  await page.setViewportSize({ width: 1024, height: 900 });
  await scrollBlock('courses');
  const heightBefore = await courses.evaluate((el: HTMLElement) => el.offsetHeight);
  await help.click();
  await tooltip.waitFor();
  assert.equal(await courses.evaluate((el: HTMLElement) => el.offsetHeight), heightBefore);
  await shot('composition-help');
  await serviceInfo.click();
  assert.match(await tooltip.innerText(), /赠送 14 次模考/);
  await courses.locator('h3 .doc-ask').click();
  await tooltip.waitFor({ state: 'hidden' });
  assert(await button('保存草稿', courses).isDisabled());
  await page.setViewportSize({ width: 1600, height: 1000 });
  await click('添加配套服务或产品', courses);
  await click('引用已有产品', dialog);
  const options = dialog.locator('select option');
  const choice = options.filter({ hasText: /STEP 寒假班.*2037/ });
  await choice.waitFor({ state: 'attached' });
  await dialog.locator('select').selectOption(await choice.getAttribute('value'));
  await dialog.locator('.lc-source label').filter({ hasText: '每张卷' }).locator('input').check();
  await shot('composition-reference');
  await done('加入本产品');
  assert.equal(await courses.locator('.lc-name').count(), 1);
  await click('设置模考', courses);
  await dialog.getByLabel('项目数量').fill('7');
  await dialog.getByLabel('项目备注').fill('只提供 STEP 2，每张卷算 1 次。');
  await done('完成设置');
  await click('添加配套服务或产品', courses);
  await dialog.getByLabel('项目名称', { exact: true }).fill('课后答疑');
  await dialog.getByLabel('计量单位').selectOption('不计量');
  await done();
  const refDoc = await save('courses');
  await scrollBlock('courses');
  assert.equal(await compositionSummary.innerText(), '2 项配套服务');
  assert.doesNotMatch(await courses.innerText(), /个阶段|阶段与产品组成|0 门子课程/);
  await shot('composition-services');
  assert.equal(refDoc.draft.courses.units[0].cols[1], '7');
  assert.equal(refDoc.draft.courses.units[1].unit, '不计量');
  assert.equal(await courses.locator('tfoot').count(), 0);
  const checkSource = (await (await admin.get(api + '?composition')).json()).find(
    (p: any) => p.id === example.id,
  );
  assert.equal(checkSource.items[3].quantity, '14');
  assert.equal(checkSource.items[3].src.rev, 11);
  assert(!('price' in checkSource));

  // 从真实菜单取出草稿，经预览补充一轮。引用副本不被重写。
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await menu('复制产品 JSON');
  await shot('product-copy-options');
  await click('复制给老师', dialog);
  await dialog.waitFor({ state: 'hidden' });
  const forTeacher = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(forTeacher, /本次核对事项/);
  assert.match(forTeacher, /同一条规则只写一处/);
  assert.match(forTeacher, /空白项怎么填/);
  assert.match(forTeacher, /建议基础　学生最好先学过什么/);
  assert.doesNotMatch(forTeacher, /已填项只查遗漏或矛盾/);
  assert.match(forTeacher, /最后只问我负责哪些、跳过哪些/);
  assert.match(forTeacher, /需要确认的内容/);
  assert.match(forTeacher, /产品组成已列模考、课后答疑/);
  assert.match(forTeacher, /已填的次数和分配优先/);
  assert.match(forTeacher, /教师按需安排的讲评只写在教学阶段/);
  assert.doesNotMatch(forTeacher, /正常课时|独立排课/);
  await menu('复制产品 JSON');
  await click('只复制 JSON', dialog);
  await dialog.waitFor({ state: 'hidden' });
  const copied = await page.evaluate(async () => JSON.parse(await navigator.clipboard.readText()));
  assert.deepEqual(JSON.parse(forTeacher.split('\n\n产品 JSON\n').at(-1)!), copied);
  assert.equal(copied.产品组成[0].数量, '7');
  assert.doesNotMatch(JSON.stringify(copied), /到手价|到手占比|snapshot/);
  await menu('JSON 导入');
  const patch = {
    产品编号: copied.产品编号,
    校对码: copied.校对码,
    产品定位: { 建议基础: '已学微积分。' },
    授课与服务: { 录播与回放说明: '每节课从上课当天起可看一年。', 批改与答疑: '任课老师答疑。' },
    课件资料: [{ 类型: '讲义', 资料: ['分章练习'] }],
    教学阶段: { 正课阶段: [{ 阶段名称: '分章学习', 预计时长: '0–10', 关联类型: ['讲义'] }] },
  };
  await dialog.locator('#product-json').fill(JSON.stringify(patch));
  await click('预览改动', dialog);
  await dialog.getByText(/分章学习 将使用/).waitFor();
  await dialog.getByText('教学阶段 / 分章学习 / 预计时长', { exact: true }).waitFor();
  const preview = dialog.locator('.doc-preview summary');
  const delta = (await preview.innerText()).match(/(\d+) 项 → (\d+) 项/);
  assert(delta && Number(delta[1]) > Number(delta[2]));
  await shot('study-import');
  const imported = await persist(() => click('确认并保存草稿', dialog));
  assert.equal(imported.revision, refDoc.revision);
  assert.equal(await gaps.locator('strong').innerText(), delta[2] + ' 项');
  assert.equal(imported.draft.service.replay, patch.授课与服务.录播与回放说明);
  assert.equal(imported.draft.service.help, patch.授课与服务.批改与答疑);
  assert.deepEqual(imported.draft.courses, refDoc.draft.courses);
  assert.equal(imported.draft.study.stages[0].cols[1], '0–10');
  assert.deepEqual(imported.draft.study.stages[0].books, [imported.draft.overview.handouts[0].id]);
  await dialog.waitFor({ state: 'hidden' });
  await menu('复制产品 JSON');
  await click('复制给老师', dialog);
  await dialog.waitFor({ state: 'hidden' });
  const afterImport = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(afterImport, /已填项只查遗漏或矛盾/);
  assert.match(afterImport, /建议基础（基础和时间投入）/);
  assert.doesNotMatch(afterImport, /学生最好先学过什么/);
  assert.equal(JSON.parse(afterImport.split('\n\n产品 JSON\n').at(-1)!).产品定位.建议基础, '已学微积分。');
  await click('返回目录', pane);
  // 同一份配套跨两轮。查看时只看数量，编辑时气泡不能挤动表格或改动草稿。
  assert.equal((await post({ kind: 'year', year: 2038 })).status(), 200);
  const solo = await sampleProduct('一对一', 'P-MATH-STEP-1V1', 2038);
  const plan = solo.history[0].value;
  Object.assign(plan.overview, { mode: '区间', min: '20', max: '60' });
  Object.assign(plan.study, {
    preclass: true,
    test: '试课前进行入学测试，了解各章掌握情况。',
    trial: '根据答卷讲评，课后给出学习计划。',
  });
  plan.study.stages = ['分章学习', '首轮模考', '再测与冲刺'].map((name, i) => ({
    id: 'st' + i,
    cols: [name, i ? '8–16' : '20–40', i ? '试卷讲评和变式训练。' : '按章学习。', '', '反馈学习情况。'],
    books: [],
  }));
  const shared = { scope: 'some', picks: ['st1', 'st2'] };
  plan.courses.units = [
    support('模考', { st1: '7', st2: '7' }, shared),
    support('变式训练', {}, { ...shared, unit: '不计量' }),
  ];
  const savedPlan = await post({ kind: 'draft', id: solo.id, revision: 10, token: null, document: plan });
  assert.equal(savedPlan.status(), 200, savedPlan.ok() ? '' : await savedPlan.text());
  await page.goto(route);
  const soloRow = rows.filter({ hasText: 'STEP-1V1-2038' });
  await soloRow.click();
  await scrollBlock('study');
  const stageButtons = study.locator('.seq-toggle');
  const opened = study.locator('.seq-toggle[aria-expanded="true"]');
  const all = button('全部展开', study.locator('.pc-section-head'));
  assert((await all.boundingBox())!.y < (await prep.boundingBox())!.y);
  assert.equal(await opened.count(), 0);
  assert.deepEqual(await stageButtons.locator('.phase-no').allTextContents(), [
    '课前安排',
    '第 1 阶段',
    '第 2 阶段',
    '第 3 阶段',
  ]);
  assert.deepEqual(await stageButtons.locator('.phase-hours').allTextContents(), [
    '不计入课时',
    '20–40 小时',
    '8–16 小时',
    '8–16 小时',
  ]);
  assert.doesNotMatch(await study.innerText(), /参考时长|第一轮|第二轮/);
  assert.equal(await study.locator('.prep .business-fold').evaluate((n: HTMLElement) => n.offsetHeight), 0);
  await shot('study-folded');
  await prep.press('Space');
  await settleBusinessUI(page);
  assert.equal(await opened.count(), 1);
  assert.equal(await prep.getAttribute('aria-expanded'), 'true');
  assert(await study.locator('.prep .business-fold').evaluate((n: HTMLElement) => n.offsetHeight > 0));
  await all.click();
  assert.equal(await opened.count(), 4);
  await shot('study-open');
  await click('全部收起', study);
  await stageButtons.nth(2).press('Enter');
  assert.equal(await opened.count(), 1);
  await all.click();
  await click('全部收起', study);
  await settleBusinessUI(page);
  assert.equal(await opened.count(), 0);
  await edit('study');
  assert.equal(await opened.count(), 4);
  await click('调整顺序', study);
  assert.equal(await study.locator('.sorting').count(), 3);
  await button('下移', study).first().click();
  await click('完成排序', study);
  assert.equal(await stageButtons.nth(1).locator('.phase-topic').innerText(), '首轮模考');
  await click('取消', study);
  assert.equal(await stageButtons.nth(1).locator('.phase-topic').innerText(), '分章学习');
  await edit('study');
  await study.getByLabel('试课安排').fill('试课后给出学习计划。');
  await save('study');
  await page.reload();
  await soloRow.click();
  await scrollBlock('study');
  assert.equal(await opened.count(), 0);
  await prep.click();
  await settleBusinessUI(page);
  assert.match(await study.locator('.prep-fields').innerText(), /试课后给出学习计划/);
  await prep.click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await all.click();
  await click('全部收起', study);
  assert.equal(await opened.count(), 0);
  await scrollBlock('courses');
  assert.equal(await compositionSummary.innerText(), '2 项配套服务');
  assert.equal(await courses.locator('.lc-help').count(), 0);
  assert.doesNotMatch(await courses.innerText(), /正课的教学安排|才添加子课程|个阶段/);
  await courses.screenshot({ path: dir + '/summary.png' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const entry = courses.locator('.lc-name').first();
  const detail = courses.locator('.lc-expanded').first();
  await entry.click();
  await settleBusinessUI(page);
  assert((await detail.boundingBox())!.height > 0);
  await entry.click();
  await settleBusinessUI(page);
  assert.equal((await detail.boundingBox())!.height, 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await edit('courses');
  await scrollBlock('courses');
  const table = courses.locator('.lc-table');
  const originalTop = (await table.boundingBox())!.y;
  for (const [trigger, name] of [
    [help, 'course'],
    [serviceInfo, 'service'],
  ] as const) {
    await checkCircle(trigger);
    await trigger.click();
    await tooltip.waitFor();
    await settleBusinessUI(page);
    assert.equal((await table.boundingBox())!.y, originalTop);
    assert.equal(await tooltip.count(), 1);
    const area = (await courses.boundingBox())!;
    const tip = (await tooltip.boundingBox())!;
    assert(tip.x >= area.x && tip.x + tip.width <= area.x + area.width + 1);
    assert(tip.y >= 0 && tip.y + tip.height <= 1000);
    await page.screenshot({
      path: dir + '/popover-' + name + '.png',
      clip: { ...area, height: Math.max(area.height, tip.y + tip.height + 12 - area.y) },
    });
    await trigger.click();
    await tooltip.waitFor({ state: 'hidden' });
  }
  // 展开上方的阶段，保证文档足够长，按钮能滚动到视口下沿。
  await click('全部展开', study);
  await settleBusinessUI(page);
  await help.evaluate((el: HTMLElement) => {
    const parent = el.closest('.pc-body')!;
    parent.scrollTop += el.getBoundingClientRect().bottom - (innerHeight - 130);
  });
  assert((await help.boundingBox())!.y > 820);
  await help.click();
  await tooltip.waitFor();
  assert((await tooltip.boundingBox())!.y < (await help.boundingBox())!.y);
  await page.keyboard.press('Escape');
  await tooltip.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 390, height: 844 });
  await scrollBlock('courses');
  await serviceInfo.click();
  await tooltip.waitFor();
  await shot('composition-help-390');
  const narrow = (await tooltip.boundingBox())!;
  assert(narrow.x >= 0 && narrow.x + narrow.width <= 390);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1600, height: 1000 });
  await click('取消', courses);
  await click('返回目录', pane);
  assert.deepEqual(errors, []);
  console.log('产品目录、配置、跨年复制、版本恢复、并发与访问保护通过');
} catch (e) {
  console.error(
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-620),
    fixture.logs().slice(-1100),
  );
  await page.screenshot({ path: dir + '/error.png' }).catch(() => {});
  throw e;
} finally {
  await browser.close();
  await fixture.stop();
}
