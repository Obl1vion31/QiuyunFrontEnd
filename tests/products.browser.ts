import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { startPostgresFixture } from './postgres.fixture';
import { organizationAccounts } from './organization.fixture';
import { respondToBusinessConfirm, settleBusinessUI } from './business-confirm.helper';
import { chromium } from './playwright.mjs';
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
const browser = await chromium.launch({ headless: true });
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
    const actions = Array.from(root.querySelectorAll('.dialog-head .pc-btn'));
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
      toolbar: new Set(actions.map((n) => Math.round(n.getBoundingClientRect().top))).size,
      labels: fields.map((n) =>
        (n.querySelector(':scope > label:not(.pc-check)') ?? n).firstChild!.textContent!.trim(),
      ),
      rows: positions.map((r) => Math.round(r.top - positions[0].top)),
      aligned: positions.slice(0, 3).every((r, i) => Math.abs(r.left - positions[i + 4].left) < 1),
      width: innerWidth,
    };
  });
  assert(result.border && result.right, JSON.stringify(result));
  assert.deepEqual(result.labels, ['课程系列', '班型', '产品编号', '别名', '产品状态', '所属年度', '负责人']);
  if (result.width >= 1440) {
    assert(result.toolbar === 1 && result.aligned, JSON.stringify(result));
    assert.deepEqual(result.rows, [0, 0, 0, 0, result.rows[4], result.rows[4], result.rows[4]]);
    assert(result.rows[4] > 0);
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
    sql.raw('drop table product_code_option, product_version,course_product,product_year,product_rule'),
  );
  for (const filename of ['0069_product_catalog', '0070_product_code_options']) {
    const migration = await readFile(new URL('../drizzle/' + filename + '.sql', import.meta.url), 'utf8');
    for (const part of migration.split('--> statement-breakpoint')) await db.execute(sql.raw(part));
  }
  assert.equal((await db.select().from(productCodeOption)).length, 9);
  assert.equal((await db.select().from(courseProduct)).length, 1);
  assert.equal((await context.request.get(api)).status(), 401);
  const [admin, second, employee, ordinary] = await Promise.all([0, 1, 2, 3].map(login));
  for (const denied of [employee, ordinary]) {
    assert.equal((await denied.get(route)).status(), 403);
    assert.equal((await denied.get(api)).status(), 403);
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
  await rows.click();
  await shot('profile');
  assert.equal(await pane.locator('.pc-facts strong').count(), 5);
  assert.equal(await pane.getByText(/产品定位|课程内容/).count(), 0);
  assert.equal(await pane.locator('.dialog-head .pc-btn').count(), 4);
  assert(await button('JSON 导入（暂时不可用）', pane).isDisabled());
  await click('编辑', pane);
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
    pane.getByLabel('产品状态'),
    pane.getByLabel('所属年度'),
    firstOwner,
  ]) {
    await page.keyboard.press('Tab');
    assert(await field.evaluate((el: HTMLElement) => el === document.activeElement));
  }
  await pane.getByLabel('别名').fill('取消的输入');
  await click('取消', pane);
  await click('编辑', pane);
  assert.equal(await pane.getByLabel('别名').inputValue(), '');
  assert.equal(await pane.locator('input[type=checkbox]').count(), 2);
  await pane.getByLabel('别名').fill('隔离试填');
  await pane.locator('input[type=checkbox]').first().check();
  await pane.locator('input[type=checkbox]').last().check();
  await click('前端阅读版');
  await shot('front');
  await click('销售阅读版');
  await shot('sales');
  await click('产品母文档');
  await page.keyboard.press('Escape');
  await confirm(false);
  assert.equal(await pane.getByLabel('别名').inputValue(), '隔离试填');
  await page.keyboard.press('Control+s');
  await pane.getByText(/已保存 · V1.1/).waitFor();
  await click('版本记录');
  await dialog.getByText('首次建档').first().waitFor();
  await shot('history');
  await click('恢复此版本', dialog);
  await confirm();
  await pane.getByText(/已保存 · V1.2/).waitFor();
  assert.equal(await pane.locator('.pc-facts strong').nth(3).innerText(), '—');
  await click('复制到其他年份', pane);
  await shot('copy-single');
  await click('另存到 2028 年');
  await confirm(false);
  assert.deepEqual(
    (await db.select().from(productYear)).map((r) => r.year),
    [2027],
  );
  await click('另存到 2028 年');
  await confirm();
  await pane.getByText(/已保存 · V1.0/).waitFor();
  await click('返回目录', pane);
  await page.reload();
  assert.equal(await rows.count(), 2);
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
  assert.equal(await formatList.locator('button').count(), 6);
  const interviewRow = pane.locator('.pc-rules>div').filter({ hasText: '牛剑数学面试课' });
  await interviewRow.getByRole('button').click();
  await pane.getByLabel('英文编号', { exact: true }).fill('TEST-INTERVIEW');
  await click('保存', pane);
  await pane.getByText('TEST-INTERVIEW', { exact: true }).waitFor();
  await interviewRow.getByRole('button').click();
  await pane.getByLabel('英文编号', { exact: true }).fill('INTERVIEW');
  await click('保存', pane);
  await pane.getByText('INTERVIEW', { exact: true }).waitFor();
  await pane.getByLabel('筛选班型或英文编号').fill('普通');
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
  await choose('班型', '测试班');
  await choose('课程系列', 'ESAT');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-ESAT-1VN-TEST2');
  await choose('课程系列', '牛剑数学面试课');
  await choose('班型', '多对一班');
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-INTERVIEW-NV1');
  await choose('班型', '冲刺大班');
  await choose('课程系列', 'TMUA');
  assert.equal(await pane.locator('.dialog-head h2').innerText(), 'TMUA 冲刺大班');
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
  await pane.getByRole('combobox', { name: '班型' }).selectOption({ label: '冲刺大班' });
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  await settleBusinessUI(page);
  const autoBox = await pane.locator('#pc-stem').boundingBox();
  await pane.locator('#pc-stem').fill('P-MATH-STEP-1VN-CUSTOM');
  assert.deepEqual(await pane.locator('#pc-stem').boundingBox(), autoBox);
  const labelBox = await pane.locator('label[for=pc-stem]').boundingBox();
  const restoreBox = await restore.boundingBox();
  const numberBox = await pane.locator('#pc-stem').boundingBox();
  assert(Math.abs(restoreBox.y + restoreBox.height / 2 - labelBox.y - labelBox.height / 2) < 2);
  const rightGap = numberBox.x + numberBox.width - (restoreBox.x + restoreBox.width);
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
  await page.route(
    '**/api/products',
    async (r: any) => r.fulfill({ status: 503, json: { message: '暂时无法保存' } }),
    { times: 1 },
  );
  await click('保存', pane);
  await pane.getByText('暂时无法保存').waitFor();
  assert.equal(await pane.locator('#pc-stem').inputValue(), 'P-MATH-STEP-1VN-SPRINT');
  await click('保存全部');
  await pane.getByText(/已保存 · V1.0/).waitFor();
  await click('返回目录', pane);
  await page.locator('.pc-year').last().getByText('复制到其他年份').click();
  await pane.getByLabel('目标年度').fill('2032');
  await pane.locator('.pc-copy input[type=checkbox]').first().check();
  await click('复制所选 1 个产品');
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
    await shot('profile-' + width);
    await click('编辑', pane);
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
  const [rule] = await db
    .select()
    .from(productCodeOption)
    .where(sql`scope='format' and code='1V1'`);
  const [series] = await db
    .select()
    .from(productCodeOption)
    .where(sql`scope='series' and name='STEP'`);
  const payload = {
    kind: 'save',
    year: 2027,
    format: '一对一',
    previous: { id: seed.id, revision: 12 },
    series: { id: series.id, revision: series.revision },
    rule: { id: rule.id, revision: rule.revision },
    alias: '',
    owners: [],
    status: '草稿',
    manual: false,
    stem: 'P-MATH-STEP-1V1',
  };
  const post = (data: unknown, client = admin) => client.post(api, { data, headers: { Origin: baseURL } });
  assert.equal((await post({ ...payload, series: payload.rule, rule: payload.series })).status(), 422);
  assert.equal(
    (await post({ ...payload, series: { ...payload.series, revision: series.revision + 1 } })).status(),
    409,
  );
  assert.equal((await post({ ...payload, owners: ['bad-owner'] })).status(), 422);
  assert((await post(payload)).ok());
  const both = await Promise.all([
    post({ ...payload, alias: '并发甲' }),
    post({ ...payload, alias: '并发乙' }, second),
  ]);
  assert.deepEqual(both.map((r) => r.status()).sort(), [200, 409]);
  for (let i = 13; i < 20; i++) {
    assert((await post({ ...payload, previous: { id: seed.id, revision: i }, alias: '试填' + i })).ok());
  }
  const old = await db
    .select()
    .from(productVersion)
    .where(sql`product_id=${seed.id}`);
  assert.equal(old.length, 11);
  assert.equal(Math.max(...old.map((v) => v.revision)), 20);
  const sourced = await db.select().from(courseProduct);
  const items = sourced.slice(0, 2).map((r) => ({ id: r.id, revision: r.revision, stem: 'DUPLICATE' }));
  assert.equal((await post({ kind: 'copy', year: 2033, items })).status(), 409);
  assert.equal(
    (await db.select().from(productYear)).some((y) => y.year === 2033),
    false,
  );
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
